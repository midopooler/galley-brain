# Phase 1: device test guide

**Goal (acceptance):** 3 devices in airplane mode (Bluetooth/Wi-Fi on, no internet) see each other's notes within seconds, and the Mesh tab shows every peer with its transport.

**Your devices:** Pixel 9a (Android app) · iPhone 15 Pro (iOS app) · a Mac running the mesh probe (Node). That's 3.

> I verified everything below that doesn't need radios: both apps compile, 7/7 unit tests pass on each platform, two Node peers sync over LAN with cloud relay off, and the Android app syncs notes and questions with a Node peer (on the emulator). **Bluetooth, AWDL and Wi-Fi Aware can only be tested by you on real devices.** That's this guide.

---

## 0. One-time setup (about 20 min)

### Mac
```bash
cd ~/Desktop/ditto/brain && npm install
```

### Pixel 9a (Android)
1. On the phone: Settings → About phone → tap **Build number** 7 times, then Settings → System → Developer options → **USB debugging** on.
2. Open `~/Desktop/ditto/android` in Android Studio **Meerkat (2024.3.1) or newer**, plug in the Pixel and press **Run**. Older versions (e.g. 2024.2 Ladybug) fail Gradle sync with "Latest supported version is AGP 8.8.0" and show "Add Configuration" instead of **app**. If Gradle sync fails with *"Unable to download toolchain matching the requirements ({languageVersion=21, vendor=JetBrains…})"*, pull the latest repo: the daemon JDK criteria are now "17, any vendor" (see docs/versions.md).
   - Or from the terminal, with the phone plugged in:
```bash
cd ~/Desktop/ditto/android && ./gradlew installDebug
```

### iPhone 15 Pro (iOS 26). Needs **Xcode 26.2 or newer**
1. Update Xcode from the App Store. Xcode 16.4 can't install apps on iOS 26.
2. Add your Apple Team ID to `.env` as `GALLEY_DEVELOPMENT_TEAM=XXXXXXXXXX` (Xcode → Settings → Accounts shows it; a free Apple ID works, but builds expire after 7 days). Then run:
```bash
cd ~/Desktop/ditto && ./scripts/ios-secrets.sh
```
3. Open `~/Desktop/ditto/ios/GalleyBrain.xcodeproj`, pick your iPhone and press **Run**. The first time, on the phone: Settings → General → VPN & Device Management → trust your developer certificate. You may also need to turn on Developer Mode (Settings → Privacy & Security).

---

## 1. Gate sync (with internet, once per device)

In Mode A every device must sign in to Ditto once while online. After that it works offline for about 3 days (docs/ditto-notes.md §3).

1. With Wi-Fi/internet **on**, open Galley Brain on the Pixel and the iPhone. Enter a name and zone, then **allow** Bluetooth / Nearby devices / Local Network / Notifications.
2. Open the **Mesh** tab. ✅ Expect **Signed in: yes (certificate cached)** on both.
3. On the Mac:
```bash
cd ~/Desktop/ditto/brain && npm run probe -- --name "Mac galley" --zone fwd-galley
```
   ✅ Expect `authenticated true`. If macOS asks whether the terminal app may use Bluetooth, allow it.

## 2. Airplane mode test (the acceptance test)

1. **Pixel and iPhone:** turn **Airplane mode on**, then turn **Bluetooth on** and **Wi-Fi on** again (not connected to any network). Unplug Ethernet or USB tethering.
2. **Mac:** turn Wi-Fi off (or disconnect from the network); keep Bluetooth on. Restart the probe with Bluetooth and Apple P2P Wi-Fi only:
```bash
npm run probe -- --name "Mac galley" --zone fwd-galley --transports ble,awdl
```
3. Wait about 30 s, then check the **Mesh** tab on both phones:
   - ✅ iPhone ↔ Pixel shows **Bluetooth LE** (the only shared radio between iOS and Android).
   - ✅ iPhone ↔ Mac shows **P2P Wi-Fi** (AWDL) and/or **Bluetooth LE**.
   - ✅ Pixel ↔ Mac shows **Bluetooth LE**.
   - ✅ "Ditto Server: not connected" and the top bar says "**2 devices in mesh**".
4. Post a note on each device (Notes → **Note**, or type `note <text>` in the probe). ✅ It appears on the other two within a few seconds. **Write down roughly how many seconds it takes**; that goes in the README.
5. Ask a question on the iPhone (Ask tab). ✅ It shows **QUEUED** on all three, with the banner "Brain not in range". That's correct: the brain arrives in Phase 2.

## 3. Bluetooth-only proof
1. On the iPhone Mesh tab, turn **LAN / Wi-Fi** and **AWDL** off. On the Pixel, turn **LAN / Wi-Fi** and **Wi-Fi Aware** off.
2. Post another note on each phone. ✅ It still syncs, and every link shows only **Bluetooth LE**.

## 4. Restart / rejoin
1. Swipe-kill the app on the Pixel. Post 2 notes from the iPhone.
2. Reopen the app on the Pixel. ✅ Both notes appear within seconds and nothing is duplicated.
3. Walk the Pixel out of Bluetooth range (another room, ~20–30 m), post a note on it, then walk back. ✅ The note reaches the iPhone shortly after you're back in range.

## 5. What to send me
- Screenshots of the **Mesh** tab on both phones during step 2.
- The note sync time from step 2.4 and anything that didn't match a ✅.
- The probe's terminal output (it prints a line for every mesh change).

## Known limitations in Phase 1
- No brain or answers yet (Phase 2); questions stay QUEUED.
- No photos on notes yet (Phase 3).
- iOS: keep the app in the foreground. iOS limits Bluetooth for background apps. Android keeps syncing in the background through Ditto's foreground service (you'll see a "mesh active" notification).
- Multi-hop on a table needs the "simulated range" mode coming in Phase 3 (docs/plan.md §5).

---

## Results: first hardware run (2026-11-30)

Devices: Pixel 9a (Android 17), iPhone 15 Pro (iOS 26), MacBook running the mesh probe with `--transports awdl --offline` (AWDL only, no Ditto Server connection). Every device has cloud upload off (`SmallPeersOnly`), so no note can travel through the cloud: the only paths are peer-to-peer.

The Mac and the Pixel share **no** radio (Mac: AWDL only; Pixel: no AWDL), so every note between them **had to be relayed by the iPhone**: a real 2-hop mesh. Both phones were in airplane mode with Bluetooth on.

| # | Path | Transport per hop | Time to appear |
| - | - | - | - |
| — | Pixel → iPhone (1 hop) | Bluetooth LE only (Pixel's LAN and Wi-Fi Aware switched off) | ≤ 3 s |
| 1 | Mac → iPhone (1 hop) | AWDL | seconds (first screenshot) |
| 2 | **Pixel → iPhone → Mac (2 hops)** | BLE → AWDL | **3.5 s** |
| 5 | **Mac → iPhone → Pixel (2 hops)** | AWDL → BLE | **2.6 s** |
| 6 | Mac → iPhone → Pixel (2 hops) | AWDL → BLE | **2.6 s** |
| 7 | iPhone → Mac (1 hop) / iPhone → Pixel (1 hop) | AWDL / BLE | 3.1 s / **86.6 s** (first sync right after the iPhone app restarted) |
| 8 | iPhone → Mac / iPhone → Pixel | AWDL / BLE | 0.2 s / **2.7 s** |
| 9 | iPhone → Mac / iPhone → Pixel | AWDL / BLE | 3.2 s / **2.6 s** |

Notes on this run:
- iPhone notes (7–9) were posted with the Debug-only link `galleybrain://debug/note?text=…`, sent by `xcrun devicectl device process launch --payload-url …`, because a physical iPhone's screen can't be tapped from a script.
- **Cold-link observation:** both slow Bluetooth results (test 1, about 2 min; test 7, 86.6 s) were the **first sync over the iPhone↔Pixel BLE link right after the iPhone reconnected** (airplane mode toggled / app reinstalled). On the same link a minute later it took 2.6 to 2.7 s. Not yet explained; it matters for the "kill a node, mesh heals" demo, so it's a Phase 3 investigation (Ditto debug logs, warm-up before filming).
- Tests 1 and 4 looked slow (around 2 min, or "never") on the Pixel. The notes had arrived, but the Android list kept its scroll position and hid new items above the fold. Fixed in the app (lists now follow new items while you're at the top); tests 5 and 6 are after the fix.
- Mid-run, the Pixel's Wi-Fi was switched on in airplane mode and joined the home network, and the iPhone's Wi-Fi was on too. That doesn't change the data path (no uploads, Mac offline, no shared radio between Mac and Pixel), but it isn't the "router off" setup yet. The 6+ device, router-off rehearsal is part of Phase 3.
- The Mac can't use Bluetooth from a process started by the Claude Code CLI: macOS kills it because the CLI has no `NSBluetoothAlwaysUsageDescription` (Terminal.app has none either). AWDL works without that permission.
