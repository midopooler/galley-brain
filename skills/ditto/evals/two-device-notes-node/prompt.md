---
tags: [ditto, acceptance]
max_turns: 60
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

Build me a minimal notes app with Ditto that syncs between two devices peer to peer, so it keeps working with no internet once each device has been set up. A Node.js + TypeScript command-line app is fine: add a note, list notes, and print new notes as they arrive from the other device. My Ditto credentials (database ID, server URL and development token from the Ditto Portal) should live in a .env file that never gets committed. Include a short README that explains how to run it on two machines and how to check that a note really travelled device to device and not through the cloud.
