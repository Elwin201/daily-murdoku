import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { OUT_DIR_VARIABLE, SCREENSHOTS, SCREENSHOT_WIDTHS, screenshotFile } from "../src/screenshots.js";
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

function runScreenshots(outDir: string, resultsDir: string): Promise<{ code: number | null; output: string }> {
  return new Promise((done, fail) => {
    const child = spawn("npm", ["run", "screenshots", "--", "--workers=1", `--output=${resultsDir}`], { cwd: ROOT, env: { ...childEnv(), [OUT_DIR_VARIABLE]: outDir } });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", fail);
    child.on("close", (code) => done({ code, output }));
  });
}

test("UI-MOBILE: npm run screenshots maakt van elke pagina en toestand een ander PNG-beeld van precies 390, 900 en 1280 breed, en ruimt beelden van een vorige keer op (UI-PREVIEW)", async () => {
  test.setTimeout(180_000);
  const temp = mkdtempSync(join(tmpdir(), "daily-murdoku-schermafbeeldingen-"));
  const outDir = join(temp, "beelden");
  try {
    mkdirSync(outDir);
    writeFileSync(join(outDir, "oud_leeg_390.png"), "van een vorige keer");
    const { code, output } = await runScreenshots(outDir, join(temp, "resultaten"));
    expect(code, output).toBe(0);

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
