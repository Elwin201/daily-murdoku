import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "./fixtures.js";
import { testPuzzleUrl } from "./testpuzzels.js";

/*
 * De rooktest valt om bij een fout op de deploy (spec §7, rij "E2E"; besluit V82; UI-FONTS,
 * UI-CHECK). e2e/paginabewaking.spec.ts bewijst dat de bewaking fouten ziet; deze tests bewijzen
 * dat de rooktest zelf (e2e/rooktest.spec.ts) ze ook echt meldt: hij gebruikt de bewaking, en
 * zijn eigen controles op status, pagina en "Opgelost." staan er nog. Een rooktest die altijd
 * slaagt zou productie niets besparen en niets beschermen.
 *
 * Elke test start de rooktest als kindproces, met precies de selectie van `npm run
 * test:e2e:rooktest` (package.json), tegen een nepversie van een preview-deploy: de preview-build
 * uit public/, met één afwijking. Zonder afwijking slaagt de rooktest (de eerste test), zodat de
 * andere falen door de afwijking en niet door de opzet. Het geheim is verzonnen; er is geen
 * netwerk buiten deze machine. Deze tests horen bij de volledige suite, niet bij de rooktest.
 */
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PUBLIC = resolve(ROOT, "public");
const PLAYWRIGHT = join(ROOT, "node_modules/@playwright/test/cli.js");
const SECRET = "verzonnen-geheim-voor-de-rooktest-0123456789";
/** Staat in de omgeving van het kind: laadt het kind dit bestand toch, dan stopt het hier. */
const NESTED = "DAILY_MURDOKU_ROOKTEST_VALT_OM";

const PUZZLE_PAGE = testPuzzleUrl("tuinhuis-4x4");
const MODULE = "/js/ui/play.js";
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
};

const TITLE_START = "de startpagina";
const TITLE_PUZZLE = "de pagina van de testpuzzel tuinhuis-4x4";
const TITLE_RULES = "de pagina met de spelregels";
const TITLE_SOLVE = "met de hand op te lossen";

/** De selectie van de rooktest uit package.json: wat `npm run test:e2e:rooktest` aan `playwright test` meegeeft. */
function rooktestSelection(): string[] {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
  const script = pkg.scripts["test:e2e:rooktest"] ?? "";
  const match = /^playwright test((?: [^\s|&;<>$`"']+)+)$/.exec(script);
  if (match === null) throw new Error(`test:e2e:rooktest is geen kale selectie voor playwright test: ${script}`);
  return (match[1] ?? "").trim().split(" ");
}

/** Wat de nep-preview aan een verzoek verandert: een eigen antwoord, of `undefined` voor het echte bestand. */
type Override = (path: string, other: string) => { status: number; type?: string; body: string; location?: string } | undefined;
/** Verandert het echte bestand: `body` is de tekst van de preview-build. */
type Rewrite = (path: string, body: string, other: string) => string;

interface Fake {
  origin: string;
  close(): Promise<void>;
}

function listen(handler: (request: IncomingMessage, response: ServerResponse) => void): Promise<Server> {
  const server = createServer(handler);
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done(server)));
}

const originOf = (server: Server): string => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

/** De preview-build uit public/, geserveerd als nep-preview met hooguit één afwijking. */
async function startFake(override: Override | undefined, rewrite: Rewrite | undefined): Promise<Fake> {
  const elsewhere = await listen((_request, response) => {
    response.writeHead(200, { "content-type": "image/gif" }).end(PIXEL);
  });
  const other = originOf(elsewhere);
  const preview = await listen((request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    const own = override?.(path, other);
    if (own !== undefined) {
      response
        .writeHead(own.status, { "content-type": own.type ?? "text/html; charset=utf-8", ...(own.location ? { location: own.location } : {}) })
        .end(own.body);
      return;
    }
    const file = resolve(PUBLIC, `.${decodeURIComponent(path)}${path.endsWith("/") ? "index.html" : ""}`);
    let body: Buffer;
    try {
      if (!file.startsWith(PUBLIC + sep)) throw new Error("buiten public/");
      body = readFileSync(file);
    } catch {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Niet gevonden");
      return;
    }
    const type = TYPES[extname(file)] ?? "application/octet-stream";
    response.writeHead(200, { "content-type": type }).end(rewrite ? rewrite(path, body.toString("utf8"), other) : body);
  });
  const stopAll = (server: Server): Promise<void> =>
    new Promise((done) => {
      server.closeAllConnections();
      server.close(() => done());
    });
  return { origin: originOf(preview), close: async () => void (await Promise.all([stopAll(preview), stopAll(elsewhere)])) };
}

/*
 * De configuratie van het kind is de echte playwright.config.ts, met één verschil: Chromium
 * laat een pagina die Playwright zelf aanlevert (route.fulfill) ook verzoeken naar een andere
 * lokale herkomst doen. Zonder deze vlag blokkeert Chromium die voordat de server ze ziet
 * (zoals in e2e/preview-toegang.spec.ts).
 */
function childConfig(): string {
  mkdirSync(join(ROOT, "test-results"), { recursive: true });
  const dir = mkdtempSync(join(ROOT, "test-results", "rooktest-valt-om-config-"));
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

interface Result {
  code: number | null;
  output: string;
}

/** Draait de rooktest tegen `baseUrl`, in één worker; `only` beperkt hem tot de tests met die tekst in hun titel. */
async function runRooktest(baseUrl: string, only?: string): Promise<Result> {
  const config = childConfig();
  const outputDir = mkdtempSync(join(tmpdir(), "daily-murdoku-rooktest-valt-om-"));
  const env: Record<string, string> = { [NESTED]: "1", E2E_BASE_URL: baseUrl, VERCEL_AUTOMATION_BYPASS_SECRET: SECRET };
  for (const name of PASS_THROUGH) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  const args = [PLAYWRIGHT, "test", `--config=${config}`, "--workers=1", `--output=${outputDir}`, ...rooktestSelection()];
  if (only !== undefined) args.push("--grep", only.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  try {
    return await new Promise<Result>((done, fail) => {
      const child = spawn(process.execPath, args, { cwd: ROOT, env });
      let output = "";
      child.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      child.stderr.on("data", (chunk: Buffer) => {
        output += chunk.toString();
      });
      const timer = setTimeout(() => child.kill("SIGKILL"), 90_000);
      child.on("error", fail);
      child.on("close", (code) => {
        clearTimeout(timer);
        done({ code, output });
      });
    });
  } finally {
    rmSync(dirname(config), { recursive: true, force: true });
    rmSync(outputDir, { recursive: true, force: true });
  }
}

/** Draait de rooktest (of één test ervan) tegen een nep-preview met deze afwijking. */
async function against(only: string | undefined, override?: Override, rewrite?: Rewrite): Promise<Result> {
  const fake = await startFake(override, rewrite);
  try {
    return await runRooktest(fake.origin, only);
  } finally {
    await fake.close();
  }
}

/** Zet `html` voor `</body>` van een pagina. */
const inject = (html: string, extra: string): string => html.replace("</body>", `${extra}</body>`);

/** De regel van de uitvoer die een falende test noemt: precies één test faalde, en dat is de gevraagde. */
function expectOnlyFailure(result: Result, title: string): void {
  expect(result.code, result.output).not.toBe(0);
  expect(result.output, "precies één test gedraaid en gefaald").toMatch(/\b1 failed\b/);
  expect(result.output).not.toMatch(/\b\d+ passed\b/);
  expect(result.output).toContain(title);
}

test.describe("de rooktest valt om bij een fout op de deploy", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(120_000);

  test("ALG: dit bestand draait nooit binnen de run die het zelf start", () => {
    expect(process.env[NESTED]).toBeUndefined();
  });

  test("UI-FONTS: de rooktest slaagt tegen een ongewijzigde preview-build, met al zijn vier tests, zodat de fouten hieronder door de afwijking komen (V82)", async () => {
    const result = await against(undefined);
    expect(result.output).toMatch(/\b4 passed\b/);
    expect(result.output).not.toMatch(/\bfailed\b|\bskipped\b|did not run/);
    expect(result.code, result.output).toBe(0);
  });

  test("UI-FONTS: de rooktest faalt als de startpagina naar een andere pagina van dezelfde herkomst doorstuurt, ook als die pagina status 200 geeft (V82)", async () => {
    const login = (path: string) =>
      path === "/"
        ? { status: 302, body: "", location: "/inloggen" }
        : path === "/inloggen"
          ? { status: 200, body: `<!doctype html><title>Vercel login</title><h1>Log in</h1>` }
          : undefined;
    expectOnlyFailure(await against(TITLE_START, login), TITLE_START);
  });

  test("UI-FONTS: de rooktest faalt als een module van de testpuzzel 404 geeft, en noemt dat bestand (V82)", async () => {
    const result = await against(TITLE_PUZZLE, (path) => (path === MODULE ? { status: 404, type: "text/plain", body: "niet gevonden" } : undefined));
    expectOnlyFailure(result, TITLE_PUZZLE);
    expect(result.output).toContain(`status 404: `);
    expect(result.output).toContain(MODULE);
  });

  test("UI-FONTS: de rooktest faalt als de pagina van de testpuzzel een fout in de pagina geeft (pageerror) (V82)", async () => {
    const result = await against(TITLE_PUZZLE, (path) =>
      path === MODULE ? { status: 200, type: "text/javascript", body: 'throw new Error("kapot op de deploy");' } : undefined,
    );
    expectOnlyFailure(result, TITLE_PUZZLE);
    expect(result.output).toContain("pageerror: kapot op de deploy");
  });

  test("UI-FONTS: de rooktest faalt als de pagina van de testpuzzel een verzoek doet naar een andere herkomst (V82)", async () => {
    const result = await against(undefined, undefined, (path, body, other) =>
      path === PUZZLE_PAGE ? inject(body, `<img alt="" src="${other}/extern.gif">`) : body,
    );
    expect(result.code, result.output).not.toBe(0);
    expect(result.output).toContain("andere herkomst: ");
    expect(result.output).toContain("/extern.gif");
    // Alleen de tests van de pagina van de testpuzzel falen, de andere pagina's blijven goed.
    expect(result.output).toMatch(/\b1 failed\b/);
    expect(result.output).toContain(TITLE_PUZZLE);
  });

  test("UI-FONTS: de rooktest faalt als een font van de spelregels geen antwoord van 200 geeft (V82)", async () => {
    const result = await against(TITLE_RULES, (path) => (path.endsWith(".woff2") ? { status: 404, type: "text/plain", body: "weg" } : undefined));
    expectOnlyFailure(result, TITLE_RULES);
    expect(result.output).toMatch(/status 404: .*\.woff2/);
  });

  test("UI-FONTS: de rooktest faalt als de pagina van de spelregels een verzoek doet naar een andere herkomst (V82)", async () => {
    const result = await against(TITLE_RULES, undefined, (path, body, other) =>
      path === "/spelregels/index.html" || path === "/spelregels/" ? inject(body, `<script src="${other}/extern.js"></script>`) : body,
    );
    expectOnlyFailure(result, TITLE_RULES);
    expect(result.output).toContain("andere herkomst: ");
  });

  test("UI-CHECK: de rooktest faalt als de controle van de testpuzzel nooit \"Opgelost.\" meldt, ook als alle pagina's goed laden (V82)", async () => {
    // Het bord laadt en is bespeelbaar, maar de melding van een goede oplossing is een andere.
    const result = await against(TITLE_SOLVE, undefined, (path, body) => (path.endsWith(".js") ? body.replaceAll("Opgelost.", "Bijna.") : body));
    expectOnlyFailure(result, TITLE_SOLVE);
    expect(result.output).toContain("Opgelost");
  });
});
