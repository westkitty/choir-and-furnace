# The Choir & The Furnace

A persistent 3D browser dark-mythic gothic-industrial world-builder built with **Three.js**, **TypeScript**, **Vite**, and **WebAudio API**.

Capture, imprison, and siphon power from procedurally named **Demons** (`Ash-Lord`, `Maw-Engine`, `Whisper-Fiend`) and **Angels** (`Six-Winged Watcher`, `Bell-Seraph`, `Glass-Throne`) inside glass-and-iron **Containment Vaults**—and live with the permanent, asymmetric scars whenever a bound entity breaks free.

## Core Systems
- **3D Gothic-Industrial Citadel**: Terraced obsidian-and-brass mesa, pulsing crimson/gold/twilight power conduits, custom GLSL rune-ward fracture shaders, animated bound entities, perimeter capture monoliths, and distant jagged Tyrant Ridges.
- **Twilight Dynamos & Overclocking**: Wire a Demon vault and an Angel vault together for `+160%` surge output while their opposing auras constantly stress both cages. Overclock any vault for emergency surge power, visibly cracking its wards and bleeding corruption into neighboring streets.
- **Asymmetric Permanent Escape Consequences**:
  - **Demon Breach**: Shatters the vault in 3D, tears a permanent burning **Rift-Scar** with rising embers, sends a shockwave stressing adjacent vaults, and roosts on a distant ridge as a persistent **Regional Tyrant** raiding convoys until recaptured.
  - **Angel Judgment**: Erupts in blinding golden geometry, permanently turns nearby foundries/buildings into frozen crystalline **Pillars of Salt & Glass**, smites nearby Demon vaults open in divine fury, and brands a permanent **Blinding Sanctum** where no forge, smelter, or dark ward can ever be built again.
- **Book of Names & Breaches + Offline-First Persistence**: Every bound, overclocked, twilight-wired, escaped, and recaptured entity is logged with its procedural SVG sigil and persisted to **IndexedDB** with one-tap **JSON Backup & Restore**.
- **Procedural WebAudio Soundscape**: Cathedral choral fifths, deep furnace rumble, crackling ward glass, brass alarm bells, demonic rift thunder, and golden chordal detonations.

## Local Development & Verification
```bash
npm install
npm run dev
npm run build
npm run verify
```

See [`VERIFICATION_REPORT.md`](./VERIFICATION_REPORT.md) for headless Playwright proof of overclock-to-breach determinism, asymmetric scar persistence, Blinding Sanctum build-block enforcement, and IndexedDB/JSON round-trip fidelity.
