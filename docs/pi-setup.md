# Raspberry Pi setup log

## What we did (2026-11-30)

1. **Raspberry Pi Imager 2.1.0** on the Mac (the M4 Pro MacBook Pro has a built-in SD reader):
   - Device **Raspberry Pi 5**, OS **Raspberry Pi OS Lite (64-bit)** (Debian Trixie, image released 2026-10-06, no desktop, so more RAM stays free for the LLM).
   - Storage: the 128 GB SDXC card, with "Exclude system drives" on. This replaced CanaKit's preloaded 2024-03-15 desktop image.
   - macOS needs **Full Disk Access** for Imager before it can write a card (System Settings → Privacy & Security → Full Disk Access).
   - Customisation: hostname `galley-brain`, user `midopooler`, Wi-Fi, timezone Asia/Kolkata, SSH on (password login).
2. Booted the Pi; it joined Wi-Fi and announces itself as **`galley-brain.local`**.
3. Installed the project key so the Mac logs in without a password:
   ```bash
   ssh-copy-id -i ~/.ssh/galley_pi_ed25519.pub midopooler@galley-brain.local
   ```
   Run this in macOS **Terminal**. In the Claude app's terminal panel it fails with `connect to host … port 22: Undefined error: 0`, because macOS Local Network privacy hasn't been granted to that app.
4. Log in with:
   ```bash
   ssh -i ~/.ssh/galley_pi_ed25519 midopooler@galley-brain.local
   ```

## Verified on the Pi

| Item | Value | Requirement (docs/ditto-notes.md) |
| - | - | - |
| Board | Raspberry Pi 5 Model B Rev 1.1 | listed as supported for the Node SDK |
| RAM | 7.9 GB (7.4 GB free at idle) | 1.5B Q4 model + embeddings fit easily |
| OS | Debian 13 (trixie), Raspberry Pi OS Lite 64-bit, kernel 6.18.50 aarch64 | Linux ARM64 |
| glibc | 2.41 | ≥ 2.35 |
| BlueZ | 5.82, controller powered | ≥ 5.66 |
| Disk | 117 GB, 106 GB free | |
| Node.js | not installed yet | Phase 2 installs Node 26 LTS |

## Left for Phase 2's `brain/setup.sh`
- Ditto's Linux Bluetooth tweaks (§8): add `-P battery` to `bluetoothd`'s ExecStart (currently missing, so iPhones would keep getting pairing prompts), set `ControllerMode = le` (currently `dual`), and `setcap` on `hcitool`.
- Install Node 26 LTS, build llama.cpp at a pinned tag, download models with checksums, add systemd units.
- `sudo` asks for the user's password, so `setup.sh` is run by the user once (or the user can choose to grant passwordless sudo).
- Optional hardening once key login is confirmed: turn off SSH password login.
