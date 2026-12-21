import { e2eTarget } from "../e2e-target.js";

/*
 * Toegang van Playwright-MCP tot de preview achter de Vercel-login (story F9, besluit V75).
 * Playwright-MCP laadt dit bestand voor elke nieuwe pagina (`browser.initPage` in zijn
 * configuratie, command.ts) en roept de standaardexport aan met `{ page }`.
 *
 * Net als bij de gescripte E2E (e2e/fixtures.ts, V69) krijgt alleen een verzoek naar de
 * herkomst van de preview de bypass-header en `x-vercel-skip-toolbar: 1`, en volgt het ophalen
 * geen redirect. Daarom geen `extraHTTPHeaders`: die gaan naar elke herkomst, ook na een
 * redirect. Het geheim komt uit de omgeving van de MCP-server (die erft hem van Claude Code) en
 * staat in geen bestand. Een route van de pagina gaat voor de routes van de context waarmee
 * Playwright-MCP andere herkomsten blokkeert (`network.allowedOrigins`).
 *
 * Dit bestand gebruikt Playwright niet zelf: de pagina is een kleine interface, zodat
 * `npm test` het zonder browser kan testen.
 */

interface RoutableRoute {
  request(): { url(): string; headers(): Record<string, string> };
  fetch(options: { headers: Record<string, string>; maxRedirects: number }): Promise<unknown>;
  fulfill(options: { response: never }): Promise<void>;
  abort(): Promise<void>;
}

export interface RoutablePage {
  route(matcher: (url: URL) => boolean, handler: (route: RoutableRoute) => Promise<void>): Promise<unknown>;
}

/** Registreert de toegang op de pagina. Zonder URL of zonder geheim (lokaal) doet hij niets. */
export async function installPreviewAccess(page: RoutablePage, env: Readonly<Record<string, string | undefined>>): Promise<void> {
  const base = env.EXPLORE_BASE_URL;
  const secret = env.VERCEL_AUTOMATION_BYPASS_SECRET;
  if (base === undefined || secret === undefined || secret.trim() === "") return;
  const target = e2eTarget({ E2E_BASE_URL: base, VERCEL_AUTOMATION_BYPASS_SECRET: secret });
  await page.route(
    (url) => target.headersFor(url.href) !== undefined,
    async (route) => {
      const request = route.request();
      try {
        const response = await route.fetch({ headers: { ...request.headers(), ...target.headersFor(request.url()) }, maxRedirects: 0 });
        await route.fulfill({ response: response as never });
      } catch {
        // De fout zelf gaat niet door: een melding van Playwright kan de headers noemen, dus ook het geheim.
        await route.abort().catch(() => undefined);
      }
    },
  );
}

export default async function initPage({ page }: { page: RoutablePage }): Promise<void> {
  await installPreviewAccess(page, process.env);
}
