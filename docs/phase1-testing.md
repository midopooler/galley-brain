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
