/*
 * Waar de productiecontrole tegen draait (spec §7, rij "Productiecontrole"; UI-BUILD; besluit
 * V83).
 *
 * - Met `E2E_PRODUCTION_URL`: tegen die URL. In CI is dat de URL die de deploy naar GitHub
 *   Pages teruggeeft, direct na die deploy.
 * - Zonder `E2E_PRODUCTION_URL`: tegen een productiebuild in public/, lokaal geserveerd onder
 *   de submap /daily-murdoku/, zoals productie op GitHub Pages.
 *
 * Productie staat niet achter een login. De productiecontrole leest daarom geen geheim en
 * stuurt geen enkele extra header mee; dit doel heeft er ook geen. Dit bestand gebruikt
 * Playwright niet, zodat `npm test` het kan testen.
 */

/** De poort van de lokale server tijdens de productiecontrole; niet die van de volledige suite (4173). */
export const PRODUCTION_LOCAL_PORT = 4174;

/** De submap waaronder de lokale server de productiebuild serveert, zoals op GitHub Pages. */
export const PRODUCTION_BASE_PATH = "/daily-murdoku/";

export interface ProductionTarget {
  /** De basis-URL voor Playwright; eindigt altijd op "/". */
  readonly baseURL: string;
  /** `true` bij `E2E_PRODUCTION_URL`, `false` bij de lokale server. */
  readonly external: boolean;
}

/**
 * Bepaalt het doel uit de omgeving. Geeft een fout bij een `E2E_PRODUCTION_URL` die geen
 * https-URL is, inloggegevens, een query of een fragment heeft, of een pad dat niet op "/"
 * eindigt. De foutmelding noemt alleen de naam van de variabele, nooit de waarde.
 */
export function productionTarget(env: Readonly<Record<string, string | undefined>>): ProductionTarget {
  const given = env.E2E_PRODUCTION_URL;
  if (given === undefined) {
    return { baseURL: `http://127.0.0.1:${PRODUCTION_LOCAL_PORT}${PRODUCTION_BASE_PATH}`, external: false };
  }
  const base = URL.canParse(given) ? new URL(given) : undefined;
  const usable =
    base !== undefined &&
    base.protocol === "https:" &&
    base.username === "" &&
    base.password === "" &&
    !given.includes("?") &&
    !given.includes("#") &&
    base.pathname.endsWith("/");
  if (!usable) {
    throw new Error(
      "E2E_PRODUCTION_URL is geen bruikbare productie-URL: verwacht een https-URL zonder inloggegevens, query of fragment, met een pad dat op \"/\" eindigt. " +
        "Laat de variabele weg om lokaal tegen een productiebuild in public/ te testen.",
    );
  }
  return { baseURL: base.href, external: true };
}
