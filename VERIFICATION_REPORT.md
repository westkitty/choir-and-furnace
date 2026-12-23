# Verification Report — The Choir & The Furnace

**Overall Status**: PASS
**Verified At**: 2026-12-23T12:43:01.490Z
**Runtime**: Headless Chromium (Playwright) against production Vite build (`dist/`)

## 1. Overclock-to-Breach Determinism (Demon Vault I · Khargoth)
- **Status**: PASS
- Starting Escape Pressure: `14%`
- Monotonic pressure increase under Overclock: `true`
- Deterministic breach reached at step `20` (`5.00s` simulated time)
- Permanent burning Rift-Scars created: `1`
- Regional Tyrant spawned on distant ridge: `1`
- Cascading shockwave stress on adjacent vaults: Vault II `+19.25%`, Vault III `+19.25%`

## 2. Asymmetric Angel Judgment, Cascading Smite & Blinding Sanctum Build-Block
- **Status**: PASS
- Angel Breach triggered (Vault II · Aurephiel): `true`
- Permanent Blinding Sanctums branded: `1`
- Buildings permanently frozen into Pillars of Salt & Glass: `6`
- Adjacent Demon vaults smited by divine fury: `["vault-3"]` (Vault III pressure: `37.25%` -> `100%`)
- **Blinding Sanctum Build-Block**:
  - Foundry inside Blinding Sanctum rejected: `true` (`Blocked by permanent Blinding Sanctum (Aurephiel) — no forge, smelter, or dark ward can ever be built here.`)
  - Dark ward inside Blinding Sanctum rejected: `true`
  - Greenhouse inside Blinding Sanctum allowed: `true`
- Perimeter Capture Ritual into empty Vault V succeeded: `true`

## 3. IndexedDB Persistence & JSON Export/Import Round-Trip
- **IndexedDB Full-Reload Persistence**: PASS
  - Persisted Rift-Scars: `["rift-22","rift-28"]`
  - Persisted Blinding Sanctums: `["sanc-26"]`
  - Persisted Salt-Glass Pillars: `["bld-1","bld-2","bld-3","bld-4","bld-5","bld-10"]`
  - Persisted Roosted Tyrants: `["tyr-23","tyr-29"]`
  - Persisted Book of Names entries: `10` (top entry `book-33`)
- **JSON Backup Export -> Reset -> Import Round-Trip**: PASS (`13749` bytes exported & restored identically)

## 4. Console Health & Render Timing
- Console errors: `0`
- Uncaught page errors: `0`
- Software WebGL (SwiftShader) headless sample: `15.4 fps` over `10` frames
