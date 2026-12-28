import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { OUT_DIR_VARIABLE, SCREENSHOTS, SCREENSHOT_WIDTHS, SITE_DIR_VARIABLE, screenshotFile } from "../src/screenshots.js";
import { expect, test } from "./fixtures.js";

/*
 * `npm run screenshots` maakt de vaste reeks echt (story #167; UI-MOBILE, UI-PREVIEW). De test draait
 * het commando als kindproces tegen de preview-build in public/, met een eigen uitvoermap die daarna
 * weg is: de beelden zelf worden nergens mee vergeleken en nergens bewaard. De lijst van beelden en
 * de weigering zonder preview-build staan in src/screenshots.test.ts. De breedtes kiest het commando
 * zelf, dus draait dit bestand alleen in chromium-1280x800 (playwright.config.ts).
 */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** De omgeving voor het kind, zonder wat Playwright er zelf voor zijn workers in zet. */
function childEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(PLAYWRIGHT_|PW_|TEST_|FORCE_COLOR)/.test(name) || name === "PLAYWRIGHT_BROWSERS_PATH"));
}

interface Run {
  code: number | null;
  output: string;
  /** Is de browser van het commando tijdens de run gezien? Zo niet, dan bewijst "er blijft geen browser achter" niets. */
  browserSeen: boolean;
}

/**
 * Draait het commando met alle bestanden onder `temp`: de beelden in `temp/beelden`, en ook de
 * tijdelijke map (`TMPDIR`), waarin Playwright het profiel van de browser zet. Aan dat pad herkent
 * `processesOf` elk proces van deze run.
 */
function runScreenshots(temp: string, extraEnv: NodeJS.ProcessEnv = {}, extraArgs: string[] = []): Promise<Run> {
  return new Promise((done, fail) => {
    const child = spawn("npm", ["run", "screenshots", "--", "--workers=1", `--output=${join(temp, "resultaten")}`, ...extraArgs], {
      cwd: ROOT,
      env: { ...childEnv(), TMPDIR: temp, [OUT_DIR_VARIABLE]: join(temp, "beelden"), ...extraEnv },
    });
    let output = "";
    let browserSeen = false;
    let previous: string[] = [];
    // Pas bij twee keer achter elkaar telt het: direct na het starten staat de omgeving van de browser nog in /proc.
    const watch = setInterval(() => {
      const browsers = processesOf(temp).filter((process) => process.includes("--user-data-dir="));
      browserSeen ||= browsers.some((browser) => previous.includes(browser));
      previous = browsers;
    }, 500);
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", (error) => {
      clearInterval(watch);
      fail(error);
    });
    child.on("close", (code) => {
      clearInterval(watch);
      done({ code, output, browserSeen });
    });
  });
}

/**
 * De processen (runner met server, workers, browser) met het pad `temp` in hun omgeving of op hun
 * opdrachtregel, als "pid opdrachtregel"; alleen op Linux te lezen. De opdrachtregel is nodig voor
 * de browser: Chromium overschrijft zijn eigen omgeving in /proc.
 */
function processesOf(temp: string): string[] {
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .flatMap((pid) => {
      try {
        const command = readFileSync(`/proc/${pid}/cmdline`, "utf8").replaceAll("\0", " ");
        const found = command.includes(temp) || readFileSync(`/proc/${pid}/environ`, "utf8").includes(temp);
        return found ? [`${pid} ${command}`] : [];
      } catch {
        return []; // het proces is al weg, of niet van ons
      }
    });
}

async function expectNoProcessesLeft(temp: string, { browserSeen, output }: Run): Promise<void> {
  expect(browserSeen, `de browser is tijdens de run niet gezien, dus de controle bewijst niets\n${output}`).toBe(true);
  // De browser en de server hebben even nodig om te stoppen; binnen tien seconden moet alles weg zijn.
  await expect.poll(() => processesOf(temp), { timeout: 10_000, message: "er blijft een proces van het commando achter" }).toEqual([]);
}

test("UI-MOBILE: npm run screenshots maakt van elke pagina en toestand een ander PNG-beeld van precies 390, 900 en 1280 breed, en ruimt beelden van een vorige keer op (UI-PREVIEW)", async () => {
  test.setTimeout(180_000);
  const temp = mkdtempSync(join(tmpdir(), "daily-murdoku-schermafbeeldingen-"));
  const outDir = join(temp, "beelden");
  try {
    mkdirSync(outDir);
    writeFileSync(join(outDir, "oud_leeg_390.png"), "van een vorige keer");
    const run = await runScreenshots(temp);
    expect(run.code, run.output).toBe(0);
    await expectNoProcessesLeft(temp, run);

    const expected = SCREENSHOTS.flatMap((shot) => SCREENSHOT_WIDTHS.map((width) => ({ file: screenshotFile(shot, width), width })));
    expect(readdirSync(outDir).sort()).toEqual(expected.map(({ file }) => file).sort());
    const contents = new Set<string>();
    for (const { file, width } of expected) {
      const png = readFileSync(join(outDir, file));
      expect(png.subarray(1, 4).toString("latin1"), file).toBe("PNG");
      // De breedte staat in de IHDR van een PNG op byte 16. Een pagina die horizontaal scrolt, geeft een breder beeld.
      expect(png.readUInt32BE(16), file).toBe(width);
      contents.add(png.toString("base64"));
    }
    expect(contents.size, "twee beelden zijn gelijk: een toestand is niet bereikt").toBe(expected.length);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("ALG: npm run screenshots laat na een fout midden in de reeks geen server of browser achter, stopt met een foutcode en maakt het beeld van de pagina die niet klopt niet", async () => {
  test.skip(process.platform !== "linux", "de controle leest /proc");
  test.setTimeout(120_000);
  const publicDir = join(ROOT, "public");
  test.skip(!existsSync(join(publicDir, "testpuzzels")), "zonder preview-build in public/ valt hier niets te bewijzen");
  const temp = mkdtempSync(join(tmpdir(), "daily-murdoku-schermafbeeldingen-fout-"));
  try {
    // Een complete preview-build waarin de pagina van villa-6x6 geen puzzel meer toont. Met één worker
    // zijn de beelden van feest-6x6 dan al gemaakt; bij de eerste fout stopt het commando.
    const site = join(temp, "site");
    cpSync(publicDir, site, { recursive: true });
    writeFileSync(join(site, "testpuzzels", "villa-6x6.html"), "<!doctype html><title>kapot</title><h1>kapot</h1>");
    const run = await runScreenshots(temp, { [SITE_DIR_VARIABLE]: site }, ["--max-failures=1"]);
    expect(run.code, run.output).not.toBe(0);
    expect(run.output).toMatch(/villa-6x6/);
    const files = readdirSync(join(temp, "beelden"));
    expect(files, "de fout komt niet midden in de reeks").toContain("feest-6x6_leeg_390.png");
    expect(files.filter((file) => file.startsWith("villa-6x6_"))).toEqual([]);
    await expectNoProcessesLeft(temp, run);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
