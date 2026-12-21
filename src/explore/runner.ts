import { spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { claudeArgs, MODEL, mcpServerConfig, playwrightMcpConfig, previewTarget } from "./command.js";
import { GOALS } from "./goals.js";
import { containsSecret, type GoalRun, judge, redact, renderReport, secretValues } from "./report.js";
import { parseStream } from "./stream.js";

/*
 * De runner van de exploratieve E2E (story F9, spec §7, besluit V75): voor elk doel een eigen
 * sessie van Claude Code met Playwright-MCP, na elkaar. Een doel dat mislukt of vastloopt, stopt
 * het volgende niet.
 *
 * In de uitvoermap (het artefact):
 * - report.md: het rapport (report.ts); hetzelfde komt in de samenvatting van de run;
 * - <doel>.jsonl en <doel>.stderr.txt: de ruwe stroom en de foutuitvoer van Claude Code;
 * - <doel>/: de screenshots en de snapshots van Playwright-MCP (die map is ook de werkmap van
 *   de sessie).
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
  readonly outDir: string;
  readonly configDir: string;
  readonly goalTimeoutMs: number;
}

interface SessionOutput {
  stdout: string;
  stderr: string;
  problems: string[];
}

/** Draait één sessie en stopt hem na `timeoutMs`. Een programma dat niet start, geeft een probleem, geen fout. */
function runSession(bin: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<SessionOutput> {
  return new Promise((resolve) => {
    const problems: string[] = [];
    let stdout = "";
    let stderr = "";
    const child = spawn(bin, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      problems.push(`time-out na ${Math.round(timeoutMs / 60_000) || 1} minuten: de sessie is gestopt`);
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5_000).unref();
    }, timeoutMs);
    child.on("error", (error: NodeJS.ErrnoException) => {
      problems.push(`claude kon niet starten (${error.code ?? "onbekende fout"})`);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code !== null && code !== 0) problems.push(`claude eindigde met code ${code}`);
      else if (signal !== null && problems.length === 0) problems.push(`claude is gestopt met ${signal}`);
      resolve({ stdout, stderr, problems });
    });
  });
}

const filesIn = (dir: string, pattern: RegExp): string[] => readdirSync(dir).filter((file) => pattern.test(file)).sort();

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
    writeFileSync(playwrightConfig, JSON.stringify(playwrightMcpConfig({ origin: target.origin, outputDir: dir, initPage: options.initPage }), null, 2));
    writeFileSync(mcpConfig, JSON.stringify(mcpServerConfig(options.mcpBin, playwrightConfig), null, 2));

    const started = Date.now();
    const output = await runSession(
      options.claudeBin,
      claudeArgs(goal, target.baseUrl, mcpConfig),
      dir,
      { ...env, EXPLORE_BASE_URL: target.baseUrl },
      options.goalTimeoutMs,
    );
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
    runs.push({
      goal,
      session,
      verdict: judge(goal, session, pages, problems),
      dir: goal.id,
      screenshots: filesIn(dir, /\.(png|jpe?g)$/i),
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
