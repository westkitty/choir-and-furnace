import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync, renameSync, existsSync, rmSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const ARTIFACTS = path.join(ROOT, "artifacts");
const PORT = 4822;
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
  mkdirSync(ARTIFACTS, { recursive: true });
  const server = await startPreview();

  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  const videoTempDir = path.join(ARTIFACTS, "raw-video");
  mkdirSync(videoTempDir, { recursive: true });

  let rawVideoPath = "";
  let cues = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      recordVideo: { dir: videoTempDir, size: { width: 1280, height: 720 } },
    });
    const page = await context.newPage();

    await page.goto(URL, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean(window.__CHOIR_APP__), { timeout: 15000 });
    await page.evaluate(async () => {
      await window.__CHOIR_APP__.resetWorld();
      window.__CHOIR_APP__.resetAudioLog();
      window.__CHOIR_APP__.setCameraPose([0, 24, 32], [0, 3.2, 0], true);
    });

    // 0-7s: Establishing sweep across the gothic-industrial citadel & bound entities
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.__CHOIR_APP__.setCameraPose([-16, 17, 22], [0, 3.5, -1.5]));
    await page.waitForTimeout(4500);

    // 7-13s: Wire Twilight Dynamo linking Khargoth (Demon, Vault I) & Aurephiel (Angel, Vault II)
    await page.evaluate(() => {
      window.__CHOIR_APP__.selectVault("vault-1");
      window.__CHOIR_APP__.wireTwilight("vault-1", "vault-2");
      window.__CHOIR_APP__.setCameraPose([0, 15, 19], [0, 4.5, -3.5]);
    });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(ARTIFACTS, "01-citadel-vaults.png") });
    await page.waitForTimeout(3500);

    // 13-21s: Overclock BOTH Twilight Dynamo vaults -> runes crack, corruption bleeds, alarms ring
    await page.evaluate(() => {
      window.__CHOIR_APP__.toggleOverclock("vault-1");
      window.__CHOIR_APP__.toggleOverclock("vault-2");
      window.__CHOIR_APP__.setCameraPose([14, 15, 19], [0, 4.0, -2.5]);
    });
    await page.waitForTimeout(8000);

    // 21-31s: Cascading Breach! Step gently if needed to guarantee both Demon Rift-Scar & Angel Salt-Glass Judgment erupt dramatically on camera
    await page.evaluate(() => window.__CHOIR_APP__.setCameraPose([-4, 21, 27], [0, 3.0, 0]));
    await page.waitForTimeout(6000);
    await page.evaluate(() => {
      const s = window.__CHOIR_APP__.getState();
      if (s.riftScars.length === 0 || s.blindingSanctums.length === 0) {
        for (let i = 0; i < 16; i++) window.__CHOIR_APP__.step(0.25);
      }
    });
    await page.waitForTimeout(4000);

    // 31-38s: Pan across permanent Rift-Scar, frozen Salt-Glass Pillars, Blinding Sanctum, and test Blinding Sanctum build-block!
    await page.evaluate(() => window.__CHOIR_APP__.setCameraPose([18, 19, 25], [1, 2.5, 1]));
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(ARTIFACTS, "02-cascading-breach-scars.png") });
    await page.evaluate(() => {
      const s = window.__CHOIR_APP__.getState();
      const sanc = s.blindingSanctums[0];
      if (sanc) {
        window.__CHOIR_APP__.tryBuild("foundry", sanc.x, sanc.z, sanc.terrace);
      }
    });
    await page.waitForTimeout(4500);

    // 38-45s: Open Book of Names & Breaches showing permanent mythic record + SVG sigils
    await page.evaluate(() => window.__CHOIR_APP__.openBook(true));
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(ARTIFACTS, "03-book-of-names.png") });
    await page.waitForTimeout(2500);
    await page.evaluate(() => {
      window.__CHOIR_APP__.openBook(false);
      window.__CHOIR_APP__.setCameraPose([0, 26, 34], [0, 2.5, 0]);
    });
    await page.waitForTimeout(2000);

    cues = await page.evaluate(() => window.__CHOIR_APP__.getAudioLog());
    const video = page.video();
    await context.close();
    rawVideoPath = await video.path();
  } finally {
    await browser.close();
    server.kill("SIGKILL");
  }

  const cuesPath = path.join(ARTIFACTS, "audio-cues.json");
  writeFileSync(cuesPath, JSON.stringify(cues, null, 2), "utf8");

  // Probe raw webm duration
  const probeOut = execFileSync("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1",
    rawVideoPath,
  ]).toString().trim();
  const duration = Math.max(40, Math.min(50, parseFloat(probeOut) || 45.0));

  const wavPath = path.join(ARTIFACTS, "soundtrack.wav");
  execFileSync("python3", [path.join(ROOT, "scripts/synth-audio.py"), cuesPath, wavPath, String(duration)], {
    stdio: "inherit",
  });

  const outMp4 = path.join(ARTIFACTS, "choir-and-furnace-breach.mp4");
  execFileSync("ffmpeg", [
    "-y",
    "-i", rawVideoPath,
    "-i", wavPath,
    "-c:v", "libx264",
    "-preset", "medium",
    "-crf", "21",
    "-pix_fmt", "yuv420p",
    "-c:a", "aac",
    "-b:a", "192k",
    "-shortest",
    "-movflags", "+faststart",
    outMp4,
  ], { stdio: "inherit" });

  // Clean up temporary raw video & wav
  rmSync(videoTempDir, { recursive: true, force: true });
  if (existsSync(wavPath)) rmSync(wavPath, { force: true });

  const finalProbe = execFileSync("ffprobe", [
    "-v", "error",
    "-show_entries", "stream=codec_type,codec_name,width,height,sample_rate,channels:format=duration,size",
    "-of", "json",
    outMp4,
  ]).toString();
  console.log("FINAL_MP4:", outMp4);
  console.log("FFPROBE:", finalProbe);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
