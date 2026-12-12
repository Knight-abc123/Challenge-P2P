# Challenge-P2P

An open-source, serverless **peer-to-peer live quiz & challenge platform**—zero central database, zero email/OAuth logins, and full offline + internet mesh support.

[![Get it on Obtainium](https://img.shields.io/badge/Get_it_on-Obtainium-6b21a8?style=for-the-badge)](https://apps.obtainium.imranr.dev/redirect?r=obtainium://app/%7B%22id%22%3A%22org.challengep2p.app%22%2C%22url%22%3A%22https%3A%2F%2Fgithub.com%2FKnight-abc123%2FChallenge-P2P%22%2C%22author%22%3A%22Knight-abc123%22%2C%22name%22%3A%22Challenge-P2P%22%7D)

## Features
- **Passwordless Identity:** Auto-generated 16-character User ID + editable Display Name (with name history).
- **Dual P2P Mesh Transport:**
  - **Offline LAN / Hotspot (Android APK):** Automatic UDP discovery + mutual-TLS mesh sockets pinned to a static certificate (`MeshNode.java`), with multi-hop gossip relay.
  - **Over the Internet:** Decentralized WebRTC DataChannels via [Trystero](https://github.com/dmotz/trystero) over Nostr relays.
- **MCQ & Written Quizzes:** Single-choice, multi-answer, `x2` double points, speed scoring, paste detection, autosave, and manual teacher grading.
- **5-Second Auto-Pilot:** If the host exits without ending the session, questions and 5-second breakdown/leaderboard phases continue automatically until the host rejoins.
- **Export & Backup:** Import/export `.json` challenges, full `.json` backups, and JPEG/PDF result reports.
- **NOOR-O:** Built-in live companion + assistant.

## Install & Updates (Android)
- **Obtainium (Recommended):** Tap the **Get it on Obtainium** badge above, or add `https://github.com/Knight-abc123/Challenge-P2P` inside [Obtainium](https://github.com/ImranR98/Obtainium).
- **Direct APK:** Download from [GitHub Releases](https://github.com/Knight-abc123/Challenge-P2P/releases).

## Build on Termux
```bash
pkg install -y nodejs git openssl openjdk-21 aapt2 dx apksigner zip curl
bash android-apk/build-apk.sh
```
> Keep your `certs/` directory private and backed up so future APK updates share the same signing keystore.

## Static Web / Local Server
Serve `public/` on any static host (e.g. GitHub Pages), or run `npm install && npm start`.

## License & Author
[MIT License](LICENSE) &bull; [FaresFares.org](https://FaresFares.org)

## Web Version

https://Challenge.FaresFares.org/
