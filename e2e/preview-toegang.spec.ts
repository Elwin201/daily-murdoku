import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "./fixtures.js";

/*
 * De toegang tot de preview-deploy (spec §7, rij "E2E"; UI-BUILD; besluit V69): wat een
 * echte browser aan headers verstuurt, en wat er van het geheim voor de Vercel-login
 * nergens mag komen.
 *
 * Elke test start Playwright als kindproces, tegen een nepversie van een preview-deploy:
 * een server die zoals Vercel een loginpagina (401) geeft zonder de juiste bypass-header,
 * en twee andere herkomsten (een andere host, en dezelfde host met een andere poort) die
 * alles loggen wat ze binnenkrijgen. Het kind draait de rooktests (startpagina en
 * paginafouten) in één project. Het geheim is verzonnen.
 */
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PLAYWRIGHT = join(ROOT, "node_modules/@playwright/test/cli.js");
const SECRET = "verzonnen-bypass-geheim-0123456789";
const OTHER_SECRET = "ander-verzonnen-geheim-9876543210";
/** Staat in de omgeving van het kind: laadt het kind dit bestand toch, dan stopt het hier. */
const NESTED = "DAILY_MURDOKU_PREVIEW_TOEGANG";

interface Seen {
  url: string;
  headers: IncomingHttpHeaders;
}

interface Origin {
  server: Server;
  origin: string;
  seen: Seen[];
}

/** Een server die elk verzoek logt. `127.0.0.2` is een andere host dan `127.0.0.1`. */
async function listen(
  host: string,
  handler: (request: IncomingMessage, response: ServerResponse, origin: () => Origin) => void,
): Promise<Origin> {
  const seen: Seen[] = [];
  const server = createServer((request, response) => {
    seen.push({ url: request.url ?? "", headers: request.headers });
    handler(request, response, () => result);
  });
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  const result: Origin = { server, origin: `http://${host}:${(server.address() as AddressInfo).port}`, seen };
  return result;
}

const close = (origin: Origin): Promise<void> =>
  new Promise((resolve) => {
    origin.server.closeAllConnections();
    origin.server.close(() => resolve());
  });

const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

function other(response: ServerResponse, path: string): void {
  if (path.endsWith(".js")) {
    response.writeHead(200, { "content-type": "application/javascript" }).end("");
  } else {
    response.writeHead(200, { "content-type": "image/gif" }).end(PIXEL);
  }
}

interface Fake {
  preview: Origin;
  elsewhere: Origin;
  samehost: Origin;
}

/** De nep-preview verwacht `expected` als bypass-header en geeft zonder die een loginpagina. */
async function startFake(expected: string, broken: boolean): Promise<Fake> {
  const elsewhere = await listen("127.0.0.2", (request, response) => other(response, request.url ?? ""));
  const samehost = await listen("127.0.0.1", (request, response) => other(response, request.url ?? ""));
  const preview = await listen("127.0.0.1", (request, response) => {
    if (request.headers["x-vercel-protection-bypass"] !== expected) {
      response.writeHead(401, { "content-type": "text/html" }).end("<title>Vercel login</title>");
      return;
    }
    const path = request.url ?? "";
    if (path === "/") {
      response
        .writeHead(200, { "content-type": "text/html" })
        .end(
          // De documenttitel van de startpagina met de puzzel van vandaag (UI-DAILY), voor de rooktest.
          `<!doctype html><html lang="nl"><head><meta charset="utf-8"><title>Puzzel van 21 december 2026 · Makkelijk · Daily Murdoku</title></head><body>` +
            `<h1>Daily Murdoku</h1>` +
            `<img alt="" src="${elsewhere.origin}/een.gif">` +
            `<img alt="" src="${samehost.origin}/twee.gif">` +
            `<img alt="" src="/uit">` + // een redirect naar een andere herkomst
            `<script src="${elsewhere.origin}/drie.js"></script>` +
            (broken ? `<img alt="" src="/stuk">` : "") + // de verbinding wordt verbroken
            `</body></html>`,
        );
    } else if (path === "/uit") {
      response.writeHead(302, { location: `${elsewhere.origin}/vier.gif` }).end();
    } else if (path === "/stuk") {
      request.socket.destroy();
    } else if (path === "/favicon.ico") {
      response.writeHead(204).end();
    } else {
      response.writeHead(404, { "content-type": "text/plain" }).end("niet gevonden");
    }
  });
  return { preview, elsewhere, samehost };
}

const stop = async (fake: Fake): Promise<void> => {
  await Promise.all([close(fake.preview), close(fake.elsewhere), close(fake.samehost)]);
};

interface ChildResult {
  code: number | null;
  output: string;
  outputDir: string;
}

const PASS_THROUGH = [
  "PATH",
  "HOME",
  "TMPDIR",
  "LD_LIBRARY_PATH",
  "FONTCONFIG_FILE",
  "PLAYWRIGHT_BROWSERS_PATH",
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
];

/*
 * De configuratie van het kind is de echte playwright.config.ts, met één verschil: Chromium
 * laat de pagina de andere herkomsten van de nepserver ophalen. Een pagina die Playwright zelf
 * aanlevert (route.fulfill) telt voor Chromium als niet-lokaal, en dan blokkeert Chromium elk
 * verzoek naar een lokaal adres voordat het de server bereikt. Zonder deze vlag is niet te zien
 * wat de browser naar een andere herkomst stuurt.
 */
/** Schrijft de configuratie in een eigen map: de twee projecten draaien dit bestand mogelijk tegelijk. */
function childConfig(): string {
  mkdirSync(join(ROOT, "test-results"), { recursive: true });
  const dir = mkdtempSync(join(ROOT, "test-results", "preview-toegang-config-"));
  const path = join(dir, "playwright.config.ts");
  writeFileSync(
    path,
    [
      `import base from ${JSON.stringify(join(ROOT, "playwright.config.ts"))};`,
      `export default {`,
      `  ...base,`,
      `  testDir: ${JSON.stringify(join(ROOT, "e2e"))},`,
      `  use: { ...base.use, launchOptions: { args: ["--disable-web-security"] } },`,
      `};`,
      ``,
    ].join("\n"),
  );
  return path;
}

/** Draait de rooktests als kindproces tegen `baseUrl`, in één project en met één worker. */
async function runChild(baseUrl: string, secret: string, outputDir: string): Promise<ChildResult> {
  const config = childConfig();
  try {
    return await spawnChild(baseUrl, secret, outputDir, config);
  } finally {
    rmSync(dirname(config), { recursive: true, force: true });
  }
}

function spawnChild(baseUrl: string, secret: string, outputDir: string, config: string): Promise<ChildResult> {
  const env: Record<string, string> = { [NESTED]: "1", E2E_BASE_URL: baseUrl, VERCEL_AUTOMATION_BYPASS_SECRET: secret };
  for (const name of PASS_THROUGH) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        PLAYWRIGHT,
        "test",
        `--config=${config}`,
        "--workers=1",
        "--project=chromium-1280x800",
        `--output=${outputDir}`,
        "e2e/startpagina",
        "e2e/paginafouten",
      ],
      { cwd: ROOT, env },
    );
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 90_000);
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, output, outputDir });
    });
  });
}

/** Alle bestanden onder `dir`, met pad relatief aan `dir`. */
function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((entry) => statSync(join(dir, entry)).isFile());
}

/** Er staat niets van het geheim in de uitvoer en in wat Playwright naar schijf schrijft. */
function assertNoLeak(result: ChildResult, secrets: string[], startedAt: number): void {
  for (const secret of secrets) expect(result.output, "stdout en stderr van Playwright").not.toContain(secret);
  const written = files(result.outputDir);
  for (const file of written) {
    expect(file, "een trace, rapport of archief dat het geheim kan bevatten").not.toMatch(/trace|\.zip$|\.network$|report/i);
    const content = readFileSync(join(result.outputDir, file), "latin1");
    for (const secret of secrets) expect(content, file).not.toContain(secret);
  }
  const report = join(ROOT, "playwright-report");
  if (existsSync(report)) expect(statSync(report).mtimeMs, "een HTML-rapport van deze run").toBeLessThan(startedAt);
}

async function withFake<T>(
  expected: string,
  broken: boolean,
  use: (fake: Fake, outputDir: string) => Promise<T>,
): Promise<T> {
  const fake = await startFake(expected, broken);
  const outputDir = mkdtempSync(join(tmpdir(), "daily-murdoku-preview-toegang-"));
  try {
    return await use(fake, outputDir);
  } finally {
    await stop(fake);
    rmSync(outputDir, { recursive: true, force: true });
  }
}

test.describe("de toegang tot de preview", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(150_000);

  test("ALG: dit bestand draait nooit binnen de run die het zelf start", () => {
    expect(process.env[NESTED]).toBeUndefined();
  });

  test("UI-BUILD: elk verzoek naar de preview krijgt de bypass-header en x-vercel-skip-toolbar: 1 mee, en alleen naar de preview (V69)", async () => {
    const startedAt = Date.now();
    await withFake(SECRET, false, async (fake, outputDir) => {
      const result = await runChild(fake.preview.origin, SECRET, outputDir);
      expect(result.code, result.output).toBe(0);

      // De pagina, de rooktests en de redirect zijn echt bij de preview aangekomen.
      expect(fake.preview.seen.map((seen) => seen.url)).toEqual(expect.arrayContaining(["/", "/uit", "/bestaat-niet/"]));
      for (const seen of fake.preview.seen) {
        expect(seen.headers["x-vercel-protection-bypass"], seen.url).toBe(SECRET);
        expect(seen.headers["x-vercel-skip-toolbar"], seen.url).toBe("1");
      }

      // Een andere host, dezelfde host met een andere poort en het doel van een redirect van
      // de preview: wat de browser daar heeft opgehaald, kwam zonder een van beide headers.
      for (const [name, origin] of [["andere host", fake.elsewhere], ["andere poort", fake.samehost]] as const) {
        expect(origin.seen.length, `${name}: er kwam niets aan`).toBeGreaterThanOrEqual(name === "andere host" ? 3 : 1);
        for (const seen of origin.seen) {
          expect(seen.headers["x-vercel-protection-bypass"], `${name} ${seen.url}`).toBeUndefined();
          expect(seen.headers["x-vercel-skip-toolbar"], `${name} ${seen.url}`).toBeUndefined();
        }
      }
      expect(fake.elsewhere.seen.map((seen) => seen.url)).toEqual(expect.arrayContaining(["/een.gif", "/drie.js", "/vier.gif"]));

      assertNoLeak(result, [SECRET], startedAt);
    });
  });

  test("UI-BUILD: het geheim staat nergens in een URL of in een andere header dan de bypass-header (V69)", async () => {
    await withFake(SECRET, false, async (fake, outputDir) => {
      const result = await runChild(fake.preview.origin, SECRET, outputDir);
      expect(result.code, result.output).toBe(0);
      for (const origin of [fake.preview, fake.elsewhere, fake.samehost]) {
        for (const seen of origin.seen) {
          expect(seen.url, "het geheim in een URL").not.toContain(SECRET);
          for (const [name, value] of Object.entries(seen.headers)) {
            if (name === "x-vercel-protection-bypass") continue;
            expect(String(value), `${origin.origin}${seen.url}: ${name}`).not.toContain(SECRET);
          }
        }
      }
    });
  });

  test("UI-BUILD: met een verkeerd geheim falen de tests, en het geheim komt nergens terecht (V69)", async () => {
    const startedAt = Date.now();
    await withFake(OTHER_SECRET, false, async (fake, outputDir) => {
      const result = await runChild(fake.preview.origin, SECRET, outputDir);
      // De nepserver geeft de loginpagina: de tests mogen die niet voor de site aanzien.
      expect(result.code, result.output).not.toBe(0);
      assertNoLeak(result, [SECRET, OTHER_SECRET], startedAt);
    });
  });

  test("UI-BUILD: een verzoek naar de preview dat mislukt laat de test falen zonder de headers in de melding (V69)", async () => {
    const startedAt = Date.now();
    await withFake(SECRET, true, async (fake, outputDir) => {
      const result = await runChild(fake.preview.origin, SECRET, outputDir);
      expect(fake.preview.seen.map((seen) => seen.url)).toContain("/stuk");
      expect(result.code, result.output).not.toBe(0);
      // De melding van Playwright bij een mislukt route.fetch somt de headers van het
      // verzoek op; die mag niet in de uitvoer komen.
      assertNoLeak(result, [SECRET], startedAt);
    });
  });
});
