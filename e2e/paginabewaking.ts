import type { Page } from "./fixtures.js";

/*
 * De bewaking van de rooktest (spec §7, rij "E2E"; besluit V82; UI-FONTS, besluit V71): wat er
 * tijdens het laden van een pagina misgaat. Een fout in de pagina (`pageerror`), een antwoord
 * met status 400 of hoger, en een verzoek naar een andere herkomst dan de geteste site. Alleen
 * de Vercel Toolbar mag buiten die regels vallen, en alleen op een preview-deploy: dat beslist
 * `isToolbarRequest` (src/e2e-target.ts). Dat de bewaking zulke fouten echt ziet, bewijst
 * e2e/paginabewaking.spec.ts.
 */

export interface PageWatch {
  /** Wat er tot nu toe misging, in de volgorde waarin het gebeurde. */
  problems(): string[];
}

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
  return { problems: () => [...problems] };
}
