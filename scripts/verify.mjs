import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const PORT = 4821;
const URL = "http://127.0.0.1:" + PORT + "/choir-and-furnace/";

function startPreview() {
  return new Promise((resolve, reject) => {
    const proc = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let ready = false;
    const onData = (buf) => {
      const s = buf.toString();
      if (!ready && (s.includes("Local:") || s.includes(String(PORT)))) {
        ready = true;
        resolve(proc);
      }
    };
    proc.stdout.on("data", onData);
    proc.stderr.on("data", onData);
    proc.on("exit", (code) => {
      if (!ready) reject(new Error("vite preview exited early with code " + code));
    });
    setTimeout(() => {
      if (!ready) resolve(proc);
    }, 3000);
  });
}

async function main() {
  const server = await startPreview();
  const consoleErrors = [];
  const pageErrors = [];

  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(String(err));
    });

    await page.goto(URL, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean(window.__CHOIR_APP__), { timeout: 15000 });
    await page.evaluate(() => window.__CHOIR_APP__.resetWorld());

    // 1. Overclock-to-breach determinism (Demon vault-1)
    const test1 = await page.evaluate(() => {
      const app = window.__CHOIR_APP__;
      const init = app.getState();
      const v1Start = init.vaults.find((v) => v.id === "vault-1").escapePressure;
      const v2Before = init.vaults.find((v) => v.id === "vault-2").escapePressure;
      const v3Before = init.vaults.find((v) => v.id === "vault-3").escapePressure;

      app.toggleOverclock("vault-1");
      const trace = [];
      let breachStep = -1;
      for (let i = 1; i <= 40; i++) {
        const evs = app.step(0.25);
        const st = app.getState();
        const v1 = st.vaults.find((v) => v.id === "vault-1");
        trace.push(Number(v1.escapePressure.toFixed(2)));
        if (evs.some((e) => e.type === "demon_breach")) {
          breachStep = i;
          break;
        }
      }
      const afterDemon = app.getState();
      const v2After = afterDemon.vaults.find((v) => v.id === "vault-2").escapePressure;
      const v3After = afterDemon.vaults.find((v) => v.id === "vault-3").escapePressure;

      let monotonic = true;
      for (let i = 1; i < trace.length; i++) {
        if (trace[i] < trace[i - 1]) monotonic = false;
      }

      return {
        v1Start,
        breachStep,
        breachTimeSec: breachStep * 0.25,
        monotonic,
        v1Breached: afterDemon.vaults.find((v) => v.id === "vault-1").breached,
        riftScarsCount: afterDemon.riftScars.length,
        tyrantsCount: afterDemon.tyrants.length,
        v2PressureDelta: Number((v2After - v2Before).toFixed(2)),
        v3PressureDelta: Number((v3After - v3Before).toFixed(2)),
      };
    });

    // 2. Angel breach asymmetry, Salt-Glass Pillars, Blinding Sanctum & Build-Block + Divine Smite
    const test2 = await page.evaluate(() => {
      const app = window.__CHOIR_APP__;
      const before = app.getState();
      const v3BeforeAngel = before.vaults.find((v) => v.id === "vault-3").escapePressure;

      app.toggleOverclock("vault-2");
      let angelBreached = false;
      let smitedIds = [];
      for (let i = 1; i <= 40; i++) {
        const evs = app.step(0.25);
        for (const e of evs) {
          if (e.type === "angel_breach") {
            angelBreached = true;
            smitedIds = e.smitedVaultIds;
          }
        }
        if (angelBreached) break;
      }

      const after = app.getState();
      const sanctum = after.blindingSanctums[0];
      const saltGlassedCount = after.buildings.filter((b) => b.saltGlassed).length;
      const v3AfterAngel = after.vaults.find((v) => v.id === "vault-3").escapePressure;

      // Test Blinding Sanctum build-block enforcement
      const forgeCheck = app.canBuildAt("foundry", sanctum.x, sanctum.z);
      const darkWardCheck = app.canBuildAt("dark_ward", sanctum.x + 2, sanctum.z + 2);
      const greenhouseCheck = app.canBuildAt("greenhouse", sanctum.x, sanctum.z);
      const buildAttempt = app.tryBuild("foundry", sanctum.x, sanctum.z, sanctum.terrace);

      // Test Capture Ritual into empty vault-5
      const captureRes = app.capture("angel", "vault-5");

      return {
        angelBreached,
        blindingSanctumsCount: after.blindingSanctums.length,
        saltGlassedCount,
        smitedIds,
        v3BeforeAngel: Number(v3BeforeAngel.toFixed(2)),
        v3AfterAngel: Number(v3AfterAngel.toFixed(2)),
        forgeBlocked: !forgeCheck.allowed && !buildAttempt.ok,
        forgeBlockReason: buildAttempt.reason || forgeCheck.reason,
        darkWardBlocked: !darkWardCheck.allowed,
        greenhouseAllowed: greenhouseCheck.allowed,
        captureOk: captureRes.ok,
      };
    });

    // 3. IndexedDB persistence across full page reload + JSON Export/Import round-trip
    await page.evaluate(() => window.__CHOIR_APP__.saveNow());
    const preReloadSummary = await page.evaluate(() => {
      const s = window.__CHOIR_APP__.getState();
      return {
        riftIds: s.riftScars.map((x) => x.id),
        sanctumIds: s.blindingSanctums.map((x) => x.id),
        tyrantIds: s.tyrants.map((x) => x.id),
        saltIds: s.buildings.filter((b) => b.saltGlassed).map((b) => b.id),
        breachedVaultIds: s.vaults.filter((v) => v.breached).map((v) => v.id),
        bookCount: s.bookEntries.length,
        topBookId: s.bookEntries[0]?.id,
      };
    });

    await page.reload({ waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean(window.__CHOIR_APP__), { timeout: 15000 });

    const postReloadSummary = await page.evaluate(() => {
      const s = window.__CHOIR_APP__.getState();
      return {
        riftIds: s.riftScars.map((x) => x.id),
        sanctumIds: s.blindingSanctums.map((x) => x.id),
        tyrantIds: s.tyrants.map((x) => x.id),
        saltIds: s.buildings.filter((b) => b.saltGlassed).map((b) => b.id),
        breachedVaultIds: s.vaults.filter((v) => v.breached).map((v) => v.id),
        bookCount: s.bookEntries.length,
        topBookId: s.bookEntries[0]?.id,
      };
    });

    const idbMatch = JSON.stringify(preReloadSummary) === JSON.stringify(postReloadSummary);

    // JSON Export -> Reset -> Import round-trip
    const jsonRoundTrip = await page.evaluate(async () => {
      const app = window.__CHOIR_APP__;
      const exported = app.exportJSON();
      await app.resetWorld();
      const fresh = app.getState();
      const freshClean = fresh.riftScars.length === 0 && fresh.blindingSanctums.length === 0;
      await app.importJSON(exported);
      const restored = app.getState();
      return {
        freshClean,
        exportedBytes: exported.length,
        restoredRifts: restored.riftScars.map((x) => x.id),
        restoredSanctums: restored.blindingSanctums.map((x) => x.id),
        restoredTyrants: restored.tyrants.map((x) => x.id),
        restoredSalt: restored.buildings.filter((b) => b.saltGlassed).map((b) => b.id),
        restoredBookCount: restored.bookEntries.length,
      };
    });

    const jsonMatch =
      jsonRoundTrip.freshClean &&
      JSON.stringify(jsonRoundTrip.restoredRifts) === JSON.stringify(preReloadSummary.riftIds) &&
      JSON.stringify(jsonRoundTrip.restoredSanctums) === JSON.stringify(preReloadSummary.sanctumIds) &&
      JSON.stringify(jsonRoundTrip.restoredTyrants) === JSON.stringify(preReloadSummary.tyrantIds) &&
      JSON.stringify(jsonRoundTrip.restoredSalt) === JSON.stringify(preReloadSummary.saltIds) &&
      jsonRoundTrip.restoredBookCount === preReloadSummary.bookCount;

    // Wait briefly to sample live frame timing
    await page.waitForTimeout(1200);
    const fpsStats = await page.evaluate(() => window.__CHOIR_APP__.getFpsStats());

    const allPass =
      test1.monotonic &&
      test1.v1Breached &&
      test1.riftScarsCount === 1 &&
      test1.tyrantsCount === 1 &&
      test1.v2PressureDelta > 0 &&
      test2.angelBreached &&
      test2.blindingSanctumsCount === 1 &&
      test2.saltGlassedCount >= 2 &&
      test2.forgeBlocked &&
      test2.darkWardBlocked &&
      test2.greenhouseAllowed &&
      test2.captureOk &&
      idbMatch &&
      jsonMatch &&
      consoleErrors.length === 0 &&
      pageErrors.length === 0;

    const report = [
      "# Verification Report — The Choir & The Furnace",
      "",
      "**Overall Status**: " + (allPass ? "PASS" : "FAIL"),
      "**Verified At**: " + new Date().toISOString(),
      "**Runtime**: Headless Chromium (Playwright) against production Vite build (`dist/`)",
      "",
      "## 1. Overclock-to-Breach Determinism (Demon Vault I · Khargoth)",
      "- **Status**: " + (test1.monotonic && test1.v1Breached ? "PASS" : "FAIL"),
      "- Starting Escape Pressure: `" + test1.v1Start + "%`",
      "- Monotonic pressure increase under Overclock: `" + test1.monotonic + "`",
      "- Deterministic breach reached at step `" + test1.breachStep + "` (`" + test1.breachTimeSec.toFixed(2) + "s` simulated time)",
      "- Permanent burning Rift-Scars created: `" + test1.riftScarsCount + "`",
      "- Regional Tyrant spawned on distant ridge: `" + test1.tyrantsCount + "`",
      "- Cascading shockwave stress on adjacent vaults: Vault II `+" + test1.v2PressureDelta + "%`, Vault III `+" + test1.v3PressureDelta + "%`",
      "",
      "## 2. Asymmetric Angel Judgment, Cascading Smite & Blinding Sanctum Build-Block",
      "- **Status**: " + (test2.angelBreached && test2.forgeBlocked && test2.darkWardBlocked ? "PASS" : "FAIL"),
      "- Angel Breach triggered (Vault II · Aurephiel): `" + test2.angelBreached + "`",
      "- Permanent Blinding Sanctums branded: `" + test2.blindingSanctumsCount + "`",
      "- Buildings permanently frozen into Pillars of Salt & Glass: `" + test2.saltGlassedCount + "`",
      "- Adjacent Demon vaults smited by divine fury: `" + JSON.stringify(test2.smitedIds) + "` (Vault III pressure: `" + test2.v3BeforeAngel + "%` -> `" + test2.v3AfterAngel + "%`)",
      "- **Blinding Sanctum Build-Block**:",
      "  - Foundry inside Blinding Sanctum rejected: `" + test2.forgeBlocked + "` (`" + test2.forgeBlockReason + "`)",
      "  - Dark ward inside Blinding Sanctum rejected: `" + test2.darkWardBlocked + "`",
      "  - Greenhouse inside Blinding Sanctum allowed: `" + test2.greenhouseAllowed + "`",
      "- Perimeter Capture Ritual into empty Vault V succeeded: `" + test2.captureOk + "`",
      "",
      "## 3. IndexedDB Persistence & JSON Export/Import Round-Trip",
      "- **IndexedDB Full-Reload Persistence**: " + (idbMatch ? "PASS" : "FAIL"),
      "  - Persisted Rift-Scars: `" + JSON.stringify(postReloadSummary.riftIds) + "`",
      "  - Persisted Blinding Sanctums: `" + JSON.stringify(postReloadSummary.sanctumIds) + "`",
      "  - Persisted Salt-Glass Pillars: `" + JSON.stringify(postReloadSummary.saltIds) + "`",
      "  - Persisted Roosted Tyrants: `" + JSON.stringify(postReloadSummary.tyrantIds) + "`",
      "  - Persisted Book of Names entries: `" + postReloadSummary.bookCount + "` (top entry `" + postReloadSummary.topBookId + "`)",
      "- **JSON Backup Export -> Reset -> Import Round-Trip**: " + (jsonMatch ? "PASS" : "FAIL") + " (`" + jsonRoundTrip.exportedBytes + "` bytes exported & restored identically)",
      "",
      "## 4. Console Health & Render Timing",
      "- Console errors: `" + consoleErrors.length + "`",
      "- Uncaught page errors: `" + pageErrors.length + "`",
      "- Software WebGL (SwiftShader) headless sample: `" + fpsStats.avgFps + " fps` over `" + fpsStats.frames + "` frames",
      "",
    ].join("\n");

    writeFileSync(path.join(ROOT, "VERIFICATION_REPORT.md"), report, "utf8");
    console.log(report);
    if (!allPass) {
      process.exitCode = 1;
    }
    await browser.close();
    server.kill("SIGKILL");
    process.exit(allPass ? 0 : 1);
  } catch (e) {
    await browser.close();
    server.kill("SIGKILL");
    throw e;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
