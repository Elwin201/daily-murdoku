import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/*
 * De scheiding tussen de E2E-tests (Playwright, in e2e/) en `npm test` (node:test op de
 * gebouwde src/), en de gereedschappen die E2E moeten dekken: typecheck, lint en .gitignore.
 * De tests lezen configuratie en starten alleen `tsc`, `git` en `playwright test --list`;
 * er komt geen browser aan te pas. Het pad loopt vanuit dist/ terug naar de root van de repo.
 *
 * Let op bij `playwright test --list`: laadt Playwright ooit een unit-test (bijvoorbeeld met
 * testDir "." en zonder testMatch), dan draait die bij het laden, start dit bestand opnieuw
 * `playwright test --list`, enzovoort, tot het geheugen op is. Daarom start `list()` alleen
 * na de controle van `assertListIsSafe`, en heeft elk gestart proces een tijdgrens.
 */
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const at = (path: string): URL => new URL(path, new URL("../", import.meta.url));

const pkg = JSON.parse(readFileSync(at("package.json"), "utf8")) as {
  scripts: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
const scripts = pkg.scripts;

/** Wat een gestart proces teruggeeft. `signal` is gezet als het is afgebroken, bijvoorbeeld door de tijdgrens. */
interface RunResult {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

/** Tijdgrens voor elk proces dat deze tests starten; daarna wordt het afgebroken. */
const RUN_TIMEOUT_MS = 60_000;

function run(command: string, args: string[], options: { timeoutMs?: number; env?: NodeJS.ProcessEnv } = {}): RunResult {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: options.env ?? process.env,
    timeout: options.timeoutMs ?? RUN_TIMEOUT_MS,
    killSignal: "SIGKILL",
  });
  return { status: result.status, signal: result.signal, stdout: result.stdout, stderr: result.stderr };
}

const CONFIG = "playwright.config.ts";
const readConfig = (): string => readFileSync(at(CONFIG), "utf8");

/** Staat in de omgeving van elke `playwright test --list` die deze tests starten. */
const NESTED = "DAILY_MURDOKU_PLAYWRIGHT_LIST";

/** De waarden van een instelling in de tekst van de configuratie, op elk niveau; commentaarregels tellen niet mee. */
function settings(config: string, key: string): string[] {
  const code = config
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
  return [...code.matchAll(new RegExp(`\\b${key}\\s*:\\s*("[^"\\n]*"|[^\\s,}]+)`, "g"))].map((match) => match[1] ?? "");
}

/**
 * Faalt als `playwright test --list` een unit-test zou kunnen laden. De controle leest
 * alleen de tekst van de configuratie en de omgeving, en start zelf niets.
 */
function assertListIsSafe(config: string, env: NodeJS.ProcessEnv, testDir = "e2e", file = CONFIG): void {
  assert.equal(
    env[NESTED],
    undefined,
    `${NESTED} staat in de omgeving: Playwright heeft dit testbestand zelf geladen en mag niet opnieuw starten`,
  );
  assert.deepEqual(
    settings(config, "testDir"),
    [`"${testDir}"`],
    `${file} moet precies één keer testDir: "${testDir}" hebben, anders laadt Playwright de unit-tests`,
  );
  assert.deepEqual(
    settings(config, "testMatch"),
    ['"**/*.spec.ts"'],
    `${file} moet precies één keer testMatch: "**/*.spec.ts" hebben, anders laadt Playwright ook *.test.ts`,
  );
}

interface Listing {
  errors: unknown[];
  config: {
    rootDir: string;
    projects: { name: string; testDir: string }[];
    /** De projecten met hun instellingen onder `use`, zoals Playwright ze heeft uitgewerkt. */
    filteredProjects?: { name: string; use: { baseURL?: string; trace?: unknown } }[];
    webServer: { command: string; url: string } | null;
  };
  suites: ListedSuite[];
}

/** Een suite in de uitvoer van `playwright test --list`; een `test.describe` is een geneste suite. */
interface ListedSuite {
  file: string;
  specs: { title: string; file: string; line: number; column: number; tests: { projectName: string }[] }[];
  suites?: ListedSuite[];
}

/** Alle specs van een suite, ook die in geneste suites (`test.describe`). */
function allSpecs(suite: ListedSuite): ListedSuite["specs"] {
  return [...suite.specs, ...(suite.suites ?? []).flatMap(allSpecs)];
}

/** De uitvoer van `playwright test --list`. `start` wordt alleen aangeroepen als dat veilig is. */
function listWith(config: string, env: NodeJS.ProcessEnv, start: () => RunResult, testDir = "e2e", file = CONFIG): Listing {
  assertListIsSafe(config, env, testDir, file);
  const result = start();
  assert.equal(result.signal, null, `playwright test --list is afgebroken met ${result.signal}`);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Listing;
}

/** De variabelen die bepalen waartegen de E2E draait (src/e2e-target.ts). */
const TARGET_VARIABLES = ["E2E_BASE_URL", "VERCEL_AUTOMATION_BYPASS_SECRET", "E2E_PRODUCTION_URL"];

/**
 * Start `playwright test --list` met precies `target` als doel van de E2E: wat er in de
 * omgeving van `npm test` over het doel staat, telt niet mee. Deze functie kijkt zelf niet
 * of starten veilig is; roep haar alleen aan via `listWith` of na `assertListIsSafe`. `start`
 * is er voor de test die nagaat welke omgeving het kindproces krijgt.
 */
function startList(target: Record<string, string>, start: typeof run = run, selection: string[] = []): RunResult {
  const env: NodeJS.ProcessEnv = { ...process.env, ...target, [NESTED]: "1" };
  for (const name of TARGET_VARIABLES) if (!(name in target)) delete env[name];
  return start("node_modules/.bin/playwright", ["test", "--list", "--reporter=json", ...selection], { env });
}

/** De uitvoer van `playwright test --list` voor de lokale E2E, één keer opgehaald: elke start kost een Node-proces. */
let listing: Listing | undefined;
function list(): Listing {
  listing ??= listWith(readConfig(), process.env, () => startList({}));
  return listing;
}

/** Verzonnen waarden voor een externe basis-URL; het echte geheim staat alleen als GitHub-secret. */
const PREVIEW_URL = "https://daily-murdoku-abc123.example.test/";
const FAKE_SECRET = "verzonnen-geheim-0123456789";

/** Een testnaam begint met het regel-ID dat hij bewijst, of met ALG (CLAUDE.md). */
const TEST_NAME = /^(ALG|[A-Z]+(-[A-Z0-9]+)+):/;

/** Alle bestanden onder e2e/, als pad vanaf de root. */
function e2eFiles(dir = "e2e"): string[] {
  return readdirSync(at(`${dir}/`), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
    .map((file) => `${dir}/${file}`)
    .sort();
}

/** De productiecontrole (spec §7, rij "Productiecontrole"; besluit V83): een eigen map en een eigen configuratie. */
const PRODUCTIE_DIR = "e2e-productie";
const PRODUCTIE_CONFIG = "playwright.productie.config.ts";
/** De schermafbeeldingen (`npm run screenshots`): ook een eigen map en een eigen configuratie. */
const SCREENSHOTS_DIR = "e2e-screenshots";
const SCREENSHOTS_CONFIG = "playwright.screenshots.config.ts";
const readProductieConfig = (): string => readFileSync(at(PRODUCTIE_CONFIG), "utf8");

test("ALG: npm test draait geen Playwright en test:e2e geeft een falende run door als exitcode", () => {
  assert.doesNotMatch(scripts.test ?? "", /playwright|e2e/i);
  assert.match(scripts["test:e2e"] ?? "", /^playwright test\b/);
  assert.doesNotMatch(scripts["test:e2e"] ?? "", /\|\||;|&(?!&)|--pass-with-no-tests|--forbid-only=false/);
});

test("ALG: de E2E-bestanden staan buiten src en komen niet in dist, dus niet in npm test", () => {
  const tsconfig = readFileSync(at("tsconfig.json"), "utf8");
  assert.match(tsconfig, /"rootDir":\s*"src"/);
  assert.match(tsconfig, /"include":\s*\[\s*"src\/\*\*\/\*\.ts"\s*\]/);
  assert.ok(e2eFiles().length >= 1, "geen enkel E2E-bestand onder e2e/");
  for (const built of ["e2e", "playwright.config.js", "src"]) {
    assert.ok(!existsSync(at(`dist/${built}`)), `dist/${built} bestaat: de indeling van dist/ is verschoven`);
  }
  // Wat build en serve nodig hebben staat direct onder dist/.
  for (const file of ["build-site.js", "serve-site.js", "local-server.js"]) {
    assert.ok(existsSync(at(`dist/${file}`)), `dist/${file} ontbreekt`);
  }
  assert.equal(scripts.build, "tsc && node dist/build-site.js");
  assert.equal(scripts.serve, "node dist/serve-site.js");
});

test("ALG: de Playwright-configuratie zoekt alleen *.spec.ts onder e2e/, zodat Playwright nooit een unit-test laadt", () => {
  assertListIsSafe(readConfig(), {});
});

test("ALG: playwright test --list start niet bij een configuratie die unit-tests zou laden", () => {
  const safe = readConfig();
  const project = '{ name: "chromium-390x844", ';
  const mutations: { name: string; from: string | RegExp; to: string; error: RegExp }[] = [
    { name: 'testDir "."', from: 'testDir: "e2e"', to: 'testDir: "."', error: /testDir/ },
    { name: 'testDir "./"', from: 'testDir: "e2e"', to: 'testDir: "./"', error: /testDir/ },
    { name: 'testDir "src"', from: 'testDir: "e2e"', to: 'testDir: "src"', error: /testDir/ },
    { name: 'testDir "dist"', from: 'testDir: "e2e"', to: 'testDir: "dist"', error: /testDir/ },
    { name: "geen testDir", from: /^\s*testDir: "e2e",\n/m, to: "", error: /testDir/ },
    { name: "testDir van een project", from: project, to: `${project}testDir: ".", `, error: /testDir/ },
    { name: "geen testMatch", from: /^\s*testMatch: "\*\*\/\*\.spec\.ts",\n/m, to: "", error: /testMatch/ },
    { name: "testMatch in commentaar", from: 'testMatch: "**/*.spec.ts"', to: '// testMatch: "**/*.spec.ts"', error: /testMatch/ },
    { name: "testMatch *.test.ts", from: 'testMatch: "**/*.spec.ts"', to: 'testMatch: "**/*.test.ts"', error: /testMatch/ },
    { name: "testMatch als lijst", from: 'testMatch: "**/*.spec.ts"', to: 'testMatch: ["**/*.spec.ts", "**/*.test.ts"]', error: /testMatch/ },
    { name: "testMatch als regex", from: 'testMatch: "**/*.spec.ts"', to: "testMatch: /\\.(spec|test)\\.ts$/", error: /testMatch/ },
    { name: "testMatch van een project", from: project, to: `${project}testMatch: "**/*.test.ts", `, error: /testMatch/ },
  ];

  let starts = 0;
  const start = (): RunResult => {
    starts += 1;
    return { status: 0, signal: null, stdout: '{"errors":[],"config":{"rootDir":"","projects":[]},"suites":[]}', stderr: "" };
  };

  // De echte configuratie is veilig: alleen dan zegt een mutatie iets.
  listWith(safe, {}, start);
  assert.equal(starts, 1);

  for (const mutation of mutations) {
    const config = safe.replace(mutation.from, mutation.to);
    assert.notEqual(config, safe, `${mutation.name}: de mutatie verandert de configuratie niet`);
    assert.throws(() => listWith(config, {}, start), mutation.error, mutation.name);
  }
  assert.equal(starts, 1, "playwright test --list is toch gestart bij een onveilige configuratie");
});

test("ALG: playwright test --list start niet opnieuw vanuit een test die Playwright zelf heeft geladen", () => {
  let starts = 0;
  const start = (): RunResult => {
    starts += 1;
    return { status: 0, signal: null, stdout: "{}", stderr: "" };
  };
  assert.throws(() => listWith(readConfig(), { [NESTED]: "1" }, start), new RegExp(NESTED));
  assert.equal(starts, 0);
});

test("ALG: list() start playwright test --list met DAILY_MURDOKU_PLAYWRIGHT_LIST in de omgeving, zodat een genest --list weigert", () => {
  const started: { command: string; args: string[]; env: NodeJS.ProcessEnv | undefined }[] = [];
  const fake: typeof run = (command, args, options = {}) => {
    started.push({ command, args, env: options.env });
    return { status: 0, signal: null, stdout: "{}", stderr: "" };
  };
  startList({}, fake);
  startList({ E2E_BASE_URL: "https://voorbeeld.invalid" }, fake);
  assert.equal(started.length, 2);
  for (const { command, args, env } of started) {
    assert.equal(command, "node_modules/.bin/playwright");
    assert.deepEqual(args.slice(0, 2), ["test", "--list"]);
    assert.equal(env?.[NESTED], "1", `${NESTED} ontbreekt in de omgeving van playwright test --list`);
    // Met die omgeving weigert een genest --list te starten.
    assert.throws(() => assertListIsSafe(readConfig(), env ?? {}), new RegExp(NESTED));
  }
});

test("ALG: een gestart proces dat blijft hangen wordt na de tijdgrens afgebroken", () => {
  // Zonder tijdgrens stopt dit proces uit zichzelf na 5 seconden, met status 0.
  const result = run(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], { timeoutMs: 300 });
  assert.equal(result.signal, "SIGKILL");
  assert.equal(result.status, null);

  // Een afgebroken `playwright test --list` is een fout, geen lege lijst.
  const killed: RunResult = { status: null, signal: "SIGKILL", stdout: "", stderr: "" };
  assert.throws(() => listWith(readConfig(), {}, () => killed), /afgebroken/);
});

/**
 * Specs die maar in één project draaien. productiecontrole-valt-om.spec.ts start de
 * productiecontrole zelf als kindproces, in haar eigen viewport; de viewport van het project
 * doet er voor deze test niet toe, dus draait hij alleen in chromium-1280x800. Hetzelfde geldt
 * voor meubels-pixels.spec.ts en vlakken-pixels.spec.ts: die meten tekeningen op een canvas met een
 * eigen, vaste breedte. En voor schermafbeeldingen.spec.ts, dat `npm run screenshots` start.
 */
const SINGLE_PROJECT: Record<string, string> = {
  "productiecontrole-valt-om.spec.ts": "chromium-1280x800",
  "meubels-pixels.spec.ts": "chromium-1280x800",
  "vlakken-pixels.spec.ts": "chromium-1280x800",
  "schermafbeeldingen.spec.ts": "chromium-1280x800",
};

test("ALG: Playwright vindt alleen de specs onder e2e/, elk in precies de twee projecten van de viewports, behalve de uitzonderingen in SINGLE_PROJECT (alleen chromium-1280x800)", () => {
  const report = list();
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.config.projects.map((project) => project.name).sort(), [
    "chromium-1280x800",
    "chromium-390x844",
  ]);
  for (const project of report.config.projects) {
    assert.equal(project.testDir, fileURLToPath(at("e2e")), `${project.name} zoekt buiten e2e/`);
  }

  const files = report.suites.map((suite) => `e2e/${suite.file}`).sort();
  assert.deepEqual(files, e2eFiles().filter((file) => /\.(spec|test)\.[cm]?[jt]sx?$/.test(file)));
  const specs = report.suites.flatMap((suite) => allSpecs(suite).map((spec) => ({ file: suite.file, spec })));
  assert.ok(specs.length >= 1, "Playwright vindt geen enkele test");
  for (const { file, spec } of specs) {
    const single = SINGLE_PROJECT[file];
    const expected = single === undefined ? ["chromium-1280x800", "chromium-390x844"] : [single];
    assert.deepEqual(spec.tests.map((t) => t.projectName).sort(), expected, `${file}: ${spec.title}`);
  }
  // Elke uitzondering bestaat en heeft tests, zodat een hernoemd bestand niet stil weer in beide projecten draait.
  for (const file of Object.keys(SINGLE_PROJECT)) {
    assert.ok(specs.some((entry) => entry.file === file), `${file} heeft geen tests`);
  }
});

// --- De volledige suite op meer machines (V82) -----------------------------------------------

test("V82: de shards van de pipeline draaien samen precies de volledige suite: elke test in elk project één keer, geen test dubbel en geen test weg", () => {
  const pipeline = readFileSync(at(".github/workflows/pipeline.yml"), "utf8");
  const total = Number(/^ +- run: npm run test:e2e -- --shard=\$\{\{ matrix\.shard \}\}\/(\d+)$/m.exec(pipeline)?.[1]);
  assert.ok(total >= 2, "de pipeline verdeelt de volledige suite niet over machines");
  const names = (report: Listing): string[] =>
    report.suites.flatMap((suite) => allSpecs(suite).flatMap((spec) => spec.tests.map((t) => `${t.projectName} ${suite.file} ${spec.line}:${spec.column} ${spec.title}`)));

  const full = names(list());
  assert.equal(new Set(full).size, full.length, "twee tests hebben dezelfde naam: dan is een dubbele test niet te zien");
  const shards = Array.from({ length: total }, (_, index) => {
    const report = listWith(readConfig(), process.env, () => startList({}, run, [`--shard=${index + 1}/${total}`]));
    assert.deepEqual(report.errors, []);
    return names(report);
  });
  assert.deepEqual(shards.flat().sort(), [...full].sort());
  // De shards zijn even groot, op een enkel serieel bestand na: geen machine doet bijna al het werk.
  for (const [index, shard] of shards.entries()) {
    assert.ok(Math.abs(shard.length - full.length / total) < 0.1 * full.length, `shard ${index + 1} heeft ${shard.length} van de ${full.length} tests`);
  }
});

// --- De rooktest tegen de preview-deploy (V82) ----------------------------------------------

/** De opties en bestanden die `npm run test:e2e:rooktest` aan `playwright test` meegeeft. */
function rooktestSelection(script = scripts["test:e2e:rooktest"] ?? ""): string[] {
  const selection = /^playwright test (.+)$/.exec(script)?.[1];
  assert.ok(selection, `test:e2e:rooktest is geen "playwright test ...": ${script}`);
  // Alleen opties en paden: geen tweede commando, geen omleiding, en niets dat een rapport of trace aanzet.
  assert.doesNotMatch(selection, /[;&|<>`$]|--reporter|--trace|--pass-with-no-tests|--grep-invert|--forbid-only=false/);
  return selection.split(" ");
}

/** De tests in een uitvoer van `playwright test --list`, als bestand, titel en project. */
function listedTests(report: Listing): { file: string; title: string; project: string }[] {
  return report.suites.flatMap((suite) =>
    suite.specs.flatMap((spec) => spec.tests.map((t) => ({ file: suite.file, title: spec.title, project: t.projectName }))),
  );
}

test("V82: de rooktest draait in precies één project (één viewport) en heeft hoogstens tien tests, lokaal en tegen een preview-deploy dezelfde", () => {
  const selection = rooktestSelection();
  const local = listWith(readConfig(), process.env, () => startList({}, run, selection));
  const preview = listWith(readConfig(), process.env, () =>
    startList({ E2E_BASE_URL: PREVIEW_URL, VERCEL_AUTOMATION_BYPASS_SECRET: FAKE_SECRET }, run, selection),
  );
  for (const report of [local, preview]) {
    assert.deepEqual(report.errors, []);
    const tests = listedTests(report);
    assert.ok(tests.length >= 1 && tests.length <= 10, `de rooktest heeft ${tests.length} tests`);
    assert.deepEqual([...new Set(tests.map((t) => t.project))], ["chromium-1280x800"]);
    assert.deepEqual([...new Set(tests.map((t) => t.file))], ["rooktest.spec.ts"]);
  }
  assert.deepEqual(listedTests(preview), listedTests(local));
  // Het geheim staat nergens in wat Playwright over de selectie afdrukt.
  assert.ok(!JSON.stringify(preview).includes(FAKE_SECRET));
});

test("V82: de rooktest hoort ook bij de volledige suite, in beide projecten", () => {
  const full = listedTests(list()).filter((t) => t.file === "rooktest.spec.ts");
  const smoke = listedTests(listWith(readConfig(), process.env, () => startList({}, run, rooktestSelection())));
  assert.deepEqual(
    [...new Set(full.map((t) => t.title))].sort(),
    smoke.map((t) => t.title).sort(),
  );
  assert.deepEqual([...new Set(full.map((t) => t.project))].sort(), ["chromium-1280x800", "chromium-390x844"]);
});

test("V82: de controle op de selectie van de rooktest weigert een script dat meer doet dan Playwright een selectie geven", () => {
  for (const script of [
    "playwright test --project=chromium-1280x800 e2e/rooktest.spec.ts || true",
    "playwright test --project=chromium-1280x800 e2e/rooktest.spec.ts --reporter=html",
    "playwright test --project=chromium-1280x800 e2e/rooktest.spec.ts --trace=on",
    "npx playwright test e2e/rooktest.spec.ts",
    "playwright test",
  ]) {
    assert.throws(() => rooktestSelection(script), script);
  }
  assert.deepEqual(rooktestSelection("playwright test --project=p e2e/x.spec.ts"), ["--project=p", "e2e/x.spec.ts"]);
});

test("ALG: de controle op testnamen laat ALG en elk regel-ID toe, en niets anders", () => {
  for (const title of ["ALG: x", "UI-MOBILE: x", "UI-BLOCKED-CLICK: x", "G-4: x", "R-PLACE-1: x", "V-CLUE-NO-REVEAL: x", "T-9: x"]) {
    assert.match(title, TEST_NAME);
  }
  for (const title of ["de startpagina laadt", "ui-mobile: x", "UI-MOBILE x", "UI: x", "G4: x", "-4: x", "UI-: x", " ALG: x", "ALG : x"]) {
    assert.doesNotMatch(title, TEST_NAME);
  }
});

test("ALG: elke E2E-test begint met een regel-ID of ALG:", () => {
  const report = list();
  for (const suite of report.suites) {
    for (const spec of suite.specs) assert.match(spec.title, TEST_NAME, spec.title);
  }
});

test("ALG: de typecheck dekt de E2E-bestanden, de productiecontrole, de schermafbeeldingen en de configuraties van Playwright", () => {
  assert.match(scripts.typecheck ?? "", /tsc --noEmit/);
  assert.match(scripts.typecheck ?? "", /tsc -p tsconfig\.e2e\.json/);
  const result = run("node_modules/.bin/tsc", ["-p", "tsconfig.e2e.json", "--listFiles"]);
  assert.equal(result.status, 0, result.stdout);
  const listed = result.stdout.split("\n").map((line) => line.trim());
  for (const file of [...e2eFiles(), "playwright.config.ts", ...e2eFiles(PRODUCTIE_DIR), PRODUCTIE_CONFIG, ...e2eFiles(SCREENSHOTS_DIR), SCREENSHOTS_CONFIG]) {
    const absolute = fileURLToPath(at(file));
    assert.ok(listed.includes(absolute), `de typecheck van E2E neemt ${file} niet mee`);
  }
  // De tweede configuratie schrijft niets weg.
  assert.match(readFileSync(at("tsconfig.e2e.json"), "utf8"), /"noEmit":\s*true/);
});

test("ALG: de lint dekt de E2E-bestanden, de productiecontrole, de schermafbeeldingen en de configuraties van Playwright en laat waarschuwingen falen", () => {
  const lint = scripts.lint ?? "";
  assert.match(lint, /^biome lint\b/);
  assert.match(lint, /--error-on-warnings/);
  const targets = lint.split(/\s+/).filter((part) => !part.startsWith("-") && part !== "biome" && part !== "lint");
  for (const file of [...e2eFiles(), "playwright.config.ts", "src/local-server.ts", ...e2eFiles(PRODUCTIE_DIR), PRODUCTIE_CONFIG, ...e2eFiles(SCREENSHOTS_DIR), SCREENSHOTS_CONFIG]) {
    assert.ok(
      targets.some((target) => file === target || file.startsWith(`${target.replace(/\/$/, "")}/`)),
      `de lint dekt ${file} niet: ${lint}`,
    );
  }
});

test("ALG: git negeert de uitvoer van Playwright en de gebouwde site", () => {
  for (const path of ["test-results/x/trace.zip", "playwright-report/index.html", "public/index.html"]) {
    const result = run("git", ["check-ignore", "-q", path]);
    assert.equal(result.status, 0, `${path} staat niet in .gitignore`);
  }
  assert.notEqual(run("git", ["check-ignore", "-q", "e2e/startpagina.spec.ts"]).status, 0);
});

test("ALG: Playwright is een ontwikkel-dependency en geen dependency van de site", () => {
  assert.equal(pkg.dependencies?.["@playwright/test"], undefined);
  assert.equal(pkg.dependencies?.playwright, undefined);
  assert.ok(pkg.devDependencies?.["@playwright/test"], "@playwright/test staat niet in devDependencies");
});

test("UI-BUILD: de gewone build blijft een productiebuild en Vercel bouwt met de gewone build", () => {
  assert.doesNotMatch(scripts.build ?? "", /VERCEL_ENV/);
  assert.match(scripts["build:preview"] ?? "", /(^|\s)VERCEL_ENV=preview(\s|$)/);
  assert.doesNotMatch(scripts["build:preview"] ?? "", /production/);
  const vercel = JSON.parse(readFileSync(at("vercel.json"), "utf8")) as Record<string, unknown>;
  assert.equal(vercel.buildCommand, "npm run build");
  assert.equal(vercel.outputDirectory, "public");
});

test("ALG: de Playwright-configuratie noemt alleen Chromium en de twee viewports van de spec", () => {
  const config = readFileSync(at("playwright.config.ts"), "utf8");
  assert.deepEqual([...config.matchAll(/browserName:\s*"(\w+)"/g)].map((match) => match[1]), ["chromium", "chromium"]);
  assert.doesNotMatch(config, /devices\[|firefox|webkit/);
  const viewports = [...config.matchAll(/viewport:\s*\{\s*width:\s*(\d+),\s*height:\s*(\d+)\s*\}/g)].map((match) => `${match[1]}x${match[2]}`);
  assert.deepEqual(viewports, ["1280x800", "390x844"]);
  // De URL van de preview-deploy komt uit de pipeline-run (E2E_BASE_URL), nooit uit een vaste URL (V69).
  assert.doesNotMatch(config, /vercel\.app/i);
  assert.match(config, /baseURL/);
});

// --- Lokaal of tegen de preview-deploy (V69) --------------------------------------------

test("UI-BUILD: zonder E2E_BASE_URL start Playwright de lokale server en test hij public/ daarop", () => {
  const config = list().config;
  assert.equal(config.webServer?.command, "npm run serve");
  assert.equal(config.webServer?.url, "http://127.0.0.1:4173/");
  assert.ok(config.filteredProjects, "de lijst van Playwright noemt de instellingen van de projecten niet meer");
  assert.equal(config.filteredProjects.length, 2);
  for (const project of config.filteredProjects) assert.equal(project.use.baseURL, "http://127.0.0.1:4173/", project.name);
});

test("UI-BUILD: met E2E_BASE_URL start Playwright geen lokale server en test hij die URL, zonder trace (V69)", () => {
  const result = listWith(readConfig(), process.env, () =>
    startList({ E2E_BASE_URL: PREVIEW_URL, VERCEL_AUTOMATION_BYPASS_SECRET: FAKE_SECRET }),
  );
  assert.deepEqual(result.errors, []);
  assert.equal(result.config.webServer, null);
  assert.ok(result.config.filteredProjects, "de lijst van Playwright noemt de instellingen van de projecten niet meer");
  assert.equal(result.config.filteredProjects.length, 2);
  for (const project of result.config.filteredProjects) {
    assert.equal(project.use.baseURL, PREVIEW_URL, project.name);
    assert.equal(project.use.trace, "off", project.name);
  }
  // Dezelfde specs als lokaal.
  assert.deepEqual(result.suites.map((suite) => suite.file).sort(), list().suites.map((suite) => suite.file).sort());
  // Het geheim staat nergens in wat Playwright over zijn configuratie afdrukt.
  assert.ok(!JSON.stringify(result).includes(FAKE_SECRET), "het geheim staat in de uitvoer van playwright test --list");
});

test("UI-BUILD: met E2E_BASE_URL maar zonder secret stopt Playwright vóór de eerste test en noemt hij de variabele (V69)", () => {
  assertListIsSafe(readConfig(), process.env);
  const withoutSecret: Record<string, string>[] = [
    { E2E_BASE_URL: PREVIEW_URL },
    { E2E_BASE_URL: PREVIEW_URL, VERCEL_AUTOMATION_BYPASS_SECRET: "" },
  ];
  for (const target of withoutSecret) {
    const result = startList(target);
    assert.equal(result.signal, null);
    assert.notEqual(result.status, 0, "Playwright start zonder secret");
    assert.match(result.stdout + result.stderr, /VERCEL_AUTOMATION_BYPASS_SECRET/);
    assert.doesNotMatch(result.stdout, /"suites": \[\s*\{/, "Playwright heeft toch tests geladen");
  }
});

test("UI-BUILD: een lege E2E_BASE_URL valt niet terug op de lokale server: Playwright stopt met een fout", () => {
  assertListIsSafe(readConfig(), process.env);
  const result = startList({ E2E_BASE_URL: "", VERCEL_AUTOMATION_BYPASS_SECRET: FAKE_SECRET });
  assert.equal(result.signal, null);
  assert.notEqual(result.status, 0, "Playwright start met een lege E2E_BASE_URL");
  const output = result.stdout + result.stderr;
  assert.match(output, /E2E_BASE_URL/);
  assert.ok(!output.includes(FAKE_SECRET), "de foutmelding bevat het geheim");
});

test("ALG: Playwright schrijft geen rapport naar een bestand en neemt geen trace, video of schermafbeelding op (V69)", () => {
  const code = readConfig()
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
  assert.doesNotMatch(code, /["'](html|blob|json|junit)["']/, "een reporter die een bestand schrijft");
  assert.deepEqual(settings(readConfig(), "trace"), ['"off"']);
  assert.deepEqual(settings(readConfig(), "video"), []);
  assert.deepEqual(settings(readConfig(), "screenshot"), []);
  // `npm run test:e2e` geeft Playwright geen vlag mee die dat omzeilt.
  assert.equal(scripts["test:e2e"], "playwright test");
});

test("ALG: elke E2E-spec gebruikt de test uit e2e/fixtures.ts, zodat geen spec de toegang tot de preview overslaat (V69)", () => {
  const specs = e2eFiles().filter((file) => /\.spec\.ts$/.test(file));
  assert.ok(specs.length >= 1);
  for (const file of specs) {
    const source = readFileSync(at(file), "utf8");
    assert.doesNotMatch(source, /["']@playwright\/test["']/, `${file} haalt test rechtstreeks uit @playwright/test`);
    assert.match(source, /import \{[^}]*\btest\b[^}]*\} from "\.\/fixtures\.js";/, file);
  }
});

test("ALG: het geheim voor de Vercel-login staat niet in extraHTTPHeaders: die gaan naar elke herkomst (V69)", () => {
  for (const file of [...e2eFiles(), CONFIG]) {
    assert.doesNotMatch(readFileSync(at(file), "utf8"), /extraHTTPHeaders|setExtraHTTPHeaders/, file);
  }
});

// --- Geen verwijzingen meer naar het oude ontwerp ----------------------------------------

test("ALG: de pipeline, de Playwright-configuratie en de E2E-bestanden noemen de herziene besluiten over E2E niet meer", () => {
  // De besluiten 42 (E2E tegen public/ in CI) en 67 (ook de preview-deploy wacht op E2E) zijn
  // herzien in V69 en V70. De nummers staan hier los, zodat dit bestand zichzelf niet noemt.
  const revised = new RegExp(`\\bV(${["42", "67"].join("|")})\\b`);
  const sources = readdirSync(at("src/"), { encoding: "utf8" })
    .filter((file) => /^e2e-.*\.ts$/.test(file))
    .map((file) => `src/${file}`);
  const scriptFiles = readdirSync(at(".github/scripts/"), { encoding: "utf8" }).map((file) => `.github/scripts/${file}`);
  const files = [".github/workflows/pipeline.yml", CONFIG, ...scriptFiles, ...e2eFiles(), ...sources];
  assert.ok(files.includes("src/e2e-scheiding.test.ts") && files.includes("e2e/startpagina.spec.ts"));
  for (const file of files) assert.doesNotMatch(readFileSync(at(file), "utf8"), revised, file);
});

test("ALG: geen E2E-test heet nog naar de lokaal geserveerde preview-build: in CI is het de preview-deploy (V69)", () => {
  for (const suite of list().suites) {
    for (const spec of suite.specs) assert.doesNotMatch(spec.title, /lokaal geserveerd/i, spec.title);
  }
});

// --- De productiecontrole na de deploy naar GitHub Pages (V83) ---------------------------------

/** Start `playwright test --list` met de configuratie van de productiecontrole en precies `target` als doel. */
function listProductie(target: Record<string, string>): Listing {
  return listWith(readProductieConfig(), process.env, () => startList(target, run, [`--config=${PRODUCTIE_CONFIG}`]), PRODUCTIE_DIR, PRODUCTIE_CONFIG);
}

/** Een verzonnen productie-URL; in CI geeft de deploy naar GitHub Pages hem mee. */
const PRODUCTION_URL = "https://voorbeeld.test/daily-murdoku/";

test("V83: npm run test:e2e:productie draait Playwright met de eigen configuratie van de productiecontrole, en niets anders", () => {
  assert.equal(scripts["test:e2e:productie"], `playwright test --config=${PRODUCTIE_CONFIG}`);
});

test("ALG: de configuratie van de productiecontrole zoekt alleen *.spec.ts onder e2e-productie/, zodat Playwright nooit een unit-test laadt", () => {
  assertListIsSafe(readProductieConfig(), {}, PRODUCTIE_DIR, PRODUCTIE_CONFIG);
  for (const [from, to] of [
    ['testDir: "e2e-productie"', 'testDir: "."'],
    ['testDir: "e2e-productie"', 'testDir: "src"'],
    ['testMatch: "**/*.spec.ts"', 'testMatch: "**/*.test.ts"'],
  ] as const) {
    const config = readProductieConfig().replace(from, to);
    assert.notEqual(config, readProductieConfig(), from);
    assert.throws(() => assertListIsSafe(config, {}, PRODUCTIE_DIR, PRODUCTIE_CONFIG), /testDir|testMatch/, to);
  }
});

test("ALG: de configuratie van de schermafbeeldingen zoekt alleen *.spec.ts onder e2e-screenshots/, zodat Playwright nooit een unit-test laadt", () => {
  const config = readFileSync(at(SCREENSHOTS_CONFIG), "utf8");
  assertListIsSafe(config, {}, SCREENSHOTS_DIR, SCREENSHOTS_CONFIG);
  assert.equal(scripts.screenshots, `playwright test --config=${SCREENSHOTS_CONFIG}`);
  assert.ok(e2eFiles(SCREENSHOTS_DIR).some((file) => file.endsWith(".spec.ts")));
});

test("V83: de productiecontrole heeft hoogstens tien tests, in precies één project (1280 × 800), alleen uit e2e-productie/, lokaal en tegen productie dezelfde (V82)", () => {
  const local = listProductie({});
  const production = listProductie({ E2E_PRODUCTION_URL: PRODUCTION_URL });
  for (const report of [local, production]) {
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.config.projects.map((project) => [project.name, project.testDir]), [["chromium-1280x800", fileURLToPath(at(PRODUCTIE_DIR))]]);
    const tests = listedTests(report);
    assert.ok(tests.length >= 1 && tests.length <= 10, `de productiecontrole heeft ${tests.length} tests`);
    assert.deepEqual([...new Set(tests.map((t) => t.project))], ["chromium-1280x800"]);
    for (const t of tests) assert.match(t.title, TEST_NAME, t.title);
  }
  assert.deepEqual(listedTests(production), listedTests(local));
  const viewports = [...readProductieConfig().matchAll(/browserName:\s*"(\w+)",\s*viewport:\s*\{\s*width:\s*(\d+),\s*height:\s*(\d+)\s*\}/g)].map((match) => match.slice(1).join(" "));
  assert.deepEqual(viewports, ["chromium 1280 800"]);
});

test("V83: geen test van de productiecontrole hoort bij npm run test:e2e of npm run test:e2e:rooktest (V82)", () => {
  const productie = listedTests(listProductie({}));
  const full = listedTests(list());
  const smoke = listedTests(listWith(readConfig(), process.env, () => startList({}, run, rooktestSelection())));
  for (const t of productie) {
    assert.ok(!full.some((other) => other.title === t.title), `${t.title} staat ook in de volledige suite`);
    assert.ok(!smoke.some((other) => other.title === t.title), `${t.title} staat ook in de rooktest`);
  }
  // De volledige suite zoekt alleen onder e2e/, niet onder e2e-productie/.
  for (const project of list().config.projects) assert.equal(project.testDir, fileURLToPath(at("e2e")));
  assert.doesNotMatch(scripts["test:e2e"] ?? "", /productie|--config/);
  assert.doesNotMatch(scripts["test:e2e:rooktest"] ?? "", /productie|--config/);
});

test("V83: zonder E2E_PRODUCTION_URL serveert de productiecontrole public/ zelf onder /daily-murdoku/, op een eigen poort, en test ze daar", () => {
  const { config } = listProductie({});
  assert.equal(config.webServer?.command, "npm run serve");
  assert.equal(config.webServer?.url, "http://127.0.0.1:4174/daily-murdoku/");
  assert.ok(config.filteredProjects, "de lijst van Playwright noemt de instellingen van de projecten niet meer");
  for (const project of config.filteredProjects) {
    assert.equal(project.use.baseURL, "http://127.0.0.1:4174/daily-murdoku/", project.name);
    assert.equal(project.use.trace, "off", project.name);
  }
  // De server krijgt de submap en de poort mee, en hergebruikt nooit een server die er al draait.
  const code = readProductieConfig();
  assert.match(code, /env:\s*\{\s*PORT:\s*String\(PRODUCTION_LOCAL_PORT\),\s*BASE_PATH:\s*PRODUCTION_BASE_PATH\s*\}/);
  assert.match(code, /reuseExistingServer:\s*false/);
});

test("V83: met E2E_PRODUCTION_URL start de productiecontrole geen server en test ze die URL, zonder trace en zonder geheim in de uitvoer (V69)", () => {
  const secret = "verzonnen-geheim-productie-0123";
  const report = listWith(readProductieConfig(), process.env, () =>
    startList({ E2E_PRODUCTION_URL: PRODUCTION_URL, VERCEL_AUTOMATION_BYPASS_SECRET: secret }, run, [`--config=${PRODUCTIE_CONFIG}`]),
  PRODUCTIE_DIR, PRODUCTIE_CONFIG);
  assert.deepEqual(report.errors, []);
  assert.equal(report.config.webServer, null);
  assert.ok(report.config.filteredProjects);
  for (const project of report.config.filteredProjects) {
    assert.equal(project.use.baseURL, PRODUCTION_URL, project.name);
    assert.equal(project.use.trace, "off", project.name);
  }
  assert.ok(!JSON.stringify(report).includes(secret));
});

test("V83: een onbruikbare E2E_PRODUCTION_URL stopt de productiecontrole vóór de eerste test, met een melding die de variabele noemt en niet de waarde", () => {
  assertListIsSafe(readProductieConfig(), process.env, PRODUCTIE_DIR, PRODUCTIE_CONFIG);
  for (const url of ["", "http://voorbeeld.test/daily-murdoku/", "https://x:wachtwoord-9@voorbeeld.test/daily-murdoku/", "https://voorbeeld.test/daily-murdoku/?q=query-9", "https://voorbeeld.test/daily-murdoku/#fragment-9", "https://voorbeeld.test/daily-murdoku"]) {
    const result = startList({ E2E_PRODUCTION_URL: url }, run, [`--config=${PRODUCTIE_CONFIG}`]);
    assert.equal(result.signal, null);
    assert.notEqual(result.status, 0, `Playwright start met E2E_PRODUCTION_URL=${url}`);
    const output = result.stdout + result.stderr;
    assert.match(output, /E2E_PRODUCTION_URL/);
    for (const part of ["wachtwoord-9", "query-9", "fragment-9", "voorbeeld.test"]) assert.ok(!output.includes(part), `de melding noemt de waarde: ${part}`);
    assert.doesNotMatch(result.stdout, /"suites": \[\s*\{/, "Playwright heeft toch tests geladen");
  }
});

test("V83: geen test van de productiecontrole opent een pad dat met / begint: alles is relatief aan de basis-URL onder de submap", () => {
  const files = e2eFiles(PRODUCTIE_DIR);
  assert.ok(files.some((file) => file.endsWith(".spec.ts")), "e2e-productie/ heeft geen spec");
  for (const file of files) {
    const source = readFileSync(at(file), "utf8");
    assert.doesNotMatch(source, /\b(goto|get|head|fetch|waitForURL|toHaveURL)\(\s*["'`]\//, `${file} opent een absoluut pad`);
    assert.doesNotMatch(source, /new URL\(\s*["'`]\//, `${file} maakt een absoluut pad`);
    // Niet de helpers van de volledige suite: die gebruiken absolute paden (testPuzzleUrl) en de toegang tot de preview.
    assert.doesNotMatch(source, /from "\.\.\/e2e\/(fixtures|testpuzzels)\.js"/, file);
  }
});

test("V83: de productiecontrole stuurt nooit een geheim of header van Vercel mee: geen bypass-header, geen route en geen extra headers (V69)", () => {
  for (const file of [...e2eFiles(PRODUCTIE_DIR), PRODUCTIE_CONFIG, "src/e2e-production-target.ts"]) {
    const code = readFileSync(at(file), "utf8")
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
      .join("\n");
    assert.doesNotMatch(code, /VERCEL_AUTOMATION_BYPASS_SECRET|e2eTarget|extraHTTPHeaders|setExtraHTTPHeaders|\.route\(|httpCredentials/, file);
    // x-vercel-… mag alleen voorkomen in de controle die zulke headers juist weigert.
    if (!file.endsWith(".spec.ts") && !file.endsWith("bewaking.ts")) assert.doesNotMatch(code, /x-vercel/i, file);
  }
});

test("ALG: de productiecontrole schrijft geen rapport naar een bestand en neemt geen trace, video of schermafbeelding op (V69)", () => {
  const config = readProductieConfig();
  const code = config
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
    .join("\n");
  assert.doesNotMatch(code, /["'](html|blob|json|junit)["']/);
  assert.deepEqual(settings(config, "trace"), ['"off"']);
  assert.deepEqual(settings(config, "video"), []);
  assert.deepEqual(settings(config, "screenshot"), []);
});
