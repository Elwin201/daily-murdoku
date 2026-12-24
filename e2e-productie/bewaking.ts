import type { Page } from "@playwright/test";
import { type PageWatch, watchPage } from "../e2e/paginabewaking.js";

/*
 * De bewaking van de productiecontrole (spec §7, rij "Productiecontrole"; UI-FONTS; besluiten
 * V71 en V83): dezelfde bewaking als de rooktest (e2e/paginabewaking.ts), maar zonder
 * uitzondering voor de Vercel Toolbar: op productie geldt UI-FONTS zonder uitzondering. Daarnaast
 * is elk verzoek met een header van Vercel (`x-vercel-…`, zoals de bypass-header) een probleem:
 * de productiecontrole stuurt nooit een geheim mee (V69).
 */
export function watchProductionPage(page: Page, origin: string): PageWatch {
  const watch = watchPage(page, origin, () => false);
  const headers: string[] = [];
  page.on("request", (request) => {
    for (const name of Object.keys(request.headers())) {
      if (/^x-vercel-/i.test(name)) headers.push(`header ${name}: ${request.url()}`);
    }
  });
  return { problems: () => [...watch.problems(), ...headers] };
}
