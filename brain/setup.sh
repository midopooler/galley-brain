#!/usr/bin/env bash
# Galley Brain: one-command setup for a Raspberry Pi 5 on a fresh Raspberry Pi OS (64-bit), Debian 13 "trixie".
#
#   Run on the Pi, as your normal user, from the repo checkout (it uses sudo where needed):
#     ./brain/setup.sh
#
# Installs pinned, checksum-verified versions of Node.js, llama.cpp and the two models, applies Ditto's
# Bluetooth-on-Linux settings (docs/ditto-notes.md §8), and runs everything as systemd services:
#   galley-llm-chat   llama-server + Qwen2.5-1.5B-Instruct Q4_0    on 127.0.0.1:8080
#   galley-llm-embed  llama-server + bge-small-en-v1.5 Q8_0        on 127.0.0.1:8081
#   galley-brain      the Ditto peer that answers questions (brain/src/cli/brain.ts)
# Safe to re-run: every step checks what is already in place.
set -euo pipefail

# ---- Pinned versions (docs/versions.md) -------------------------------------------------------------
NODE_VERSION=26.13.1
NODE_SHA256=89e1853138db51e8b82d3e98ba9c0d3f2956a28e5e55ea1b7e12d25aae92d5dd
LLAMA_TAG=b12774 # = llama.cpp 1.1.0, build 12774 (same build used on the dev Mac)
LLAMA_SHA256=068e15b27cfaf2733855c313baad26fbce84952cbb770500e806073c41aa4214
# Q4_0, not Q4_K_M: llama.cpp repacks Q4_0 for ARM dot-product kernels, so on a Pi 5 prompts are read
# 1.9x faster (pp512 95.9 vs 51.2 tok/s) at the same generation speed (~9.9 tok/s). Measured 2026-11-30.
QWEN_FILE=qwen2.5-1.5b-instruct-q4_0.gguf # Apache-2.0
QWEN_URL=https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/$QWEN_FILE
QWEN_SHA256=dcd819ff094852c38faba6873d8ff0c9d51eadb2844539e52042ae5d647bbfdb
BGE_FILE=bge-small-en-v1.5-q8_0.gguf # MIT
BGE_URL=https://huggingface.co/ggml-org/bge-small-en-v1.5-Q8_0-GGUF/resolve/f2068edd9b54f2a369549ccc71f70ed273a2a801/$BGE_FILE
BGE_SHA256=f046db1dc724cf4f6f0a0c5917e922823b73eb1d27b8f9a9c2797f7866974804

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_USER="$(id -un)"
DATA=/var/lib/galley-brain
MODELS="$DATA/models"

say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
ok() { printf '    \033[32m✓\033[0m %s\n' "$*"; }
die() { printf '\033[31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }
sha_ok() { [ -f "$1" ] && echo "$2  $1" | sha256sum -c --status -; }

# ---- Preflight --------------------------------------------------------------------------------------
[ "$(uname -m)" = aarch64 ] || die "needs 64-bit Raspberry Pi OS (aarch64); got $(uname -m)"
[ "$EUID" -ne 0 ] || die "run as your normal user (not root); the script calls sudo itself"
[ -f "$REPO/brain/package.json" ] || die "run from the galley-brain repo (brain/package.json not found)"
[ -f "$REPO/.env" ] || die "missing $REPO/.env: copy it from your Mac (see docs/pi-setup.md)"
grep -q '^GALLEY_DITTO_DATABASE_ID=.\+' "$REPO/.env" || die ".env has no GALLEY_DITTO_DATABASE_ID"
say "Galley Brain setup for $RUN_USER in $REPO (sudo will ask for your password once)"
sudo -v
while true; do sudo -n true; sleep 50; kill -0 "$$" 2>/dev/null || exit; done 2>/dev/null & # keep sudo alive

# ---- 1. Packages ------------------------------------------------------------------------------------
say "1/7 System packages"
sudo apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq curl ca-certificates xz-utils libcap2-bin libgomp1 libcurl4t64 >/dev/null
ok "curl, xz, libcap, libgomp, libcurl"

# ---- 2. Node.js -------------------------------------------------------------------------------------
say "2/7 Node.js $NODE_VERSION"
if [ "$(node --version 2>/dev/null || true)" != "v$NODE_VERSION" ]; then
  tmp=$(mktemp -d)
  curl -fsSL -o "$tmp/node.tar.xz" "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-arm64.tar.xz"
  sha_ok "$tmp/node.tar.xz" "$NODE_SHA256" || die "Node.js checksum mismatch"
  sudo tar -C /opt -xJf "$tmp/node.tar.xz"
  for b in node npm npx; do sudo ln -sf "/opt/node-v$NODE_VERSION-linux-arm64/bin/$b" "/usr/local/bin/$b"; done
  rm -rf "$tmp"
fi
ok "node $(node --version), npm $(npm --version)"

# ---- 3. llama.cpp -----------------------------------------------------------------------------------
say "3/7 llama.cpp $LLAMA_TAG (prebuilt arm64, picks the best CPU variant at runtime)"
if [ ! -x "/opt/llama.cpp-$LLAMA_TAG/llama-server" ]; then
  tmp=$(mktemp -d)
  curl -fsSL -o "$tmp/llama.tgz" "https://github.com/ggml-org/llama.cpp/releases/download/$LLAMA_TAG/llama-$LLAMA_TAG-bin-ubuntu-arm64.tar.gz"
  sha_ok "$tmp/llama.tgz" "$LLAMA_SHA256" || die "llama.cpp checksum mismatch"
  tar -C "$tmp" -xzf "$tmp/llama.tgz"
  sudo rm -rf "/opt/llama.cpp-$LLAMA_TAG"
  sudo mv "$tmp/llama-$LLAMA_TAG" "/opt/llama.cpp-$LLAMA_TAG"
  rm -rf "$tmp"
fi
sudo ln -sfn "/opt/llama.cpp-$LLAMA_TAG" /opt/llama.cpp
ok "$(/opt/llama.cpp/llama-server --version 2>&1 | head -1)"

# ---- 4. Models --------------------------------------------------------------------------------------
say "4/7 Models (checksum-verified)"
sudo mkdir -p "$MODELS"
sudo chown -R "$RUN_USER:$RUN_USER" "$DATA"
fetch_model() { # file url sha
  if sha_ok "$MODELS/$1" "$3"; then ok "$1 (already present)"; return; fi
  echo "    downloading $1 …"
  curl -fL --retry 3 -C - -o "$MODELS/$1.part" "$2"
  sha_ok "$MODELS/$1.part" "$3" || { rm -f "$MODELS/$1.part"; die "$1 checksum mismatch"; }
  mv "$MODELS/$1.part" "$MODELS/$1"
  ok "$1"
}
fetch_model "$BGE_FILE" "$BGE_URL" "$BGE_SHA256"
fetch_model "$QWEN_FILE" "$QWEN_URL" "$QWEN_SHA256"
# Services load stable names, so swapping a model later is: re-point the link, then restart (no unit edits).
ln -sfn "$MODELS/$QWEN_FILE" "$MODELS/chat.gguf"
ln -sfn "$MODELS/$BGE_FILE" "$MODELS/embed.gguf"
ok "chat.gguf → $QWEN_FILE, embed.gguf → $BGE_FILE"

# ---- 5. Bluetooth (Ditto: docs/ditto-notes.md §8) -----------------------------------------------------
say "5/7 Bluetooth settings for Ditto"
BLUETOOTHD=$(command -v bluetoothd || echo /usr/libexec/bluetooth/bluetoothd)
[ -x "$BLUETOOTHD" ] || BLUETOOTHD=/usr/libexec/bluetooth/bluetoothd
sudo mkdir -p /etc/systemd/system/bluetooth.service.d
# -P battery: stop BlueZ reading iPhones' battery service, which makes iOS show pairing prompts.
sudo tee /etc/systemd/system/bluetooth.service.d/10-galley-brain.conf >/dev/null <<EOF
[Service]
ExecStart=
ExecStart=$BLUETOOTHD -P battery
EOF
# LE-only controller mode, needed for BLE links with Apple devices.
if grep -qE '^\s*ControllerMode\s*=' /etc/bluetooth/main.conf; then
  sudo sed -i -E 's/^\s*ControllerMode\s*=.*/ControllerMode = le/' /etc/bluetooth/main.conf
elif grep -qE '^\s*#\s*ControllerMode\s*=' /etc/bluetooth/main.conf; then
  sudo sed -i -E '0,/^\s*#\s*ControllerMode\s*=.*/s//ControllerMode = le/' /etc/bluetooth/main.conf
else
  sudo sed -i -E '0,/^\[General\]/s//[General]\nControllerMode = le/' /etc/bluetooth/main.conf
fi
if command -v hcitool >/dev/null; then sudo setcap 'cap_net_raw,cap_net_admin+eip' "$(command -v hcitool)"; fi
getent group bluetooth >/dev/null && sudo usermod -aG bluetooth "$RUN_USER"
sudo systemctl daemon-reload
sudo systemctl restart bluetooth
sleep 2
ok "bluetoothd -P battery, ControllerMode = le, $RUN_USER in group bluetooth ($(bluetoothctl show 2>/dev/null | grep -m1 Powered | xargs))"

# ---- 6. App -----------------------------------------------------------------------------------------
say "6/7 Galley Brain app (npm ci)"
(cd "$REPO/brain" && npm ci --omit=dev --no-audit --no-fund --loglevel=error)
ok "dependencies installed ($(node -p "require('$REPO/brain/node_modules/@dittolive/ditto/package.json').version") Ditto JS SDK)"

# ---- 7. Services ------------------------------------------------------------------------------------
say "7/7 systemd services"
if [ ! -f /etc/default/galley-brain ]; then
  sudo tee /etc/default/galley-brain >/dev/null <<'EOF'
# Extra arguments for the Galley Brain (see brain/src/cli/brain.ts). Examples:
#   --transports ble          Bluetooth only (no LAN)
#   --deny-peer Pulkit        "simulated range": refuse direct links to the peer named Pulkit
BRAIN_ARGS=--id pi_galley_1 --transports ble,lan
EOF
fi
unit() { sudo tee "/etc/systemd/system/$1.service" >/dev/null; }
# 3 threads, not 4: llama.cpp waits for its slowest thread on every token, so on a 4-core Pi any other work (the
# desktop, the brain, a browser showing the dashboard) stalls all four. Measured with llama-bench on the Pi 5:
# generation 11.0 tok/s with 3 threads vs 10.1 with 4; prompt reading 82 vs 100 tok/s. With the dashboard open on
# the Pi's own screen, 4 threads fell to 3.6 tok/s in the brain (docs/streaming.md).
unit galley-llm-chat <<EOF
[Unit]
Description=Galley Brain LLM (llama.cpp, $MODELS/chat.gguf)
After=network.target
[Service]
User=$RUN_USER
ExecStart=/opt/llama.cpp/llama-server -m $MODELS/chat.gguf --host 127.0.0.1 --port 8080 -c 2048 -np 1 -t 3
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
EOF
unit galley-llm-embed <<EOF
[Unit]
Description=Galley Brain embeddings (llama.cpp, bge-small-en-v1.5 Q8_0)
After=network.target
[Service]
User=$RUN_USER
ExecStart=/opt/llama.cpp/llama-server -m $MODELS/embed.gguf --host 127.0.0.1 --port 8081 --embedding --pooling cls -c 512 -b 512 -ub 512 -t 2
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
EOF
unit galley-brain <<EOF
[Unit]
Description=Galley Brain (Ditto mesh peer answering crew questions)
After=bluetooth.service galley-llm-chat.service galley-llm-embed.service
Wants=bluetooth.service galley-llm-chat.service galley-llm-embed.service
[Service]
User=$RUN_USER
SupplementaryGroups=bluetooth
WorkingDirectory=$REPO/brain
EnvironmentFile=/etc/default/galley-brain
Environment=GALLEY_DATA_DIR=$DATA MANUALS_DIR=$REPO/manuals LLM_URL=http://127.0.0.1:8080 EMBED_URL=http://127.0.0.1:8081 LLM_MODEL=${QWEN_FILE%.gguf}
ExecStart=/usr/local/bin/node --disable-warning=ExperimentalWarning src/cli/brain.ts \$BRAIN_ARGS
Restart=always
RestartSec=5
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now galley-llm-chat galley-llm-embed galley-brain >/dev/null 2>&1
sudo systemctl restart galley-llm-chat galley-llm-embed galley-brain
ok "galley-llm-chat, galley-llm-embed, galley-brain enabled and started"

say "Waiting for the brain to join the mesh (model load takes ~20 s)…"
for _ in $(seq 1 60); do
  journalctl -u galley-brain --since "-2min" --no-pager 2>/dev/null | grep -q "ready: answering" && break
  sleep 2
done
journalctl -u galley-brain --since "-2min" --no-pager -o cat | grep -E '^\[' | tail -6
printf '\n\033[1;32mDone.\033[0m Follow the brain with:  journalctl -u galley-brain -f\n'
