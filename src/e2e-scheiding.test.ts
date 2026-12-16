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
function assertListIsSafe(config: string, env: NodeJS.ProcessEnv): void {
  assert.equal(
    env[NESTED],
    undefined,
    `${NESTED} staat in de omgeving: Playwright heeft dit testbestand zelf geladen en mag niet opnieuw starten`,
  );
  assert.deepEqual(
    settings(config, "testDir"),
    ['"e2e"'],
    `${CONFIG} moet precies één keer testDir: "e2e" hebben, anders laadt Playwright de unit-tests`,
  );
  assert.deepEqual(
    settings(config, "testMatch"),
    ['"**/*.spec.ts"'],
    `${CONFIG} moet precies één keer testMatch: "**/*.spec.ts" hebben, anders laadt Playwright ook *.test.ts`,
  );
}

interface Listing {
  errors: unknown[];
  config: { rootDir: string; projects: { name: string; testDir: string }[] };
  suites: { file: string; specs: { title: string; file: string; tests: { projectName: string }[] }[] }[];
}

/** De uitvoer van `playwright test --list`. `start` wordt alleen aangeroepen als dat veilig is. */
function listWith(config: string, env: NodeJS.ProcessEnv, start: () => RunResult): Listing {
  assertListIsSafe(config, env);
  const result = start();
  assert.equal(result.signal, null, `playwright test --list is afgebroken met ${result.signal}`);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Listing;
}

/** De uitvoer van `playwright test --list`, één keer opgehaald: elke start kost een Node-proces. */
let listing: Listing | undefined;
function list(): Listing {
  listing ??= listWith(readConfig(), process.env, () =>
    run("node_modules/.bin/playwright", ["test", "--list", "--reporter=json"], { env: { ...process.env, [NESTED]: "1" } }),
  );
  return listing;
}

/** Een testnaam begint met het regel-ID dat hij bewijst, of met ALG (CLAUDE.md). */
const TEST_NAME = /^(ALG|[A-Z]+(-[A-Z0-9]+)+):/;

/** Alle bestanden onder e2e/, als pad vanaf de root. */
function e2eFiles(): string[] {
  return readdirSync(at("e2e/"), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file))
    .map((file) => `e2e/${file}`)
    .sort();
}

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
  // Wat build, start en main nodig hebben staat direct onder dist/.
  for (const file of ["build-site.js", "index.js", "serve-site.js", "local-server.js"]) {
    assert.ok(existsSync(at(`dist/${file}`)), `dist/${file} ontbreekt`);
  }
  assert.equal(scripts.build, "tsc && node dist/build-site.js");
  assert.equal(scripts.serve, "node dist/serve-site.js");
  assert.equal(scripts.start, "node dist/index.js");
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

test("ALG: een gestart proces dat blijft hangen wordt na de tijdgrens afgebroken", () => {
  // Zonder tijdgrens stopt dit proces uit zichzelf na 5 seconden, met status 0.
  const result = run(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], { timeoutMs: 300 });
  assert.equal(result.signal, "SIGKILL");
  assert.equal(result.status, null);

  // Een afgebroken `playwright test --list` is een fout, geen lege lijst.
  const killed: RunResult = { status: null, signal: "SIGKILL", stdout: "", stderr: "" };
  assert.throws(() => listWith(readConfig(), {}, () => killed), /afgebroken/);
});

test("ALG: Playwright vindt alleen de specs onder e2e/, elk in precies de twee projecten van de viewports", () => {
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
  const specs = report.suites.flatMap((suite) => suite.specs);
  assert.ok(specs.length >= 1, "Playwright vindt geen enkele test");
  for (const spec of specs) {
    assert.deepEqual(spec.tests.map((t) => t.projectName).sort(), ["chromium-1280x800", "chromium-390x844"], spec.title);
  }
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

test("ALG: de typecheck dekt de E2E-bestanden en de configuratie van Playwright", () => {
  assert.match(scripts.typecheck ?? "", /tsc --noEmit/);
  assert.match(scripts.typecheck ?? "", /tsc -p tsconfig\.e2e\.json/);
  const result = run("node_modules/.bin/tsc", ["-p", "tsconfig.e2e.json", "--listFiles"]);
  assert.equal(result.status, 0, result.stdout);
  const listed = result.stdout.split("\n").map((line) => line.trim());
  for (const file of [...e2eFiles(), "playwright.config.ts"]) {
    const absolute = fileURLToPath(at(file));
    assert.ok(listed.includes(absolute), `de typecheck van E2E neemt ${file} niet mee`);
  }
  // De tweede configuratie schrijft niets weg.
  assert.match(readFileSync(at("tsconfig.e2e.json"), "utf8"), /"noEmit":\s*true/);
});

test("ALG: de lint dekt de E2E-bestanden en de configuratie van Playwright en laat waarschuwingen falen", () => {
  const lint = scripts.lint ?? "";
  assert.match(lint, /^biome lint\b/);
  assert.match(lint, /--error-on-warnings/);
  const targets = lint.split(/\s+/).filter((part) => !part.startsWith("-") && part !== "biome" && part !== "lint");
  for (const file of [...e2eFiles(), "playwright.config.ts", "src/local-server.ts"]) {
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
  assert.deepEqual(viewports, ["390x844", "1280x800"]);
  // Een E2E draait tegen de lokale server, nooit tegen een Vercel-URL (V42).
  assert.doesNotMatch(config, /vercel\.app/i);
  assert.match(config, /baseURL/);
});
