import type { Page } from "./fixtures.js";

/*
 * De bewaking van de rooktest (spec §7, rij "E2E"; besluit V82; UI-FONTS, besluit V71): wat er
 * tijdens het laden van een pagina misgaat. Een fout in de pagina (`pageerror`), een antwoord
 * met status 400 of hoger, een verzoek dat mislukt zonder antwoord (`requestfailed`, zoals een
 * netwerkfout) en een verzoek naar een andere herkomst dan de geteste site. Alleen
 * de Vercel Toolbar mag buiten die regels vallen, en alleen op een preview-deploy: dat beslist
 * `isToolbarRequest` (src/e2e-target.ts). Dat de bewaking zulke fouten echt ziet, bewijst
 * e2e/paginabewaking.spec.ts.
 */

export interface PageWatch {
  /** Wat er tot nu toe misging, in de volgorde waarin het gebeurde. */
  problems(): string[];
}

/** De reden waarmee Chromium een verzoek afbreekt, bijvoorbeeld omdat de pagina weggaat. */
const ABORTED = "net::ERR_ABORTED";

function sameOrigin(url: string, origin: string): boolean {
  return URL.canParse(url) && new URL(url).origin === origin;
}

/** Begint met bewaken; roep dit aan vóór de pagina laadt. */
export function watchPage(page: Page, origin: string, isToolbarRequest: (url: string) => boolean): PageWatch {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("request", (request) => {
    const url = request.url();
    if (!sameOrigin(url, origin) && !isToolbarRequest(url)) problems.push(`andere herkomst: ${url}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && !isToolbarRequest(response.url())) problems.push(`status ${response.status()}: ${response.url()}`);
  });
  page.on("requestfailed", (request) => {
    const url = request.url();
    const reason = request.failure()?.errorText ?? "onbekend";
    // Een verzoek dat nog liep toen de pagina wegging (navigatie), breekt Chromium af met
    // net::ERR_ABORTED: geen fout van de deploy.
    if (reason !== ABORTED && !isToolbarRequest(url)) problems.push(`verzoek mislukt (${reason}): ${url}`);
  });
  return { problems: () => [...problems] };
}
