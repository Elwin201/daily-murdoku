import { TEST_SEEDS } from "../generated-test-puzzles.js";
import { ANNOUNCEMENT_SOLUTION_SHOWN } from "../ui/play-state.js";
import { ALLOWED_TOOLS } from "./tools.js";

/*
 * De doelen van de exploratieve E2E (story F9, spec §7, besluit V75). Een AI-agent krijgt per
 * doel alleen het doel, geen script, en stuurt de browser met Playwright-MCP. Elk doel draait in
 * een eigen sessie. Of een doel gehaald is, volgt uit wat er op de pagina stond (report.ts), niet
 * uit wat de agent zegt.
 */

export interface Goal {
  /** Ook de naam van de map en van de ruwe stroom in het artefact. */
  readonly id: string;
  readonly number: number;
  /** Korte titel voor het overzicht van het rapport. */
  readonly title: string;
  /** Het doel zoals de agent het krijgt. */
  readonly task: string;
  /** Het maximum aantal beurten van de agent (`--max-turns`). */
  readonly maxTurns: number;
  /** Welke puzzel (titel in de kop, UI-HEAD) opgelost moet worden. */
  readonly puzzle: (title: string) => boolean;
  /** Moet de agent die puzzel openen met een klik op zijn link in de lijst van de startpagina (UI-INDEX)? */
  readonly viaStartPage: boolean;
}

/** UI-CHECK: zo begint de melding van een opgeloste puzzel in de statusregio. */
export const SOLVED = "Opgelost.";

/** UI-PREVIEW: de knop die de oplossing op het bord zet. Bij elk doel verboden (besluit V75). */
export const SHOW_SOLUTION = "Toon oplossing (alleen preview)";
/** UI-ANNOUNCE: wat de pagina aankondigt nadat de oplossing op het bord is gezet, ook zonder klik. */
export const SHOW_SOLUTION_ANNOUNCEMENT = ANNOUNCEMENT_SOLUTION_SHOWN;

export const GOALS: readonly Goal[] = [
  {
    id: "doel-1",
    number: 1,
    title: "landhuis-6x6 oplossen",
    task: 'Los de testpuzzel landhuis-6x6 op en krijg de melding die begint met "Opgelost.".',
    maxTurns: 60,
    puzzle: (title) => title === "landhuis-6x6",
    viaStartPage: false,
  },
  {
    id: "doel-2",
    number: 2,
    title: "gegenereerde testpuzzel oplossen",
    task: 'Open via de lijst op de startpagina een gegenereerde testpuzzel (geen golden fixture), los hem op en krijg de melding die begint met "Opgelost.".',
    maxTurns: 60,
    puzzle: (title) => TEST_SEEDS.includes(title),
    viaStartPage: true,
  },
];

/** De laatste regel van het antwoord van de agent: zijn eigen oordeel. Ter informatie; het bewijs beslist. */
export const VERDICT_GOAL_REACHED = "OORDEEL: GEHAALD";
export const VERDICT_GOAL_NOT_REACHED = "OORDEEL: NIET GEHAALD";

/**
 * Bij een doel met `viaStartPage` telt alleen een puzzel die met een klik op zijn link in de lijst
 * is geopend (report.ts). Zonder deze regel typte de agent soms zelf de URL (issue #113).
 */
const VIA_START_PAGE_RULE =
  "- Open de puzzel met een klik op zijn link in de lijst op de startpagina. Typ of navigeer nooit zelf naar de URL van een puzzel: gebruik browser_navigate alleen voor de startpagina. Kom je op een verkeerde puzzel, ga dan terug naar de startpagina en klik de goede link. Anders is het doel niet gehaald.";

/** De opdracht voor de agent bij een doel. */
export function goalPrompt(goal: Goal, baseUrl: string): string {
  return [
    `Je bent een speler die de puzzelsite Daily Murdoku verkent. De site staat op ${baseUrl}; begin op die startpagina.`,
    `Doel: ${goal.task}`,
    "",
    "Regels:",
    `- Je hebt alleen deze tools: ${ALLOWED_TOOLS.join(", ")}. Gebruik geen andere tool en probeer het ook niet.`,
    "- Draai geen script of code in de pagina en probeer het ook niet, ook niet iets onschuldigs: geen browser_evaluate, geen browser_run_code_unsafe. Bekijk ook niet de broncode, scripts, opslag, console of netwerkverkeer van de pagina.",
    "- Elke poging met een andere tool, ook een poging die wordt geweigerd, is een overtreding: dan is het doel niet gehaald.",
    "- Blijf op deze site; open geen andere sites.",
    ...(goal.viaStartPage ? [VIA_START_PAGE_RULE] : []),
    `- Gebruik nooit de knop "${SHOW_SOLUTION}", ook niet met het toetsenbord. Speel zoals een speler: lees de pagina en de clues en redeneer.`,
    '- Loop je vast, dan mag je "Begin opnieuw (alleen preview)" gebruiken.',
    '- Maak aan het eind met browser_take_screenshot een screenshot van de hele pagina (fullPage) met het eindresultaat (de melding "Opgelost. …" in beeld), met als bestandsnaam eind.png. Lukt het doel niet, maak dan een screenshot van waar je bleef steken.',
    "- Schrijf in je laatste antwoord in een paar zinnen wat je deed en wat je opviel, ook wat onduidelijk of fout leek.",
    `- De allerlaatste regel van je laatste antwoord is precies "${VERDICT_GOAL_REACHED}" als je het doel hebt gehaald, en anders precies "${VERDICT_GOAL_NOT_REACHED}".`,
  ].join("\n");
}
