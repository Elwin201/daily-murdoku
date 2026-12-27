import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "./fixtures.js";

/*
 * De productiecontrole valt om bij een fout op productie (spec §7, rij "Productiecontrole";
 * besluit V83; UI-FONTS, UI-RULES, UI-DAILY, UI-PREVIEW, UI-CHECK). e2e-productie/ bevat de
 * controle zelf; deze tests bewijzen dat ze ook echt faalt als productie niet werkt: een
 * controle die altijd slaagt, beschermt productie niet.
 *
 * Elke test start de productiecontrole als kindproces, met de configuratie van `npm run
 * test:e2e:productie` (playwright.productie.config.ts) en alleen een ander adres, tegen een
 * nepversie van GitHub Pages: een echte productiebuild, geserveerd onder /daily-murdoku/, met
 * precies één afwijking. Zonder afwijking slaagt de controle (de eerste test), zodat de andere
 * falen door de afwijking en niet door de opzet. Het geheim in de omgeving is verzonnen: de
 * controle gebruikt het niet. Er is geen netwerk buiten deze machine. Deze tests horen bij de
 * volledige suite, niet bij de productiecontrole.
 *
 * De productiebuild en de preview-build worden met een vervangende generator gebouwd (elke
 * dagseed van een graad geeft dezelfde fixture): het gaat hier om de pagina's en de verwijzingen, niet om
 * de puzzels, en het kost geen tijd.
 */
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PLAYWRIGHT = join(ROOT, "node_modules/@playwright/test/cli.js");
const SECRET = "verzonnen-geheim-voor-de-productiecontrole-0123456789";
/** Staat in de omgeving van het kind: laadt het kind dit bestand toch, dan stopt het hier. */
const NESTED = "DAILY_MURDOKU_PRODUCTIECONTROLE_VALT_OM";
const PREFIX = "/daily-murdoku/";
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
};
const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

const TITLE_START = "de startpagina laadt";
const TITLE_MEDIUM_PAGE = "de pagina van de gemiddelde puzzel laadt";
const TITLE_RULES_PAGE = "de pagina met de spelregels laadt";
const TITLE_LINK = "de link naar de spelregels";
const TITLE_LEVEL = 'de link "Gemiddeld" van de graadkiezer';
const TITLE_DAILY = "de startpagina toont de makkelijke puzzel van de dag";
const TITLE_MEDIUM_DAILY = "gemiddeld/ toont de gemiddelde puzzel van de dag";
const TITLE_NO_TESTPUZZLE = "een testpuzzel bestaat niet op productie";
const TITLE_CHECK = "de controle van de makkelijke puzzel van de dag werkt";
const TITLE_MEDIUM_CHECK = "de controle van de gemiddelde puzzel van de dag werkt";

/** Bouwt een site met de gebouwde modules uit dist/ (dat bestaat: de volledige suite bouwt eerst met `npm run build:preview`). */
const BUILD_SCRIPT = `
import { buildSite } from ${JSON.stringify(join(ROOT, "dist/site-builder.js"))};
import { loadTestPuzzles } from ${JSON.stringify(join(ROOT, "dist/test-puzzles.js"))};
const [outDir, vercelEnv] = process.argv.slice(1);
const fixtureDir = ${JSON.stringify(join(ROOT, "src/fixtures/golden/"))};
const goldens = await loadTestPuzzles(fixtureDir);
const generate = (_seed, difficulty) => {
  const { puzzle, solution } = goldens.find(({ title }) => title === (difficulty === "gemiddeld" ? "villa-6x6" : "landhuis-6x6"));
  return { puzzle, solution, attempt: 1, rejected: [] };
};
await buildSite({ vercelEnv: vercelEnv === "" ? undefined : vercelEnv, outDir, fixtureDir, testSeeds: [], generate, now: new Date() });
`;

function buildSiteIn(outDir: string, vercelEnv: string): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", BUILD_SCRIPT, outDir, vercelEnv], { cwd: ROOT });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", fail);
    child.on("close", (code) => (code === 0 ? done() : fail(new Error(`de build van de nepsite faalde (code ${code}): ${output}`))));
  });
}

/** Wat de nep-Pages aan een verzoek verandert: een eigen antwoord, of `undefined` voor het echte bestand. */
type Override = (path: string, other: string) => { status: number; type?: string; body: string; location?: string } | undefined;
/** Verandert het echte bestand: `body` is de tekst van de productiebuild. */
type Rewrite = (path: string, body: string, other: string) => string;

interface Fake {
  origin: string;
  /** Elk verzoek dat de nep-Pages kreeg: pad en alle headernamen en -waarden. */
  requests: Array<{ path: string; headers: Record<string, string | string[] | undefined> }>;
  close(): Promise<void>;
}

function listen(handler: (request: IncomingMessage, response: ServerResponse) => void): Promise<Server> {
  const server = createServer(handler);
  return new Promise((done) => server.listen(0, "127.0.0.1", () => done(server)));
}

const originOf = (server: Server): string => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const stop = (server: Server): Promise<void> =>
  new Promise((done) => {
    server.closeAllConnections();
    server.close(() => done());
  });

/** De site in `siteDir`, geserveerd onder `PREFIX` zoals GitHub Pages, met hooguit één afwijking. */
async function startFake(siteDir: string, override: Override | undefined, rewrite: Rewrite | undefined): Promise<Fake> {
  const root = resolve(siteDir);
  const requests: Fake["requests"] = [];
  const elsewhere = await listen((_request, response) => {
    response.writeHead(200, { "content-type": "image/gif" }).end(PIXEL);
  });
  const other = originOf(elsewhere);
  const pages = await listen((request, response) => {
    const path = new URL(request.url ?? "/", "http://localhost").pathname;
    requests.push({ path, headers: { ...request.headers } });
    const own = override?.(path, other);
    if (own !== undefined) {
      response
        .writeHead(own.status, { "content-type": own.type ?? "text/html; charset=utf-8", ...(own.location ? { location: own.location } : {}) })
        .end(own.body);
      return;
    }
    let body: Buffer;
    let file = "";
    try {
      if (!path.startsWith(PREFIX)) throw new Error("buiten de submap");
      const relative = decodeURIComponent(path.slice(PREFIX.length));
      file = resolve(root, `${relative}${relative === "" || relative.endsWith("/") ? "index.html" : ""}`);
      if (!file.startsWith(root + sep)) throw new Error("buiten de site");
      body = readFileSync(file);
    } catch {
      response.writeHead(404, { "content-type": "text/plain; charset=utf-8" }).end("Niet gevonden");
      return;
    }
    const type = TYPES[extname(file)] ?? "application/octet-stream";
    response.writeHead(200, { "content-type": type }).end(rewrite ? rewrite(path, body.toString("utf8"), other) : body);
  });
  return { origin: originOf(pages), requests, close: async () => void (await Promise.all([stop(pages), stop(elsewhere)])) };
}

/*
 * De configuratie van het kind is de echte playwright.productie.config.ts, met twee verschillen:
 * de basis-URL is de nepsite (die is http, de controle zelf eist https) en er start geen lokale
 * server. De map met tests blijft e2e-productie/ (een pad relatief aan deze configuratie zou
 * anders ergens anders uitkomen).
 */
function childConfig(baseURL: string): string {
  mkdirSync(join(ROOT, "test-results"), { recursive: true });
  const dir = mkdtempSync(join(ROOT, "test-results", "productiecontrole-valt-om-config-"));
  const path = join(dir, "playwright.config.ts");
  writeFileSync(
    path,
    [
      `import base from ${JSON.stringify(join(ROOT, "playwright.productie.config.ts"))};`,
      `export default {`,
      `  ...base,`,
      `  testDir: ${JSON.stringify(join(ROOT, "e2e-productie"))},`,
      `  webServer: undefined,`,
      `  use: { ...base.use, baseURL: ${JSON.stringify(baseURL)} },`,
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

/**
 * Voor een controle die faalt doordat ze op iets wacht dat nooit komt (een link die weg is, een
 * navigatie naar een ander adres): met de testlimiet van Playwright zelf (30 s) duurt dat een
 * halve minuut per geval. Een controle die slaagt, is in een paar seconden klaar.
 */
const SHORT_TEST_TIMEOUT_MS = 10_000;

interface Result {
  code: number | null;
  output: string;
}

/**
 * Draait de productiecontrole tegen `baseUrl`, in één worker; `only` beperkt haar tot de tests met
 * die tekst in hun titel. `testTimeoutMs` verkort alleen hier de limiet per test (`--timeout`): de
 * productiecontrole zelf houdt haar eigen limiet.
 */
async function runCheck(baseUrl: string, only?: string, testTimeoutMs?: number): Promise<Result> {
  const config = childConfig(baseUrl);
  const outputDir = mkdtempSync(join(tmpdir(), "daily-murdoku-productiecontrole-valt-om-"));
  // Een geheim in de omgeving, zoals in de pipeline: de controle mag het nergens voor gebruiken.
  const env: Record<string, string> = { [NESTED]: "1", VERCEL_AUTOMATION_BYPASS_SECRET: SECRET };
  for (const name of PASS_THROUGH) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  const args = [PLAYWRIGHT, "test", `--config=${config}`, "--workers=1", `--output=${outputDir}`];
  if (testTimeoutMs !== undefined) args.push(`--timeout=${testTimeoutMs}`);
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

/** Het adres van de nepsite, zoals de productiecontrole het krijgt: onder de submap. */
const baseOf = (fake: Fake): string => `${fake.origin}${PREFIX}`;

/** Zet `html` voor `</body>` van een pagina. */
const inject = (html: string, extra: string): string => html.replace("</body>", `${extra}</body>`);

/** Verandert alleen de pagina van de gemiddelde puzzel. */
const onMedium =
  (change: (html: string, other: string) => string): Rewrite =>
  (path, body, other) =>
    path === `${PREFIX}gemiddeld/` ? change(body, other) : body;

/** De uitvoer meldt dat precies één test faalde en welke. */
function expectOnlyFailure(result: Result, title: string): void {
  expect(result.code, result.output).not.toBe(0);
  expect(result.output, "precies één test gedraaid en gefaald").toMatch(/\b1 failed\b/);
  expect(result.output).not.toMatch(/\b\d+ passed\b/);
  expect(result.output).toContain(title);
}

test.describe("de productiecontrole valt om bij een fout op productie", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(120_000);

  let production = "";
  let preview = "";
  let tempRoot = "";

  /** Draait de productiecontrole (of één test ervan) tegen de productiebuild met deze afwijking. */
  async function against(
    only: string | undefined,
    override?: Override,
    rewrite?: Rewrite,
    { site = production, testTimeoutMs }: { site?: string; testTimeoutMs?: number } = {},
  ): Promise<{ result: Result; fake: Fake }> {
    const fake = await startFake(site, override, rewrite);
    try {
      return { result: await runCheck(baseOf(fake), only, testTimeoutMs), fake };
    } finally {
      await fake.close();
    }
  }

  test.beforeAll(async () => {
    tempRoot = mkdtempSync(join(tmpdir(), "daily-murdoku-productiecontrole-sites-"));
    production = join(tempRoot, "productie");
    preview = join(tempRoot, "preview");
    await buildSiteIn(production, "");
    await buildSiteIn(preview, "preview");
  });

  test.afterAll(() => {
    if (tempRoot !== "") rmSync(tempRoot, { recursive: true, force: true });
  });

  test("ALG: dit bestand draait nooit binnen de run die het zelf start", () => {
    expect(process.env[NESTED]).toBeUndefined();
  });

  test("UI-BUILD: de productiecontrole slaagt tegen een ongewijzigde productiebuild onder /daily-murdoku/, met al haar tests (hoogstens tien, §7), en stuurt nooit een geheim of een header van Vercel mee", async () => {
    const { result, fake } = await against(undefined);
    expect(result.output).toMatch(/\b10 passed\b/);
    expect(result.output).not.toMatch(/\bfailed\b|\bskipped\b|did not run/);
    expect(result.code, result.output).toBe(0);
    expect(fake.requests.length).toBeGreaterThan(10);
    for (const { path, headers } of fake.requests) {
      // Elk verzoek ligt onder de submap: een absoluut pad zou naar de root van de gebruikerssite gaan.
      expect(path, "verzoek buiten de submap").toMatch(/^\/daily-murdoku\//);
      for (const [name, value] of Object.entries(headers)) {
        expect(name, path).not.toMatch(/^x-vercel-/i);
        expect(String(value), `${name} bij ${path}`).not.toContain(SECRET);
      }
    }
    expect(result.output).not.toContain(SECRET);
  });

  test("UI-PREVIEW: de productiecontrole faalt als een preview-build onder de submap staat: de startpagina met knoppen en lijst van de preview en een testpuzzel die 200 geeft (G-4)", async () => {
    const { result } = await against(undefined, undefined, undefined, { site: preview });
    expect(result.code, result.output).not.toBe(0);
    expect(result.output).toMatch(/\b2 failed\b/);
    expect(result.output).toMatch(/\b8 passed\b/);
    // De pagina's van de preview laden goed: alleen wat een preview van productie onderscheidt, faalt.
    expect(result.output).toContain(TITLE_DAILY);
    expect(result.output).toContain(TITLE_NO_TESTPUZZLE);
  });

  test("UI-PREVIEW: de productiecontrole faalt als een testpuzzel op productie geen 404 geeft, bijvoorbeeld door een terugval op de startpagina (G-4)", async () => {
    const home = (path: string) => (path.startsWith(`${PREFIX}testpuzzels/`) ? { status: 200, body: "<!doctype html><title>Daily Murdoku</title><h1>Daily Murdoku</h1>" } : undefined);
    const { result } = await against(TITLE_NO_TESTPUZZLE, home);
    expectOnlyFailure(result, TITLE_NO_TESTPUZZLE);
    expect(result.output).toContain("Expected: 404");
  });

  test("UI-FONTS: de productiecontrole faalt als de startpagina een absoluut pad naar een module heeft: onder een submap geeft dat 404 (V83)", async () => {
    const { result } = await against(
      TITLE_START,
      undefined,
      (path, body) => (path === `${PREFIX}` || path === `${PREFIX}index.html` ? body.replace('src="js/ui/daily.js"', 'src="/js/ui/daily.js"') : body),
    );
    expectOnlyFailure(result, TITLE_START);
    expect(result.output).toContain("status 404: ");
    expect(result.output).toContain("/js/ui/daily.js");
  });

  test("UI-RULES: de productiecontrole faalt als de link naar de spelregels op de startpagina een absoluut pad is", async () => {
    const { result, fake } = await against(
      TITLE_LINK,
      undefined,
      // De browsercode neemt het adres over uit de link die de build op de pagina zette (src/ui/daily.ts).
      (path, body) => (path === PREFIX ? body.replace('href="spelregels/"', 'href="/spelregels/"') : body),
      { testTimeoutMs: SHORT_TEST_TIMEOUT_MS },
    );
    expectOnlyFailure(result, TITLE_LINK);
    // De link op de pagina is echt veranderd: zonder die verandering zou de controle slagen.
    expect(fake.requests.some(({ path }) => path === "/spelregels/")).toBe(true);
  });

  test("UI-FONTS: de productiecontrole faalt als een font van de spelregels geen antwoord van 200 geeft", async () => {
    const { result } = await against(TITLE_RULES_PAGE, (path) => (path.endsWith(".woff2") ? { status: 500, type: "text/plain", body: "kapot" } : undefined));
    expectOnlyFailure(result, TITLE_RULES_PAGE);
    expect(result.output).toMatch(/status 500: .*\.woff2/);
  });

  test("UI-FONTS: de productiecontrole faalt als de startpagina een verzoek doet naar een andere herkomst", async () => {
    const { result } = await against(TITLE_START, undefined, (path, body, other) =>
      path === PREFIX ? inject(body, `<img alt="" src="${other}/extern.gif">`) : body,
    );
    expectOnlyFailure(result, TITLE_START);
    expect(result.output).toContain("andere herkomst: ");
    expect(result.output).toContain("/extern.gif");
  });

  test("UI-FONTS: de productiecontrole faalt als de browsercode van de startpagina een fout in de pagina geeft (pageerror)", async () => {
    const { result } = await against(TITLE_START, (path) =>
      path === `${PREFIX}js/ui/daily.js` ? { status: 200, type: "text/javascript", body: 'throw new Error("kapot op productie");' } : undefined,
    );
    expectOnlyFailure(result, TITLE_START);
    expect(result.output).toContain("pageerror: kapot op productie");
  });

  test("UI-FONTS: de productiecontrole faalt als de startpagina doorstuurt naar een andere pagina, ook als die status 200 geeft", async () => {
    const { result } = await against(TITLE_START, (path) =>
      path === PREFIX
        ? { status: 302, body: "", location: `${PREFIX}index.html` }
        : undefined,
    );
    expectOnlyFailure(result, TITLE_START);
  });

  test("UI-CHECK: de productiecontrole faalt als de controle een volledige foute plaatsing goedkeurt", async () => {
    const { result } = await against(TITLE_CHECK, undefined, (path, body) =>
      path.endsWith(".js") ? body.replaceAll("Dat klopt nog niet. Loop de clues nog eens na.", "Opgelost. Gelukt.") : body,
    );
    expectOnlyFailure(result, TITLE_CHECK);
    expect(result.output).toContain("Dat klopt nog niet. Loop de clues nog eens na.");
  });

  test("UI-CHECK: de productiecontrole faalt als de controle een onvolledige plaatsing niet afwijst met de melding over alle zes personen", async () => {
    const { result } = await against(TITLE_CHECK, undefined, (path, body) =>
      path.endsWith(".js") ? body.replaceAll("Plaats eerst alle ", "Plaats nog alle ") : body,
    );
    expectOnlyFailure(result, TITLE_CHECK);
    expect(result.output).toContain("Plaats eerst alle zes personen.");
  });

  // --- De pagina van de gemiddelde puzzel en de graadkiezer (UI-LEVEL, besluit V86) ---------------

  test("UI-LEVEL: de productiecontrole faalt als de link \"Gemiddeld\" op de startpagina een absoluut pad is", async () => {
    const { result, fake } = await against(
      TITLE_LEVEL,
      undefined,
      (path, body) => (path === PREFIX ? body.replace('href="gemiddeld/"', 'href="/gemiddeld/"') : body),
      { testTimeoutMs: SHORT_TEST_TIMEOUT_MS },
    );
    expectOnlyFailure(result, TITLE_LEVEL);
    // De link op de pagina is echt veranderd: zonder die verandering zou de controle slagen.
    expect(fake.requests.some(({ path }) => path === "/gemiddeld/")).toBe(true);
  });

  test("UI-LEVEL: de productiecontrole faalt als de graadkiezer op de startpagina ontbreekt, op precies één test: die van de link \"Gemiddeld\"; de andere negen slagen", async () => {
    let removed = 0;
    const { result } = await against(
      undefined,
      undefined,
      // Een leeg element houdt de plek bezet: de browsercode neemt de graadkiezer van de build over (src/ui/daily.ts).
      (path, body) =>
        path === PREFIX
          ? body.replace(/<nav class="level-picker"[\s\S]*?<\/nav>/, () => {
              removed += 1;
              return '<div class="level-picker"></div>';
            })
          : body,
      { testTimeoutMs: SHORT_TEST_TIMEOUT_MS },
    );
    expect(removed, "de graadkiezer is echt van de startpagina gehaald").toBeGreaterThan(0);
    expect(result.code, result.output).not.toBe(0);
    expect(result.output).toMatch(/\b1 failed\b/);
    expect(result.output).toMatch(/\b9 passed\b/);
    expect(result.output).toContain(TITLE_LEVEL);
    // Ze faalt op de graadkiezer die er niet is, niet op een trage pagina.
    expect(result.output).toContain("waiting for getByRole('navigation', { name: 'Graad', exact: true })");
  });

  test("UI-DAILY: de productiecontrole faalt als de startpagina een gemiddelde puzzel toont", async () => {
    const { result } = await against(TITLE_DAILY, undefined, (path, body) => (path === PREFIX ? body.replaceAll('"difficulty":"makkelijk"', '"difficulty":"gemiddeld"') : body));
    expectOnlyFailure(result, TITLE_DAILY);
    expect(result.output).toContain('Expected: "Makkelijk"');
  });

  test("UI-DAILY: de productiecontrole faalt op vier tests als gemiddeld/ op productie niet bestaat (404), en de andere zes slagen", async () => {
    const { result } = await against(undefined, (path) => (path === `${PREFIX}gemiddeld/` ? { status: 404, body: "<!doctype html><title>404</title>" } : undefined));
    expect(result.code, result.output).not.toBe(0);
    expect(result.output).toMatch(/\b4 failed\b/);
    expect(result.output).toMatch(/\b6 passed\b/);
    for (const title of [TITLE_MEDIUM_PAGE, TITLE_LEVEL, TITLE_MEDIUM_DAILY, TITLE_MEDIUM_CHECK]) expect(result.output).toContain(title);
  });

  const LOAD_PROBLEMS: Array<[what: string, html: (other: string) => string, problem: RegExp]> = [
    ["een fout in de pagina geeft (pageerror)", () => '<script>throw new Error("kapot op gemiddeld");</script>', /pageerror: kapot op gemiddeld/],
    ["een bestand laadt dat 404 geeft", () => '<img alt="" src="weg.gif">', /status 404: .*\/gemiddeld\/weg\.gif/],
    ["een verzoek doet naar een andere herkomst", (other) => `<img alt="" src="${other}/extern.gif">`, /andere herkomst: .*\/extern\.gif/],
  ];
  for (const [what, html, problem] of LOAD_PROBLEMS) {
    test(`UI-FONTS: de productiecontrole faalt als gemiddeld/ ${what}`, async () => {
      const { result } = await against(TITLE_MEDIUM_PAGE, undefined, onMedium((body, other) => inject(body, html(other))));
      expectOnlyFailure(result, TITLE_MEDIUM_PAGE);
      expect(result.output).toMatch(problem);
    });
  }

  test("UI-DAILY: de productiecontrole faalt als gemiddeld/ een makkelijke puzzel toont", async () => {
    const { result } = await against(TITLE_MEDIUM_DAILY, undefined, onMedium((body) => body.replaceAll('"difficulty":"gemiddeld"', '"difficulty":"makkelijk"')));
    expectOnlyFailure(result, TITLE_MEDIUM_DAILY);
    expect(result.output).toContain('Expected: "Gemiddeld"');
  });

  for (const button of ["Toon oplossing (alleen preview)", "Begin opnieuw (alleen preview)"]) {
    test(`UI-PREVIEW: de productiecontrole faalt als op gemiddeld/ de knop "${button}" staat (G-4)`, async () => {
      const { result } = await against(TITLE_MEDIUM_DAILY, undefined, onMedium((body) => inject(body, `<button type="button">${button}</button>`)));
      expectOnlyFailure(result, TITLE_MEDIUM_DAILY);
      expect(result.output).toContain(button);
    });
  }

  test("UI-CHECK: de productiecontrole faalt als de controle op gemiddeld/ een onvolledige plaatsing niet afwijst met de melding over alle zes personen", async () => {
    const { result } = await against(TITLE_MEDIUM_CHECK, undefined, (path, body) =>
      path.endsWith(".js") ? body.replaceAll("Plaats eerst alle ", "Plaats nog alle ") : body,
    );
    expectOnlyFailure(result, TITLE_MEDIUM_CHECK);
    expect(result.output).toContain("Plaats eerst alle zes personen.");
  });
});
