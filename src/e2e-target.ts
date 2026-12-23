/*
 * Waar de E2E-tests tegen draaien (spec §7, rij "E2E"; UI-BUILD; besluiten V69 en V82).
 *
 * - Zonder `E2E_BASE_URL`: tegen de preview-build in public/, lokaal geserveerd. Zo draait de
 *   volledige suite, lokaal en in CI.
 * - Met `E2E_BASE_URL`: tegen die URL, in CI de preview-deploy op Vercel (alleen de rooktest). Die staat achter
 *   de Vercel-login; de tests komen erlangs met "Protection Bypass for Automation". Het
 *   geheim daarvoor staat in `VERCEL_AUTOMATION_BYPASS_SECRET` en gaat alleen als header
 *   mee, alleen naar de herkomst van de preview, en nooit in een URL.
 *
 * Dit bestand gebruikt Playwright niet, zodat `npm test` het kan testen.
 */

/** De poort van de lokale server (`npm run serve`) tijdens de E2E-tests. */
export const LOCAL_PORT = 4173;

/**
 * De Vercel Toolbar: alleen `https://vercel.live` en zijn subdomeinen tellen als verzoeken
 * van de toolbar (besluit V71; smal gehouden, besluit van de product owner bij issue #81).
 */
const TOOLBAR_HOST = "vercel.live";

export interface E2eTarget {
  /** De basis-URL voor Playwright. */
  readonly baseURL: string;
  /** `true` bij een externe basis-URL (de preview-deploy), `false` bij de lokale server. */
  readonly external: boolean;
  /**
   * De headers die een verzoek naar `url` extra meekrijgt, of `undefined` als het verzoek
   * ongemoeid blijft. Alleen de herkomst van een externe basis-URL krijgt headers.
   */
  headersFor(url: string): Record<string, string> | undefined;
  /**
   * Is `url` een verzoek van de Vercel Toolbar? Die verzoeken zijn alleen op een
   * preview-deploy toegestaan (UI-FONTS, besluit V71); lokaal is het antwoord altijd nee.
   * Dit is de enige plek die toolbarverzoeken herkent.
   */
  isToolbarRequest(url: string): boolean;
}

function parse(url: string): URL | undefined {
  return URL.canParse(url) ? new URL(url) : undefined;
}

const LOCAL: E2eTarget = {
  baseURL: `http://127.0.0.1:${LOCAL_PORT}/`,
  external: false,
  headersFor: () => undefined,
  isToolbarRequest: () => false,
};

/**
 * Bepaalt het doel uit de omgeving. Geeft een fout bij een externe basis-URL die niet
 * bruikbaar is of waar het geheim bij ontbreekt. Een foutmelding noemt alleen de naam van
 * de variabele, nooit een waarde.
 */
export function e2eTarget(env: Readonly<Record<string, string | undefined>>): E2eTarget {
  const given = env.E2E_BASE_URL;
  if (given === undefined) return LOCAL;

  const base = parse(given.trim());
  const usable =
    base !== undefined &&
    (base.protocol === "https:" || base.protocol === "http:") &&
    base.username === "" &&
    base.password === "" &&
    base.search === "" &&
    base.hash === "";
  if (!usable) {
    throw new Error(
      "E2E_BASE_URL is geen bruikbare basis-URL: verwacht een http(s)-URL zonder inloggegevens, query of fragment. " +
        "Laat de variabele weg om lokaal tegen public/ te testen.",
    );
  }

  const secret = env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (secret === undefined || secret.trim() === "") {
    throw new Error(
      "VERCEL_AUTOMATION_BYPASS_SECRET ontbreekt: zonder dit geheim komen de E2E-tests niet langs de Vercel-login van E2E_BASE_URL.",
    );
  }

  return {
    baseURL: base.href,
    external: true,
    // Het geheim staat alleen in deze functie, niet als eigenschap van het doel.
    headersFor: (url) =>
      parse(url)?.origin === base.origin
        ? { "x-vercel-protection-bypass": secret, "x-vercel-skip-toolbar": "1" }
        : undefined,
    isToolbarRequest: (url) => {
      const request = parse(url);
      if (request?.protocol !== "https:" || request.port !== "") return false;
      return request.hostname === TOOLBAR_HOST || request.hostname.endsWith(`.${TOOLBAR_HOST}`);
    },
  };
}

/**
 * Zo vaak probeert de E2E een verzoek naar de preview-deploy hoogstens (`withRetries`). Een
 * verzoek dat op het netwerk mislukt (geen antwoord, verbinding verbroken), zou anders de
 * browsercode van een pagina kunnen tegenhouden: dan doet een klik niets, en faalt een test
 * met een melding die niets met de site te maken heeft.
 */
export const FETCH_ATTEMPTS = 3;

/**
 * Voert `attempt` uit tot het lukt, hoogstens `FETCH_ATTEMPTS` keer, en geeft de fout van de
 * laatste poging als het nooit lukt. Alleen een gegooide fout telt als mislukt: een antwoord
 * van de site, ook een foutstatus, is een antwoord.
 */
export async function withRetries<T>(attempt: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries += 1) {
    try {
      return await attempt();
    } catch (error) {
      if (tries >= FETCH_ATTEMPTS) throw error;
    }
  }
}
