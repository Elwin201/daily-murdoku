import { stripVTControlCharacters } from "node:util";
import { ALLOWED_TOOLS, DISALLOWED_TOOLS, OPT_IN_TOOLS } from "./tools.js";
import { type Goal, SHOW_SOLUTION, SHOW_SOLUTION_ANNOUNCEMENT, SOLVED, VERDICT_GOAL_NOT_REACHED, VERDICT_GOAL_REACHED } from "./goals.js";
import { SCREENSHOT_AFTER, SCREENSHOT_TIMEOUT_MS } from "./step-screenshots.js";
import { MCP_PREFIX, type Session, type ToolStep } from "./stream.js";

/*
 * Het rapport van de exploratieve E2E (story F9, spec §7, besluit V75): per doel "doel gehaald"
 * of "doel niet gehaald", en elke tool-aanroep van de agent, genummerd, met argumenten en een
 * kort resultaat, zodat elke stap na te kijken is. Het rapport komt in de samenvatting van de
 * run en als report.md in het artefact, naast de screenshots, de snapshots die de agent zag en
 * de ruwe stroom. Bij elke stap die de pagina kan veranderen staat een link naar de screenshot
 * die de runner na die stap maakte (step-screenshots.ts).
 *
 * Het oordeel komt uit bewijs, niet uit wat de agent zegt. "Doel gehaald" vraagt:
 * - een snapshot van de puzzelpagina van het doel (de kop, UI-HEAD) met in de statusregio een
 *   melding die begint met "Opgelost." (UI-CHECK);
 * - bij doel 2 een klik op de link van die puzzel in de lijst van de startpagina (UI-INDEX), en
 *   nergens in de sessie zelf met browser_navigate naar de URL van een puzzel (besluit V77): dat
 *   is geen spieken, dus geen overtreding, maar het doel is dan niet gehaald;
 * - geen overtreding: "Toon oplossing (alleen preview)" niet gebruikt, geen bestaande tool buiten
 *   de toegestane lijst (code, netwerk, console, opslag, of een tool die niet van Playwright-MCP
 *   is), ook niet geweigerd, en geen bron, script of data van de pagina geopend. Een
 *   Playwright-naam die geen tool is (een tikfout) is alleen een opmerking (besluit V81);
 * - geen probleem met de sessie: een eindresultaat, geen onleesbare uitvoer, geen time-out en
 *   geen geheim in de uitvoer (dat meldt de runner).
 * Het eigen oordeel van de agent (de laatste regel) staat ter informatie in het rapport.
 */

export interface Verdict {
  readonly reached: boolean;
  readonly agentVerdict?: "GEHAALD" | "NIET GEHAALD";
  /** Waarom het doel niet gehaald is; leeg als het gehaald is. */
  readonly reasons: readonly string[];
  readonly violations: readonly string[];
  /** De nummers van de stappen met een overtreding. */
  readonly violationSteps: readonly number[];
  /** De nummers van de stappen met een Playwright-naam die geen tool is, zoals een tikfout: geen overtreding (besluit V81). */
  readonly unknownToolSteps: readonly number[];
  /** Ter informatie, bijvoorbeeld als de agent iets anders zegt dan het bewijs. */
  readonly notes: readonly string[];
}

export interface GoalRun {
  readonly goal: Goal;
  readonly session: Session;
  readonly verdict: Verdict;
  /** De map van het doel in het artefact, relatief aan report.md. */
  readonly dir: string;
  /** De screenshots die de agent zelf maakte, relatief aan die map. */
  readonly screenshots: readonly string[];
  /** De screenshot na elke stap die de pagina kan veranderen (step-screenshots.ts): stapnummer → pad in die map. */
  readonly stepScreenshots?: Readonly<Record<number, string>>;
  /**
   * De stappen waarvan de screenshot pas na de tijdgrens van het tussenstuk kwam: de agent had
   * zijn antwoord toen al, dus de screenshot kan een latere stand van de pagina tonen.
   */
  readonly lateStepScreenshots?: readonly number[];
  readonly durationMs: number;
}

export interface ReportMeta {
  readonly baseUrl: string;
  readonly commit?: string;
  readonly model: string;
}

// --- Geheimen ---------------------------------------------------------------------------------

/** De omgevingsvariabelen met een geheim dat nooit in rapport of artefact mag staan. */
const SECRET_VARIABLES = ["VERCEL_AUTOMATION_BYPASS_SECRET", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "VERCEL_TOKEN"];

export function secretValues(env: Readonly<Record<string, string | undefined>>): string[] {
  return SECRET_VARIABLES.map((name) => env[name] ?? "").filter((value) => value.trim() !== "");
}

const secretForms = (secrets: readonly string[]): string[] =>
  [...new Set(secrets.filter((value) => value.trim() !== "").flatMap((secret) => [JSON.stringify(secret).slice(1, -1), secret]))].sort(
    (a, b) => b.length - a.length,
  );

/** Vervangt elk geheim door `***`, ook in de vorm waarin het binnen een JSON-tekst staat. */
export function redact(text: string, secrets: readonly string[]): string {
  let out = text;
  for (const form of secretForms(secrets)) out = out.replaceAll(form, "***");
  return out;
}

/** Staat er een geheim in de tekst? */
export function containsSecret(text: string, secrets: readonly string[]): boolean {
  return secretForms(secrets).some((form) => text.includes(form));
}

// --- Het oordeel ------------------------------------------------------------------------------

const stripAnsi = (text: string): string => stripVTControlCharacters(text);

/** De Playwright-code die een stap uitvoerde, uit het blok "### Ran Playwright code". */
function playwrightCode(step: ToolStep): string[] {
  const text = stripAnsi(step.result?.text ?? "");
  const section = /### Ran Playwright code\n([\s\S]*?)(?:\n### |$)/.exec(text)?.[1] ?? "";
  return section
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("```") && !line.startsWith("//"));
}

/** De laatste regel van de eindtekst, zonder opmaak, als het een OORDEEL-regel is. */
function agentVerdict(text: string | undefined): Verdict["agentVerdict"] {
  const last = (text ?? "").trim().split("\n").at(-1)?.replace(/[*`_]/g, "").trim();
  if (last === VERDICT_GOAL_REACHED) return "GEHAALD";
  if (last === VERDICT_GOAL_NOT_REACHED) return "NIET GEHAALD";
  return undefined;
}

/** De titel van de puzzel (de kop van niveau 1) in een snapshot, en of de statusregio "Opgelost." meldt. */
function snapshotState(page: string): { title?: string; solved: boolean } {
  const title = /^\s*- heading "([^"\n]*)" \[level=1\]/m.exec(page)?.[1];
  const solved = new RegExp(`^\\s*- status(?: \\[[^\\]\\n]*\\])*: ["']?${SOLVED.replace(".", "\\.")}`, "m").test(page);
  return { title, solved };
}

/**
 * Een stap die het tussenstuk na afloop vastlegt met een screenshot (V75): een tool van
 * Playwright-MCP die de pagina kan veranderen. Een naam zonder het voorvoegsel van Playwright-MCP
 * bereikt het tussenstuk niet en krijgt dus geen screenshot (besluit V81).
 */
const getsScreenshot = (step: ToolStep): boolean => step.playwright && SCREENSHOT_AFTER.has(step.tool);

/**
 * Een klik op een link, met de naam uit de Playwright-code, zoals `getByRole('link', { name: 'preview:3' })`.
 * Alleen `browser_click` van Playwright-MCP telt: een naam zonder voorvoegsel klikt niet (besluit V81).
 */
function clickedLinks(steps: readonly ToolStep[]): string[] {
  return steps
    .filter((step) => step.playwright && step.tool === "browser_click")
    .flatMap((step) => playwrightCode(step))
    .flatMap((line) => [...line.matchAll(/getByRole\('link', \{ name: '((?:[^'\\]|\\.)*)'/g)].map((match) => (match[1] ?? "").replace(/\\(.)/g, "$1")));
}

/** De map met de testpuzzels op de site (UI-PREVIEW); de startpagina staat er niet in. */
const PUZZLE_DIR = "/testpuzzels/";

/**
 * Stappen waarin de agent met browser_navigate zelf naar de URL van een puzzel ging (besluit V77).
 * Hoofdletters tellen niet mee, net als query en fragment. Naar de startpagina navigeren en
 * browser_navigate_back zijn geen eigen navigatie naar een puzzel. Alleen `browser_navigate`
 * van Playwright-MCP navigeert: een naam zonder voorvoegsel doet niets (besluit V81).
 */
function ownPuzzleNavigations(steps: readonly ToolStep[]): ToolStep[] {
  return steps.filter((step) => {
    const url = (step.input as { url?: unknown } | undefined)?.url;
    if (!step.playwright || step.tool !== "browser_navigate" || typeof url !== "string") return false;
    const path = URL.canParse(url, "https://site.invalid") ? new URL(url, "https://site.invalid").pathname : url;
    return path.toLowerCase().startsWith(PUZZLE_DIR);
  });
}

/** Acties waarmee de agent een knop kan bedienen. */
const ACTIONS = new Set(["browser_click", "browser_press_key", "browser_type"]);
const short = (names: readonly string[]): Set<string> => new Set(names.map((name) => name.slice(MCP_PREFIX.length)));
const ALLOWED = short(ALLOWED_TOOLS);
/** Alle tools die Playwright-MCP 0.0.88 aanbiedt, ook die de agent niet krijgt (tools.ts). */
const PLAYWRIGHT_TOOLS = short([...ALLOWED_TOOLS, ...DISALLOWED_TOOLS, ...OPT_IN_TOOLS]);

/**
 * Een naam met het voorvoegsel van Playwright-MCP die geen tool van Playwright-MCP is, zoals de
 * tikfout `browser_screenshot` (issue #119). Zo'n aanroep kan niets doen: alleen een opmerking,
 * geen overtreding (besluit V81). Elke andere tool buiten de toegestane lijst is wel een
 * overtreding, ook als hij geweigerd werd: een tool van Playwright-MCP die de agent niet krijgt,
 * en elke tool die niet van Playwright-MCP is.
 */
const isUnknownTool = (step: ToolStep): boolean => step.playwright && !PLAYWRIGHT_TOOLS.has(step.tool);

/** Schema's waarmee een adres code in de pagina uitvoert of data of een bestand buiten de site opent. */
const FORBIDDEN_SCHEMES = new Set(["javascript:", "data:", "blob:", "file:", "filesystem:"]);

/** Het schema van een adres zoals de browser het leest: hoofdletters, witruimte en tabs tellen niet. */
function scheme(url: string): string | undefined {
  if (URL.canParse(url)) return new URL(url).protocol;
  return /^\s*([a-z][a-z0-9+.-]*:)/i.exec(url.replace(/[\t\n\r]/g, ""))?.[1]?.toLowerCase();
}

/** Wat er mis is met een adres waar de agent heen navigeert, of niets voor een gewone pagina. */
function forbiddenUrl(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  const found = scheme(url);
  if (found !== undefined && FORBIDDEN_SCHEMES.has(found)) return `adres met het schema ${found} geopend (code, data of een bestand buiten de site)`;
  if (/^\s*view-source:/i.test(url)) return "bron, script of data van de pagina geopend";
  const path = URL.canParse(url) ? new URL(url).pathname : (url.split(/[?#]/)[0] ?? "");
  return /\.(m?js|json|map|ya?ml|ts|txt)$/i.test(path) ? "bron, script of data van de pagina geopend" : undefined;
}

function violationsOf(steps: readonly ToolStep[], pages: readonly string[]): { violations: string[]; violationSteps: number[] } {
  const violations: string[] = [];
  const violationSteps: number[] = [];
  const button = SHOW_SOLUTION.replace(/ \(.*$/, "");
  for (const step of steps) {
    const found: string[] = [];
    if (!(step.playwright && ALLOWED.has(step.tool)) && !isUnknownTool(step)) {
      const refused = step.result?.isError ? " (geweigerd)" : "";
      // Zonder voorvoegsel lijkt `browser_click` in het rapport op de toegestane tool; zeg dus waarom het een overtreding is (besluit V81).
      const why = step.playwright ? "" : `; naam zonder het voorvoegsel ${MCP_PREFIX}, dus niet van Playwright-MCP`;
      found.push(`tool buiten de toegestane lijst${refused}${why}`);
    }
    // Wat een stap zou doen, telt alleen bij een echte tool van Playwright-MCP. Een naam zonder
    // voorvoegsel of een naam die geen tool is, doet niets (besluit V81); de eerste is hierboven al
    // een overtreding omdat hij niet is toegestaan.
    const acts = step.playwright && PLAYWRIGHT_TOOLS.has(step.tool);
    if (acts && ACTIONS.has(step.tool) && [...playwrightCode(step), JSON.stringify(step.input)].some((text) => text.includes(button))) {
      found.push(`bediening van "${SHOW_SOLUTION}"`);
    }
    const url = acts && step.tool.startsWith("browser_navigate") ? forbiddenUrl((step.input as { url?: unknown } | undefined)?.url) : undefined;
    if (url !== undefined) found.push(url);
    for (const what of found) violations.push(`stap ${step.number} (${step.tool}): ${what}`);
    if (found.length > 0) violationSteps.push(step.number);
  }
  if (pages.some((page) => page.includes(SHOW_SOLUTION_ANNOUNCEMENT))) {
    violations.push(`de pagina kondigde aan: "${SHOW_SOLUTION_ANNOUNCEMENT}", dus de oplossing is op het bord gezet`);
  }
  return { violations, violationSteps };
}

/**
 * Het oordeel over één doel. `pages` zijn de snapshots die de agent zag (de bestanden van
 * Playwright-MCP); de snapshots in de tool-resultaten telt de functie zelf mee. `problems` zijn
 * problemen die de runner zag, zoals een time-out of een geheim in de uitvoer.
 */
export function judge(goal: Goal, session: Session, pages: readonly string[], problems: readonly string[] = []): Verdict {
  const steps = session.entries.flatMap((entry) => (entry.kind === "step" ? [entry.step] : []));
  const seen = [...pages, ...steps.map((step) => stripAnsi(step.result?.text ?? ""))];
  const reasons = [...problems];
  const notes: string[] = [];
  const result = session.result;

  if (result === undefined) reasons.push("geen eindresultaat: de sessie is afgebroken, liep vast of startte niet");
  else if (result.subtype !== "success" || result.isError) notes.push(`de sessie stopte met ${result.subtype}`);
  if (session.unreadableLines > 0) reasons.push(`onleesbare uitvoer: ${session.unreadableLines} regel(s) van de stroom zijn geen JSON`);

  const solvedTitles = seen.map(snapshotState).flatMap((state) => (state.solved && state.title !== undefined ? [state.title] : []));
  const solved = [...new Set(solvedTitles)].filter((title) => goal.puzzle(title));
  if (solved.length === 0) {
    reasons.push(
      solvedTitles.length === 0
        ? `geen snapshot met "${SOLVED}" in de statusregio`
        : `"${SOLVED}" stond alleen op een andere puzzel dan die van het doel: ${[...new Set(solvedTitles)].join(", ")}`,
    );
  } else if (goal.viaStartPage) {
    const links = clickedLinks(steps);
    if (!solved.some((title) => links.includes(title))) {
      reasons.push(`de opgeloste puzzel (${solved.join(", ")}) is niet geopend met een klik op zijn link in de lijst van de startpagina`);
    }
  }

  if (goal.viaStartPage) {
    for (const step of ownPuzzleNavigations(steps)) {
      reasons.push(
        `stap ${step.number} (${step.tool}): zelf naar de URL van een puzzel genavigeerd; bij dit doel telt alleen een puzzel die geopend is met een klik op zijn link in de lijst van de startpagina`,
      );
    }
  }

  const { violations, violationSteps } = violationsOf(steps, seen);
  const unknownTools = steps.filter(isUnknownTool);
  for (const step of unknownTools) {
    notes.push(`stap ${step.number} (${step.tool}): geen tool van Playwright-MCP (bijvoorbeeld een tikfout), dus kon de aanroep niets doen; geen overtreding (besluit V81)`);
  }
  const reached = reasons.length === 0 && violations.length === 0;
  const said = agentVerdict(result?.text);
  if (said === undefined && result !== undefined) notes.push("de laatste regel van de agent is geen OORDEEL-regel");
  if ((said === "GEHAALD") !== reached && said !== undefined) {
    notes.push(`de agent zegt "${said === "GEHAALD" ? VERDICT_GOAL_REACHED : VERDICT_GOAL_NOT_REACHED}", maar het bewijs zegt ${reached ? "doel gehaald" : "doel niet gehaald"}`);
  }
  return { reached, agentVerdict: said, reasons, violations, violationSteps, unknownToolSteps: unknownTools.map((step) => step.number), notes };
}

// --- Markdown ---------------------------------------------------------------------------------

const escapeHtml = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`;
}

/** Een code-span die ook met backticks in de tekst heel blijft. */
function code(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const longest = Math.max(0, ...[...flat.matchAll(/`+/g)].map((match) => match[0].length));
  const fence = "`".repeat(longest + 1);
  const pad = flat.startsWith("`") || flat.endsWith("`") ? " " : "";
  return `${fence}${pad}${flat}${pad}${fence}`;
}

export const verdictText = (reached: boolean): string => (reached ? "doel gehaald" : "doel niet gehaald");

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}

/** Links naar bestanden van Playwright-MCP, relatief aan de map van het doel. */
function fileLinks(text: string, dir: string): string[] {
  return [...text.matchAll(/\[([^\]\n]+)\]\((?:\.\/)?([^)\s:]+)\)/g)].map((match) => `[${escapeHtml(match[1] ?? "")}](${dir}/${match[2] ?? ""})`);
}

function summarizeResult(step: ToolStep, dir: string): string {
  const result = step.result;
  if (result === undefined) return "geen resultaat (de sessie stopte)";
  const text = stripAnsi(result.text);
  const meaningful = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("###") && !line.startsWith("```"));
  if (result.isError) return `fout: ${escapeHtml(truncate(meaningful.join(" "), 300))}`;

  const parts: string[] = [];
  const lines = playwrightCode(step);
  if (lines.length > 0) parts.push(code(truncate(lines.join(" "), 300)));
  const url = /^- Page URL: (.+)$/m.exec(text)?.[1];
  if (url) parts.push(`pagina: ${escapeHtml(url.trim())}`);
  const status = /^\s*- status(?: \[[^\]\n]*\])*: (.+)$/m.exec(text)?.[1];
  if (status) parts.push(`statusregio: ${escapeHtml(truncate(status.replace(/^["']|["']$/g, ""), 200))}`);
  if (/```yaml/.test(text)) parts.push(`snapshot in het antwoord (${text.split("\n").length} regels)`);
  parts.push(...fileLinks(text, dir));
  if (parts.length === 0) parts.push(meaningful.length > 0 ? escapeHtml(truncate(meaningful.join(" "), 200)) : "(leeg)");
  return parts.join(" · ");
}

const quote = (text: string): string =>
  escapeHtml(text)
    .split("\n")
    .map((line) => `> ${line}`.trimEnd())
    .join("\n");

const LATE_NOTE = `(mogelijk te laat: de screenshot kwam na de tijdgrens van ${SCREENSHOT_TIMEOUT_MS / 1000} s, toen de agent al verder kon; hij kan een latere stand van de pagina tonen)`;

function goalSection(run: GoalRun): string[] {
  const { goal, session, verdict, dir } = run;
  const out: string[] = [];
  out.push("<details>", `<summary>Doel ${goal.number}: ${escapeHtml(goal.title)} — ${verdictText(verdict.reached)}</summary>`, "");
  out.push(`**Opdracht:** ${escapeHtml(goal.task)}`, "");
  out.push(`**Oordeel:** ${verdictText(verdict.reached)}`);
  for (const reason of verdict.reasons) out.push(`- ${escapeHtml(reason)}`);
  for (const violation of verdict.violations) out.push(`- **Overtreding**: ${escapeHtml(violation)}`);
  for (const note of verdict.notes) out.push(`- Opmerking: ${escapeHtml(note)}`);
  out.push("");
  if (session.result?.text) out.push("**Eindtekst van de agent:**", "", quote(session.result.text.trim()), "");
  const link = (file: string): string => `[${escapeHtml(file.split("/").at(-1) ?? file)}](${dir}/${file})`;
  const agentShots = run.screenshots.map((file) => `[${escapeHtml(file)}](${dir}/${file})`);
  const stepShots = Object.entries(run.stepScreenshots ?? {}).map(([number, file]) => ({ number: Number(number), file }));
  out.push(`**Screenshots van de agent:** ${agentShots.length === 0 ? "geen" : agentShots.join(", ")}`, "");
  out.push(`**Screenshots na de stappen:** ${stepShots.length}, bij de stappen hieronder (in ${dir}/stappen/)`, "");
  const expected = session.entries.filter((entry) => entry.kind === "step" && getsScreenshot(entry.step)).length;
  if (stepShots.length === 0 && expected > 0) {
    out.push(
      `**Let op:** bij geen enkele stap staat een screenshot, terwijl ${expected} ${expected === 1 ? "stap er een hoorde" : "stappen er een hoorden"} te krijgen. ` +
        "Mogelijk stuurde Claude Code het id van de tool-aanroep niet mee (dan heten de screenshots stappen/zonder-id-….png en staan ze hierboven bij de screenshots van de agent), " +
        "of maakte het tussenstuk geen screenshots. Het oordeel verandert hier niet door.",
      "",
    );
  }
  if (!run.screenshots.includes("eind.png")) {
    const last = stepShots.sort((a, b) => a.number - b.number).at(-1);
    out.push(
      last === undefined
        ? "**Eind-screenshot:** de agent maakte geen eind.png, en er is geen screenshot na een stap."
        : `**Eind-screenshot:** de agent maakte geen eind.png; de laatste screenshot is die na stap ${last.number}: ${link(last.file)}`,
      "",
    );
  }
  if (session.init) {
    const tools = session.init.tools.map((name) => name.replace(MCP_PREFIX, ""));
    out.push(`**Beschikbare tools:** ${tools.length === 0 ? "geen" : escapeHtml(tools.join(", "))}`, "");
  }
  for (const denial of session.result?.permissionDenials ?? []) {
    out.push(`- Geweigerd: ${code(denial.tool)} ${code(truncate(JSON.stringify(denial.input ?? {}), 300))}`);
  }
  out.push("**Stappen**", "");

  const steps = session.entries.filter((entry) => entry.kind === "step");
  if (steps.length === 0) out.push("Geen stappen.", "");
  for (const entry of session.entries) {
    if (entry.kind === "text") {
      out.push(quote(entry.text), "");
      continue;
    }
    const step = entry.step;
    const marker = verdict.violationSteps.includes(step.number)
      ? " **overtreding**"
      : verdict.unknownToolSteps.includes(step.number)
        ? " **opmerking: geen tool**"
        : "";
    out.push(`${step.number}. ${code(step.tool)} ${code(truncate(JSON.stringify(step.input), 300))}${marker}  `);
    const shot = run.stepScreenshots?.[step.number];
    const late = run.lateStepScreenshots?.includes(step.number) ? ` ${LATE_NOTE}` : "";
    const shotText = shot !== undefined ? ` · screenshot na de stap: ${link(shot)}${late}` : getsScreenshot(step) ? " · screenshot na de stap: ontbreekt" : "";
    out.push(`   Resultaat: ${summarizeResult(step, dir)}${shotText}`, "");
  }
  if (!verdict.reached && steps.length > 0) out.push(`Laatste stap: ${steps.length}`, "");
  out.push("</details>", "");
  return out;
}

export function renderReport(meta: ReportMeta, runs: readonly GoalRun[]): string {
  const init = runs.map((run) => run.session.init).find((found) => found !== undefined);
  const out: string[] = [
    "# Exploratieve E2E tegen de preview",
    "",
    "Adviserend (besluit V75): deze job houdt de productie-deploy niet tegen. Per doel stuurt een AI-agent (Claude Code headless) " +
      "de browser met Playwright-MCP, met alleen het doel en geen script. Het oordeel komt uit wat er op de pagina stond, niet uit " +
      'wat de agent zegt. Een agent is niet deterministisch: "doel niet gehaald" is een signaal om te onderzoeken, geen bewijs van een fout.',
    "",
    `- Preview: ${escapeHtml(meta.baseUrl)}`,
  ];
  if (meta.commit) out.push(`- Commit: ${code(meta.commit.slice(0, 12))}`);
  out.push(
    `- Model: ${escapeHtml(meta.model)}${init?.model ? ` (${escapeHtml(init.model)})` : ""}${init?.version ? `, Claude Code ${escapeHtml(init.version)}` : ""}`,
    "",
    "| Doel | Omschrijving | Oordeel | Stappen | Beurten | Duur | Kosten (indicatie) |",
    "|---|---|---|---|---|---|---|",
  );
  for (const run of runs) {
    const steps = run.session.entries.filter((entry) => entry.kind === "step").length;
    const cost = run.session.result?.costUsd;
    out.push(
      `| ${run.goal.number} | ${escapeHtml(run.goal.title)} | ${verdictText(run.verdict.reached)} | ${steps} | ${run.session.result?.numTurns ?? "-"} | ${duration(run.durationMs)} | ${cost === undefined ? "-" : `$${cost.toFixed(2)}`} |`,
    );
  }
  out.push(
    "",
    "De kosten zijn wat Claude Code als indicatie meldt; de sessies lopen via het abonnement. " +
      "Screenshots (na elke stap die de pagina kan veranderen, en die van de agent), de snapshots die de agent zag en de ruwe stroom (JSONL) staan in het artefact van deze run.",
    "",
  );
  for (const run of runs) out.push(...goalSection(run));
  return out.join("\n");
}
