import { test as base } from "@playwright/test";
import { e2eTarget, withRetries } from "../src/e2e-target.js";

/*
 * De `test` van alle E2E-specs. Tegen de preview-deploy op Vercel, in CI alleen de rooktest
 * (spec §7, rij "E2E"; besluiten V69 en V82), krijgt elk verzoek naar de herkomst van de preview de bypass-header voor de
 * Vercel-login en `x-vercel-skip-toolbar: 1` mee. Lokaal doet dit niets.
 */
export const target = e2eTarget(process.env);

export const test = base.extend<{ previewAccess: undefined }>({
  previewAccess: [
    async ({ context }, use) => {
      if (target.external) {
        // Alleen verzoeken naar de herkomst van de preview. Playwright haalt zo'n verzoek zelf
        // op en volgt daarbij geen redirect (maxRedirects: 0): een redirect gaat terug naar
        // de browser, en het verzoek dat daarop volgt krijgt de headers alleen als het weer
        // naar de preview gaat. Met route.continue() zouden de headers met elke redirect
        // meegaan, ook naar een andere herkomst.
        await context.route(
          (url) => target.headersFor(url.href) !== undefined,
          async (route) => {
            const request = route.request();
            try {
              // Mislukt het ophalen op het netwerk, dan opnieuw: één weggevallen verzoek voor een
              // module zou de browsercode van de pagina tegenhouden, en dan doet een klik niets
              // (zo faalde e2e/kiezen-plaatsen.spec.ts eens met een lege statusregio).
              const response = await withRetries(() =>
                route.fetch({
                  headers: { ...request.headers(), ...target.headersFor(request.url()) },
                  maxRedirects: 0,
                }),
              );
              await route.fulfill({ response });
            } catch {
              // De fout zelf gaat niet door: de melding van Playwright somt de headers van het
              // verzoek op, dus ook het geheim. Het afgebroken verzoek laat de test falen.
              await route.abort().catch(() => undefined);
            }
          },
        );
      }
      await use(undefined);
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
export type { Page } from "@playwright/test";
