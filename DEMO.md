# Galley Brain demo

How to run the live demo and film the 2-minute video: a question asked on a phone that **can't reach the Raspberry Pi directly** gets a cited answer that **streams in through other crew devices**, with the internet and the router off. Then a relay device is switched off mid-answer and the answer keeps coming.

Everything here is fictional: Aerolume is not a real airline, and the manuals are synthetic. Say so on screen.

## What you need

| Item | Notes |
| - | - |
| Raspberry Pi 5 running the brain | `brain/setup.sh` done ([docs/pi-setup.md](docs/pi-setup.md)). Fan fitted (the CanaKit case fan is fine). |
| 3 or more crew devices with the app | Android and/or iPhone. The full "wow" version uses 5 (6+ devices with the Pi). The minimum for the kill-a-node step is 3: one asker and two relays. |
| A monitor + USB mouse on the Pi (or a laptop) for the dashboard | Shows the brain's live view of the mesh. Simplest: a monitor on the Pi's HDMI port, which needs no network at all (see [Dashboard without the router](#dashboard-without-the-router)). The mouse is for the *Simulated range* ticks. |
| Power for everything | Phones lose charge quickly with Bluetooth and the screen always on. |

**The Mac as a crew node.** If you're short of phones, the Mac can be a relay with the mesh probe (`cd brain && npm run probe -- --name "Mac galley" --offline`). Run it from macOS **Terminal**, not from an editor's built-in terminal, so macOS can ask for Bluetooth and Local Network permission. Without Bluetooth it can still link to iPhones over Apple P2P Wi-Fi (AWDL), but not to the Pi or Android phones.

## The day before

1. **Every device must sign in online once.** Open the app on every phone (and the brain and probe) with internet on. The development sign-in lasts about 3 days, after which a device has to come online again ([ditto-notes §3](docs/ditto-notes.md#3-identity-auth-and-licensing-in-v5-the-big-one)).
2. Install the latest builds (`cd android && ./gradlew installDebug`; for iOS, run from Xcode).
3. In each app, set the **crew name** and **zone** on first launch. Use short, distinct names you can read on the dashboard (e.g. "Ana", "Ben", "Chen").
4. Check the dashboard opens where you'll show it: the Pi's own monitor (`kiosk.sh`) or a laptop ([below](#dashboard-without-the-router)).
5. Optional: clear old test data with **Reset demo data** on the dashboard. This deletes **all** notes, questions and answers on every connected device and can't be undone.

## Table layout

All devices on one table are well within Bluetooth range of each other, so "out of range" is **simulated**: the dashboard's *Simulated range* list makes the brain refuse direct links to the devices you untick. Their traffic then has to hop through other crew devices. Links between crew devices are never blocked. Say this in the video; don't present a table-top demo as real distance.

```
   FORWARD                                                        AFT
 ┌───────────────────────────────────────────────────────────────────┐
 │  [Pi brain]      [R1 relay]                         [A asker]     │
 │   + fan          ticked                             UNTICKED      │
 │                                                                   │
 │  [monitor:       [R2 relay]        [C crew]         [D crew]      │
 │   dashboard]     ticked            ticked           UNTICKED      │
 └───────────────────────────────────────────────────────────────────┘
        ▲ monitor + mouse on the Pi's HDMI/USB (dashboard only, no network)
```

| Device | Role | Simulated range | What it shows during the demo |
| - | - | - | - |
| Raspberry Pi | Brain | — | Nothing (headless). Its view is the dashboard. |
| R1 | Relay 1 | ticked (direct link to the Pi) | Ask tab: the answer arrives here too, as on every device. |
| R2 | Relay 2 | ticked | Same. Must also link to A, so the answer survives R1 going away. |
| A | **Asker** | **unticked** (2 hops) | Ask tab, **this is the hero phone**: film over the shoulder. |
| C, D | Extra crew | C ticked, D unticked | Notes tab: notes appear here within seconds. D shows a second 2-hop device. |

With only 3 crew devices, use A, R1 and R2 and skip C and D.

## Before you start filming

1. Router **off** (unplug it). The Pi loses its Wi-Fi network; that's expected.
2. On every phone: **airplane mode on, then Bluetooth on and Wi-Fi on** (not joined to any network). Screen auto-lock **off**. iOS restricts Bluetooth for background apps, so keep the app **open in the foreground** on every iPhone. On Android, enable *Developer options → Stay awake* while charging.
3. Open the dashboard (`~/galley-brain/brain/kiosk.sh` on the Pi, or a laptop browser). Untick **A** and **D**. Within a few seconds they move to the outer ring ("2 hops via …").
4. **Warm up the links.** Add a note on A ("Pre-flight check") and wait until it shows on every device. The first sync after a Bluetooth reconnect has sometimes taken 1.5 to 2 minutes; once links are warm, a note crosses 2 hops in about 3 s ([phase1-testing.md](docs/phase1-testing.md#results-first-hardware-run-2026-11-30)).
5. On the dashboard, check that **both R1 and R2 have a line to A**. Ditto's docs say it keeps the links it already has and doesn't open a new Bluetooth link as a fallback when a Wi-Fi link drops ([ditto-notes §8](docs/ditto-notes.md#8-transports)). Don't count on a new link appearing mid-demo: the second path must already exist before you switch R1 off.
6. Check the Pi temperature chip on the dashboard is not amber or red. It reached 76 °C during a model benchmark; if it's hot, wait a minute between questions.

Set the simulated range **before** warming up (step 3 before step 4). Every range change makes the brain restart its radios for about 1.5 s so links are re-made under the new rules. In the rehearsal (all Bluetooth), the asker was at 2 hops 10 s after unticking it and every link was back after 20 s; ticking it again took 60 s.

**Rehearsing with the router still on?** A phone in airplane mode rejoins Wi-Fi networks it knows when you turn Wi-Fi back on, and then links through the router. Disconnect without turning Wi-Fi off (Ditto needs it on): on an iPhone, tap the Wi-Fi icon in Control Center once; on Android, open the network's settings, turn *Auto-connect* off and tap *Disconnect* (turn Auto-connect back on afterwards). With the router unplugged this doesn't come up.

## Demo script (about 4 minutes live)

| # | Do | Say (roughly) | Expect |
| - | - | - | - |
| 1 | Show the unplugged router and a phone's airplane-mode icon. | "No internet and no router. The phones are in airplane mode with Bluetooth on." | — |
| 2 | Point at the dashboard. | "This is what the onboard brain sees: every crew device and how it's linked. Blue lines are Bluetooth." | All devices on the graph. A and D on the outer ring. |
| 3 | On C, add a note "Seat 14C: nut allergy, meal checked". | "Anything crew write syncs to everyone, device to device." | The note appears on all phones within a few seconds. |
| 4 | On **A**, type seat **14C**, then tap the **Nut allergy procedure** chip. | "This phone is out of the brain's range. Its question hops through other crew devices to the Pi." | Question shows QUEUED → ANSWERING. On the dashboard the path brain → relay → A lights up amber. First words in about 2–6 s. |
| 5 | Let the answer finish. Point at the sources and timing line. | "It's a small model running on the Pi, answering only from the crew manual, and it shows which section it used." | Numbered steps; source "allergy-handling › Nut allergy procedure"; first-words and tokens-per-second figures. |
| 6 | On A, tap **Anaphylaxis**. When the answer starts streaming, switch **R1** off (airplane mode with Bluetooth off, or power it down). | "Now let's lose a device in the middle of the answer." | R1 goes grey on the dashboard. The highlighted path moves to R2 and the answer keeps streaming on A. |
| 7 | Optional, only if rehearsed: untick every device on the dashboard, ask on A, then tick R2 again. | "If the brain is out of reach, the question waits, and gets answered as soon as there's a path." | QUEUED until R2 is ticked, then it streams. Each range change re-makes the Bluetooth links, which can take a while (see [Before you start filming](#before-you-start-filming)). |
| 8 | Turn R1 back on. Tick every device on the dashboard. | — | R1 rejoins. Simulated range is off. |

**What's actually happening in step 6.** Ditto doesn't send the answer down one fixed route. Every device syncs with every device it's linked to, and relays forward the answer because they also subscribe to it. When R1 disappears, A keeps receiving the remaining parts of the answer from R2: see [Rehearsal results](#rehearsal-results-2026-11-30). The amber line on the dashboard is one shortest path drawn for the viewer, not a route Ditto chose. Ditto's docs say v5 stops trying to reach a crashed peer in under 15 s ([ditto-notes §8](docs/ditto-notes.md#8-transports)), so R1 may take that long to go grey even though A never stops receiving.

## 2-minute video shot list

Record the phones' screens (iOS Control Center screen recording; Android quick-settings Screen record), the dashboard (film the Pi's monitor; or, with a laptop, QuickTime screen recording), and the table with a camera. Clap once on camera at the start of each take to line up the recordings.

| Time | Shot | On screen | Caption / voice-over |
| - | - | - | - |
| 0:00–0:08 | Wide: the table. Hand unplugs the router. | Pi, monitor, phones. | "35,000 ft. No internet." |
| 0:08–0:15 | Close-up: a phone's status bar. | Airplane mode, Bluetooth on. | "Crew phones in airplane mode." |
| 0:15–0:25 | Dashboard, full screen. | Live mesh graph, Pi at the centre. | "An onboard Raspberry Pi runs a local AI over the crew manual. Phones mesh over Bluetooth with Ditto." |
| 0:25–0:35 | Dashboard: untick A. | A slides to the outer ring. | "Simulated range: this phone can't reach the Pi directly." |
| 0:35–0:45 | Over the shoulder on A: seat 14C, tap *Nut allergy procedure*. | Question card: QUEUED → ANSWERING. | "One tap." |
| 0:45–1:05 | Split screen: A streaming / dashboard path lit. | Answer streams word by word; amber path brain → relay → A. | "The answer streams in, relayed through another crew phone." |
| 1:05–1:12 | Close-up: sources and timing on A. | "allergy-handling › Nut allergy procedure", first words in ~N s. | "Cited from the manual. All on-device." |
| 1:12–1:20 | On A: tap *Anaphylaxis*. | Answer starts streaming. | "Now we lose a device mid-answer…" |
| 1:20–1:35 | Hand switches R1 off / dashboard. | R1 greys out; path moves to R2; A still streaming. | "…and the mesh heals. The answer keeps coming." |
| 1:35–1:50 | Pan across all phones. | Same Q&A and the 14C note on every screen. | "Every crew device has the answer and the notes, without the internet." |
| 1:50–2:00 | End card. | Project name, "Ditto mesh · Raspberry Pi · open models", "Fictional airline, synthetic manuals." | — |

Use the timings you measure on the day for the "~N s" caption. Don't add numbers you didn't see.

## Dashboard without the router

The dashboard is a web page served by the brain on port 8787. With the router on, it's at `http://galley-brain.local:8787`.

### Option A: a monitor on the Pi (recommended)

Raspberry Pi OS with desktop logs in automatically, so a monitor on the Pi's HDMI port can show the dashboard with no network at all. From a terminal on the Pi, or over SSH before you switch the router off:
```bash
~/galley-brain/brain/kiosk.sh        # full-screen dashboard; KIOSK_SCALE=1.5 for bigger text
~/galley-brain/brain/kiosk.sh stop   # close it (or Alt+F4 with a keyboard)
```
Plug a USB mouse into the Pi to click the *Simulated range* ticks.

The browser takes CPU from the model. Answers slowed from 8.4 to 5.9 tokens/s with the dashboard on the Pi's screen and llama.cpp on 4 threads ([streaming.md](docs/streaming.md#showing-the-dashboard-on-the-pis-own-screen)). With 3 threads (`setup.sh` now uses 3) the impact should be much smaller; measure it on the day. On a Pi set up before this change, switch once:
```bash
sudo sed -i 's/ -t 4$/ -t 3/' /etc/systemd/system/galley-llm-chat.service && sudo systemctl daemon-reload && sudo systemctl restart galley-llm-chat
```

### Option B: a laptop on an Ethernet cable

> Not yet tested on this Pi. Run these steps once with the router still on, then test with it off.

Connect the laptop to the Pi with an Ethernet cable (a MacBook needs a USB-C Ethernet adapter) and let the Pi hand the laptop an address.

On the Pi (once):
```bash
sudo nmcli connection add type ethernet ifname eth0 con-name galley-dashboard ipv4.method shared ipv6.method link-local connection.autoconnect-priority 10
```
`ipv4.method shared` makes NetworkManager give the Pi `10.42.0.1` on that cable and run a small DHCP server for whatever is plugged in (`dnsmasq-base` is already installed).

Test:
1. Plug the cable into the Pi and the laptop. On the Mac, *System Settings → Network* should show the Ethernet adapter with a `10.42.0.x` address within about 10 s.
2. Open `http://10.42.0.1:8787` on the laptop. `http://galley-brain.local:8787` should also work over the cable.
3. Unplug the router and reload: the dashboard should keep working.
4. SSH over the same cable: `ssh midopooler@10.42.0.1`.

The Pi also offers itself as a gateway on that cable. If the Mac loses its internet while the cable is in, open *System Settings → Network → ⋯ → Set Service Order* and move Wi-Fi above the Ethernet adapter.

**Don't plug the Pi into a real network with this profile active**: it would offer addresses on that network. After the demo, remove it with `sudo nmcli connection delete galley-dashboard`.

**Fallback (no Ethernet adapter):** the Pi can host its own Wi-Fi network for the laptop: `sudo nmcli device wifi hotspot ifname wlan0 con-name galley-dash ssid GalleyDash password '<choose one>'`, then join *GalleyDash* from the laptop and open `http://10.42.0.1:8787`. Downsides: it replaces the Pi's normal Wi-Fi connection while it's on, and Wi-Fi and Bluetooth share one radio chip on the Pi 5, which may slow the Bluetooth mesh. Don't let the phones join it, or they'll link over Wi-Fi instead of Bluetooth. Turn it off with `sudo nmcli connection down galley-dash`.

## Timings to expect

Measured on this hardware (Pi 5 8 GB, Qwen2.5-1.5B-Instruct Q4_0, iPhone 15 Pro, Pixel 9a):

| What | Measured | Where |
| - | - | - |
| First words on a phone 2 hops from the Pi | 1.9 to 5.6 s (Phase 2); 7.1 s in the all-Bluetooth rehearsal with the dashboard on the Pi's screen | [streaming.md](docs/streaming.md); rehearsal below |
| Full answer | 6 to 18 s (36 to 173 tokens at about 8 to 9 tokens/s); 12 to 28 s with the dashboard on the Pi's screen (about 7 tokens/s) | streaming.md; rehearsal below |
| Extra time from 2 mesh hops | about 0.2 to 0.3 s | streaming.md |
| Note across 2 hops (warm links) | 2.6 to 3.5 s | [phase1-testing.md](docs/phase1-testing.md) |
| First sync after a Bluetooth reconnect | up to about 1.5 to 2 min (under investigation) | phase1-testing.md |
| Simulated range change on the dashboard | about 2 s with Wi-Fi links; all Bluetooth: 10 s until the device shows 2 hops, 20 s until every link is back, 60 s to undo | dashboard test and rehearsal, 2026-11-30 |
| Relay switched off → gone from the dashboard | 6.7 s (Bluetooth turned off), 9.9 s (relay process killed); Ditto docs: under 15 s | rehearsal below |

A repeated identical question can show a much faster first token (about 0.2 s) because llama.cpp reuses the cached prompt. Don't film a repeat and present it as typical.

## Rehearsal results (2026-11-30)

Devices: the Pi (brain, dashboard on its own monitor, llama.cpp on 3 threads), iPhone 15 Pro (asker "Pulkit"), Pixel 9a ("gwen") and the Mac running the mesh probe ("Mac galley", Bluetooth and Apple P2P Wi-Fi only, no cloud sync) as the two relays. Both phones in airplane mode with Bluetooth and Wi-Fi on but disconnected from any network.

**The router was not unplugged**, because the session running the tests needed the internet. No mesh device used it: every link the brain saw was Bluetooth. The Pi stayed on Wi-Fi only so the tests could read its logs. A run with the router unplugged is still to do (it also shows whether the Pi's Wi-Fi and Bluetooth, which share one radio chip, behave differently).

| Test | Result |
| - | - |
| Mesh with phones off the network | All 6 links Bluetooth (the iPhone–Mac link lost its Apple P2P Wi-Fi leg once the iPhone left the network). |
| iPhone unticked in simulated range | 2 hops after 10 s; both relays linked to it and the Pi after 20 s. |
| 2-hop answer, "Where is the AED?" (36 tokens) | iPhone: first words 7.1 s, complete 12.1 s. Pi: first token 6.9 s, done 11.8 s. Correct, both sources cited. |
| 2-hop answer, Anaphylaxis chip (160 tokens) | Pi: first token 4.1 s, done 25.6 s (7.4 tok/s). Correct, condition about a medical professional included. |
| Mac relay killed (SIGKILL) early in an answer | Gone from the dashboard 9.9 s later. The answer completed on the iPhone through the Pixel. |
| Pixel's Bluetooth turned off early in an answer (the relay on the highlighted path) | Gone from the dashboard 6.7 s later; the iPhone's route moved to the Mac. The answer completed on the iPhone. |
| Pixel's Bluetooth back on | Back in the mesh at the next check, under a minute later (not timed precisely). |

## Things that can go wrong

| Symptom | Fix |
| - | - |
| A device shows "not seen" on the dashboard | Toggle its Bluetooth off and on, keep the app in the foreground, wait up to 2 minutes. |
| Questions stay QUEUED with the brain reachable | On the Pi: `journalctl -u galley-brain -f`. The brain logs every claim and answer. |
| Dashboard says "reconnecting…" | The brain may have restarted; it comes back on its own in a few seconds. On a laptop, check the cable. |
| An app won't sync at all after a few days offline | Its development sign-in expired. Bring it online once (router on) and reopen the app. |
| Pi temperature chip is red | Wait a minute between questions; check the fan. |
| An answer leaves out a condition from the manual | The model is small (1.5B parameters) and occasionally condenses steps; for example, one anaphylaxis answer dropped "if no medical professional is on board". The cited section is the authority. Say so if asked. |

## Quick questions in the apps

The chips under the question list ask straight away, tagged with the seat typed in the *Seat* box. Each was checked against the manuals on the Pi (2026-11-30): the right section came first.

| Chip | Question sent | Manual section |
| - | - | - |
| Nut allergy procedure | A passenger is having a reaction to nuts. What is the nut allergy procedure? | allergy-handling › Nut allergy procedure |
| Anaphylaxis | A passenger is having a severe allergic reaction. What do I do? | allergy-handling › Anaphylaxis: recognising and responding |
| AED location | Where is the AED? | medical-equipment › AED: location and use |
| Oxygen bottles | Where are the portable oxygen bottles? | medical-equipment › Portable oxygen bottles |
| Power bank smoking | A passenger's power bank is smoking. What do I do? | emergency-procedures › Lithium battery fire |
| Severe turbulence | What do I do in severe turbulence? | emergency-procedures › Turbulence levels |
