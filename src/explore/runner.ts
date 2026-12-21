import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { claudeArgs, MODEL, mcpServerConfig, playwrightMcpConfig, previewTarget } from "./command.js";
import { GOALS } from "./goals.js";
import { containsSecret, type GoalRun, judge, redact, renderReport, secretValues } from "./report.js";
import { stepScreenshotFile, stepScreenshotName } from "./step-screenshots.js";
import { parseStream, type Session } from "./stream.js";

/*
 * De runner van de exploratieve E2E (story F9, spec §7, besluit V75): voor elk doel een eigen
 * sessie van Claude Code met Playwright-MCP, na elkaar. Een doel dat mislukt of vastloopt, stopt
 * het volgende niet.
 *
 * In de uitvoermap (het artefact):
 * - report.md: het rapport (report.ts); hetzelfde komt in de samenvatting van de run;
 * - <doel>.jsonl en <doel>.stderr.txt: de ruwe stroom en de foutuitvoer van Claude Code;
 * - <doel>/: de screenshots en de snapshots van Playwright-MCP (die map is ook de werkmap van
 *   de sessie); in <doel>/stappen/ de screenshot na elke stap die de pagina kan veranderen, met
 *   het nummer van de stap in het rapport (step-screenshots.ts).
 * Alles wat de runner schrijft, gaat eerst door `redact`; staat er toch een geheim in de
 * uitvoer, dan is dat een probleem en is het doel niet gehaald. De configuratie van Claude Code
 * en Playwright-MCP staat in een aparte map, nooit in het artefact; ze bevat geen geheim.
 *
 * De runner eindigt met code 0 als elk doel gehaald is, anders met 1. Met GITHUB_OUTPUT schrijft
 * hij de nummers van de doelen die niet gehaald zijn naar `goals_not_reached`, voor het issue.
 */

export interface ExploreOptions {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly claudeBin: string;
  readonly mcpBin: string;
  /** Het gebouwde init-page.js, dat Playwright-MCP per pagina laadt. */
  readonly initPage: string;
  /** Het gebouwde mcp-proxy.js, het tussenstuk dat na elke stap een screenshot maakt. */
  readonly mcpProxy: string;
  readonly outDir: string;
  readonly configDir: string;
  readonly goalTimeoutMs: number;
}

interface SessionOutput {
  stdout: string;
  stderr: string;
  problems: string[];
}

/** Zo lang wacht de runner na het stoppen van claude nog op de rest van zijn uitvoer. */
const CLOSE_GRACE_MS = 2_000;
/** Zo lang krijgt een sessie na SIGTERM om te stoppen, daarna volgt SIGKILL. */
const KILL_GRACE_MS = 5_000;

/**
 * Draait één sessie en stopt hem na `timeoutMs`. Een programma dat niet start, geeft een probleem, geen fout.
 *
 * De sessie krijgt een eigen procesgroep (`detached`): Claude Code start Playwright-MCP en die
 * Chromium. Bij de tijdgrens, en als de runner zelf wordt gestopt, stopt de runner de hele groep.
 * De tijdgrens geldt voor het stoppen van claude zelf, niet voor het sluiten van zijn uitvoer:
 * houdt een kleinkind de uitvoer open, dan wacht de runner na het stoppen van claude nog even op
 * de rest van de uitvoer, en stopt hij daarna de groep.
 */
function runSession(bin: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<SessionOutput> {
  return new Promise((resolve) => {
    const problems: string[] = [];
    let stdout = "";
    let stderr = "";
    const child = spawn(bin, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    const killGroup = (signal: NodeJS.Signals): void => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, signal);
      } catch {
        // De groep bestaat niet meer.
      }
    };
    const onSignal = (signal: NodeJS.Signals): void => {
      // De runner wordt zelf gestopt: eerst de sessie, dan de runner zoals het signaal bedoelt.
      killGroup("SIGKILL");
      process.kill(process.pid, signal);
    };
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);

    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      problems.push(`time-out na ${Math.round(timeoutMs / 60_000) || 1} minuten: de sessie is gestopt`);
      killGroup("SIGTERM");
      setTimeout(() => killGroup("SIGKILL"), KILL_GRACE_MS).unref();
    }, timeoutMs);
    let grace: NodeJS.Timeout | undefined;
    let exit: { code: number | null; signal: NodeJS.Signals | null } | undefined;
    let done = false;

    const finish = (): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(grace);
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      // Wat van de sessie nog draait (Playwright-MCP, Chromium), stopt hier.
      killGroup("SIGKILL");
      const { code, signal } = exit ?? { code: null, signal: null };
      if (code !== null && code !== 0) problems.push(`claude eindigde met code ${code}`);
      else if (signal !== null && problems.length === 0) problems.push(`claude is gestopt met ${signal}`);
      resolve({ stdout, stderr, problems });
    };

    child.on("error", (error: NodeJS.ErrnoException) => {
      problems.push(`claude kon niet starten (${error.code ?? "onbekende fout"})`);
    });
    child.on("exit", (code, signal) => {
      exit = { code, signal };
      clearTimeout(timer);
      grace = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        finish();
      }, CLOSE_GRACE_MS);
    });
    child.on("close", (code, signal) => {
      exit ??= { code, signal };
      finish();
    });
  });
}

/** De bestanden in een map en haar submappen, als pad ten opzichte van die map. */
const filesIn = (dir: string, pattern: RegExp): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => pattern.test(file) && statSync(join(dir, file)).isFile())
    .map((file) => file.split(sep).join("/"))
    .sort();

/** Hernoemt de screenshots na de stappen naar het nummer van de stap: stapnummer → pad in de map van het doel. */
function numberStepScreenshots(dir: string, session: Session): Record<number, string> {
  const numbered: Record<number, string> = {};
  for (const entry of session.entries) {
    if (entry.kind !== "step") continue;
    const file = stepScreenshotFile(entry.step.id);
    if (file === undefined || !existsSync(join(dir, file))) continue;
    const name = stepScreenshotName(entry.step.number);
    if (existsSync(join(dir, name))) continue;
    renameSync(join(dir, file), join(dir, name));
    numbered[entry.step.number] = name;
  }
  return numbered;
}

/** De screenshots die het tussenstuk als te laat meldde (mcp-proxy.ts, `--te-laat`); geen bestand is geen. */
function lateScreenshots(path: string): Set<string> {
  if (!existsSync(path)) return new Set();
  return new Set(readFileSync(path, "utf8").split("\n").filter((line) => line !== ""));
}

/**
 * De omgeving van een sessie: die van de runner, met de URL van de preview en zonder
 * `ANTHROPIC_API_KEY`. Die sleutel zou voorgaan op het abonnement (CLAUDE_CODE_OAUTH_TOKEN of de
 * eigen login), en dan liep de sessie via API-facturering (besluit V75).
 */
function sessionEnv(env: ExploreOptions["env"], baseUrl: string): NodeJS.ProcessEnv {
  const { ANTHROPIC_API_KEY: _apiKey, ...rest } = env;
  return { ...rest, EXPLORE_BASE_URL: baseUrl };
}

export async function runExplore(options: ExploreOptions): Promise<{ exitCode: number; report: string; runs: GoalRun[] }> {
  const { env } = options;
  const target = previewTarget(env.EXPLORE_BASE_URL ?? "", env.VERCEL_AUTOMATION_BYPASS_SECRET);
  const secrets = secretValues(env);
  mkdirSync(options.outDir, { recursive: true });
  mkdirSync(options.configDir, { recursive: true });

  const runs: GoalRun[] = [];
  for (const goal of GOALS) {
    const dir = join(options.outDir, goal.id);
    mkdirSync(dir, { recursive: true });
    const playwrightConfig = join(options.configDir, `${goal.id}-playwright-mcp.json`);
    const mcpConfig = join(options.configDir, `${goal.id}-mcp.json`);
    const lateLog = join(options.configDir, `${goal.id}-te-laat.txt`);
    rmSync(lateLog, { force: true });
    writeFileSync(playwrightConfig, JSON.stringify(playwrightMcpConfig({ origin: target.origin, outputDir: dir, initPage: options.initPage }), null, 2));
    writeFileSync(
      mcpConfig,
      JSON.stringify(mcpServerConfig({ node: process.execPath, proxy: options.mcpProxy, mcpBin: options.mcpBin, playwrightConfig, lateLog }), null, 2),
    );

    const started = Date.now();
    const output = await runSession(options.claudeBin, claudeArgs(goal, target.baseUrl, mcpConfig), dir, sessionEnv(env, target.baseUrl), options.goalTimeoutMs);
    const durationMs = Date.now() - started;

    // Alles wat de sessie schreef, zonder geheimen; een gevonden geheim is een probleem.
    const problems = [...output.problems];
    const pages: string[] = [];
    let leaked = containsSecret(output.stdout, secrets) || containsSecret(output.stderr, secrets);
    for (const file of filesIn(dir, /\.(ya?ml|md|txt|log|json)$/i)) {
      const path = join(dir, file);
      const text = readFileSync(path, "utf8");
      if (containsSecret(text, secrets)) {
        leaked = true;
        writeFileSync(path, redact(text, secrets));
      }
      if (/\.ya?ml$/i.test(file)) pages.push(redact(text, secrets));
    }
    if (leaked) problems.push("er stond een geheim in de uitvoer van de sessie (weggelakt met ***)");
    const stream = redact(output.stdout, secrets);
    writeFileSync(join(options.outDir, `${goal.id}.jsonl`), stream);
    writeFileSync(join(options.outDir, `${goal.id}.stderr.txt`), redact(output.stderr, secrets));

    const session = parseStream(stream);
    const late = lateScreenshots(lateLog);
    const lateStepScreenshots = session.entries.flatMap((entry) => (entry.kind === "step" && late.has(stepScreenshotFile(entry.step.id) ?? "") ? [entry.step.number] : []));
    const stepScreenshots = numberStepScreenshots(dir, session);
    const fromSteps = new Set(Object.values(stepScreenshots));
    runs.push({
      goal,
      session,
      verdict: judge(goal, session, pages, problems),
      dir: goal.id,
      screenshots: filesIn(dir, /\.(png|jpe?g)$/i).filter((file) => !fromSteps.has(file)),
      stepScreenshots,
      lateStepScreenshots: lateStepScreenshots.filter((number) => stepScreenshots[number] !== undefined),
      durationMs,
    });
  }

  const report = redact(renderReport({ baseUrl: target.baseUrl, commit: env.GITHUB_SHA, model: MODEL }, runs), secrets);
  writeFileSync(join(options.outDir, "report.md"), report);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${report}\n`);
  const notReached = runs.filter((run) => !run.verdict.reached).map((run) => run.goal.number);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `goals_not_reached=${notReached.join(",")}\n`);
  return { exitCode: notReached.length === 0 ? 0 : 1, report, runs };
}
