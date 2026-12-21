import { fileURLToPath } from "node:url";
import { runExplore } from "./runner.js";

/*
 * De exploratieve E2E (story F9, spec §7, besluit V75): `npm run explore`. In de pipeline is dat
 * de job `explore`, alleen bij een push naar main, tegen de preview-deploy van die commit.
 *
 * Omgeving:
 * - EXPLORE_BASE_URL: de preview-deploy (of lokaal http://127.0.0.1:<poort>/);
 * - VERCEL_AUTOMATION_BYPASS_SECRET: het geheim voor de Vercel-login (lokaal niet nodig);
 * - CLAUDE_CODE_OAUTH_TOKEN: het abonnementstoken van Claude Code (lokaal: je eigen login); een
 *   ANTHROPIC_API_KEY geeft de runner niet door, ook lokaal niet (geen API-facturering);
 * - EXPLORE_CLAUDE_BIN en EXPLORE_MCP_BIN: de programma's `claude` en `playwright-mcp`;
 * - EXPLORE_OUT_DIR: de uitvoermap (het artefact); EXPLORE_CONFIG_DIR: de configuratie, erbuiten;
 * - EXPLORE_GOAL_TIMEOUT_MINUTES: tijdgrens per doel, standaard 15.
 */
const env = process.env;

function required(name: string): string {
  const value = env[name];
  if (value === undefined || value.trim() === "") throw new Error(`${name} ontbreekt.`);
  return value;
}

try {
  const minutes = Number(env.EXPLORE_GOAL_TIMEOUT_MINUTES ?? "15");
  if (!Number.isFinite(minutes) || minutes <= 0) throw new Error("EXPLORE_GOAL_TIMEOUT_MINUTES is geen positief getal.");
  const outcome = await runExplore({
    env,
    claudeBin: env.EXPLORE_CLAUDE_BIN ?? "claude",
    mcpBin: required("EXPLORE_MCP_BIN"),
    initPage: fileURLToPath(new URL("./init-page.js", import.meta.url)),
    mcpProxy: fileURLToPath(new URL("./mcp-proxy.js", import.meta.url)),
    outDir: required("EXPLORE_OUT_DIR"),
    configDir: required("EXPLORE_CONFIG_DIR"),
    goalTimeoutMs: minutes * 60_000,
  });
  for (const run of outcome.runs) {
    console.log(`Doel ${run.goal.number} (${run.goal.title}): ${run.verdict.reached ? "doel gehaald" : "doel niet gehaald"}`);
  }
  process.exitCode = outcome.exitCode;
} catch (error) {
  console.error(`De exploratieve E2E is mislukt: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
