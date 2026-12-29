import { MEDIUM_PREVIEW_SEEDS, TEST_SEEDS } from "../src/generated-test-puzzles.js";
import { parsePuzzle, type Puzzle } from "../src/model/puzzle.js";
import { prepareHint } from "../src/ui/hint-choice.js";
import { askHint, initialPlayState } from "../src/ui/play-state.js";
import { expect, test, type Page } from "./fixtures.js";
import { GOLDEN_NAMES, testPuzzleUrl, testSeedUrl } from "./testpuzzels.js";

/*
 * UI-HINT, "Rekentijd" en "Niveaus" (besluit V87): de pagina bereidt de hint voor zodra de browser
 * niets te doen heeft, of bij de eerste klik (play-session.ts). Wanneer die voorbereiding gebeurt
 * is een bouwkeuze; wat de speler ziet mag er niet van afhangen. Deze tests laten de klikken op
 * "Geef een hint" vóór, tijdens en na de voorbereiding vallen, snel achter elkaar komen, en meten de
 * eerste klik op een pagina die zich nog niet heeft voorbereid.
 */

const HINT = "Geef een hint";
const CHECK = "Controleer oplossing";
const CLEAR = "Wis het bord";

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

function status(page: Page) {
  return page.getByRole("status");
}

/** De puzzel op de pagina van een testpuzzel, zoals de build hem er zet. */
async function puzzleOn(page: Page): Promise<Puzzle> {
  const parsed = parsePuzzle((await page.locator("#puzzle-data").textContent()) ?? "");
  if (!parsed.ok) throw new Error("de puzzel op de pagina is niet in te lezen");
  return parsed.value;
}

/** De meldingen na `clicks` klikken op "Geef een hint" op een leeg bord, volgens de speltoestand: de verwachting. */
function expectedMessages(puzzle: Puzzle, clicks: number): string[] {
  const source = prepareHint(puzzle);
  const messages: string[] = [];
  let state = initialPlayState();
  for (let click = 0; click < clicks; click++) {
    state = askHint(puzzle, state, source);
    messages.push(state.message ?? "");
  }
  return messages;
}

/**
 * Zet `requestIdleCallback` vervangen door een versie die niets uitvoert tot de test erom vraagt
 * (`runIdle`): de pagina heeft zich dan niet voorbereid, en de test beslist wanneer dat gebeurt. Met
 * `withoutIdle` bestaat de functie niet, zoals in een browser zonder `requestIdleCallback`.
 */
async function holdIdleWork(page: Page, withoutIdle = false): Promise<void> {
  await page.addInitScript((without) => {
    const queue: Array<() => void> = [];
    const target = window as unknown as { requestIdleCallback?: unknown; runIdle: () => number };
    if (without) {
      delete target.requestIdleCallback;
    } else {
      target.requestIdleCallback = (callback: IdleRequestCallback): number => {
        queue.push(() => callback({ didTimeout: false, timeRemaining: () => 50 }));
        return queue.length;
      };
    }
    target.runIdle = (): number => queue.splice(0).map((run) => run()).length;
  }, withoutIdle);
}

async function runIdle(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { runIdle: () => number }).runIdle());
}

const SUBJECTS = [
  ["landhuis-6x6", testPuzzleUrl("landhuis-6x6"), 5],
  ["feest-6x6", testPuzzleUrl("feest-6x6"), 5],
  ["villa-6x6 (gemiddeld)", testPuzzleUrl("villa-6x6"), 5],
  ["preview:gemiddeld:3", testSeedUrl("preview:gemiddeld:3"), 5],
] as const;

/** Elke volgorde van klikken en voorbereiden: de klikken geven daarna steeds dezelfde meldingen. */
const ORDERS: ReadonlyArray<readonly ("klik" | "voorbereiding")[]> = [
  ["klik", "voorbereiding", "klik", "klik", "klik", "klik"],
  ["voorbereiding", "klik", "klik", "klik", "klik", "klik"],
  ["klik", "klik", "voorbereiding", "klik", "klik", "klik"],
  ["klik", "klik", "klik", "klik", "klik", "voorbereiding"],
  ["voorbereiding", "voorbereiding", "klik", "klik", "klik", "klik", "klik"],
];

for (const [name, url, clicks] of SUBJECTS) {
  test(`UI-HINT: ${name}: de klikken op "Geef een hint" geven dezelfde meldingen als de voorbereiding vóór, tijdens of na een klik komt, in dezelfde taak van de browser (niveaus, rekentijd)`, async ({ page }) => {
    await holdIdleWork(page);
    await page.goto(url);
    const expected = expectedMessages(await puzzleOn(page), clicks);
    for (const order of ORDERS) {
      await page.reload();
      const seen = await page.evaluate((steps) => {
        const hint = document.querySelector<HTMLButtonElement>(".give-hint");
        const run = (window as unknown as { runIdle: () => number }).runIdle;
        const messages: string[] = [];
        for (const step of steps) {
          if (step === "klik") {
            hint?.click();
            messages.push(document.querySelector('[role="status"]')?.textContent ?? "");
          } else {
            run();
          }
        }
        return messages;
      }, order);
      expect(seen, order.join(", ")).toEqual(expected.slice(0, seen.length));
      expect(await status(page).count(), "één statusregio").toBe(1);
      await expect(status(page)).toHaveText(expected.slice(0, seen.length).at(-1) ?? "");
    }
  });
}

// Twee puzzels: een makkelijke en een gemiddelde met een zware voorbereiding; het scheelt tijd per viewport.
for (const [name, url, clicks] of [SUBJECTS[0], SUBJECTS[3]]) {
  for (const when of ["ervoor", "erna", "nooit-aanwezig"] as const) {
    test(`UI-HINT: ${name}: de klikken van een speler geven dezelfde meldingen met de voorbereiding ${when === "ervoor" ? "vóór de eerste klik" : when === "erna" ? "na de eerste klik" : "nooit, zonder requestIdleCallback"} (niveaus, rekentijd)`, async ({ page }) => {
      await holdIdleWork(page, when === "nooit-aanwezig");
      await page.goto(url);
      const expected = expectedMessages(await puzzleOn(page), clicks);
      if (when === "ervoor") await runIdle(page);
      for (const [index, text] of expected.entries()) {
        await button(page, HINT).click();
        await expect(status(page), `klik ${index + 1}`).toHaveText(text);
        if (when === "erna" && index === 0) await runIdle(page);
      }
    });
  }
}

test("UI-HINT: snel achter elkaar klikken op \"Geef een hint\" verhoogt het niveau één keer per klik en geeft één melding: twee, drie en vier klikken in één taak (niveaus)", async ({ page }) => {
  for (const [name, url] of [["landhuis-6x6", testPuzzleUrl("landhuis-6x6")], ["feest-6x6", testPuzzleUrl("feest-6x6")]] as const) {
    await page.goto(url);
    const puzzle = await puzzleOn(page);
    const expected = expectedMessages(puzzle, 4);
    for (const quick of [2, 3, 4]) {
      await page.reload();
      // Vers geladen: de pagina heeft zich nog niet voorbereid, of net wel; dat maakt niets uit.
      const message = await page.evaluate((times) => {
        const hint = document.querySelector<HTMLButtonElement>(".give-hint");
        for (let click = 0; click < times; click++) hint?.click();
        return document.querySelector('[role="status"]')?.textContent ?? "";
      }, quick);
      expect(message, `${name}: ${quick} klikken in één taak`).toBe(expected[quick - 1]);
      await expect(status(page)).toHaveText(expected[quick - 1] ?? "");
    }
  }
});

/*
 * De klikken beginnen na `DOMContentLoaded`: dan heeft de browser de code van de pagina (een module,
 * dus uitgesteld) uitgevoerd. Een klik daarvóór gaat verloren, bij elke knop: de knop staat al in de
 * HTML, maar er luistert nog niets.
 */
test('UI-HINT: een klik op "Geef een hint" op een pagina die net is geladen geeft dezelfde melding als een klik daarna: na 0, 30 en 300 ms (niveaus, rekentijd)', async ({ page }) => {
  for (const [name, url] of [SUBJECTS[1], SUBJECTS[3]]) {
    await page.goto(url);
    const expected = expectedMessages(await puzzleOn(page), 3);
    for (const wait of [0, 30, 300]) {
      await page.goto(url, { waitUntil: "commit" });
      await page.waitForLoadState("domcontentloaded");
      await page.waitForTimeout(wait);
      for (const [index, text] of expected.entries()) {
        await button(page, HINT).click();
        await expect(status(page), `${name}, ${wait} ms, klik ${index + 1}`).toHaveText(text);
      }
    }
  }
});

/**
 * De processortijd van de eerste klik op een leeg bord, 4 keer vertraagd, op een pagina die zich
 * nog niet heeft voorbereid: de voorbereiding gebeurt dan in de klik. Zoals e2e/hint.spec.ts
 * (`ThreadTime`): de processortijd van de pagina, niet de wachttijd.
 */
async function firstClickWithoutPreparationMs(page: Page, url: string): Promise<number> {
  await page.goto(url);
  const session = await page.context().newCDPSession(page);
  const threadMs = async (): Promise<number> => {
    const { metrics } = await session.send("Performance.getMetrics");
    const time = metrics.find(({ name }) => name === "ThreadTime");
    if (time === undefined) throw new Error("Chromium geeft geen ThreadTime");
    return time.value * 1000;
  };
  await session.send("Performance.enable");
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const before = await threadMs();
  const text = await button(page, HINT).evaluate((hint: HTMLElement) => {
    hint.click();
    return document.querySelector(".message")?.textContent ?? "";
  });
  const ms = (await threadMs()) - before;
  await session.detach();
  expect(text, url).toMatch(/^(Hint: |Er is geen nieuwe hint\.$)/);
  expect(ms, url).toBeGreaterThan(0);
  return Math.round(ms);
}

for (const [group, urls] of [
  ["de golden fixtures en de puzzelsnapshots", [...GOLDEN_NAMES.map(testPuzzleUrl), ...TEST_SEEDS.filter((seed) => seed.startsWith("snapshot:")).map(testSeedUrl)]],
  ["preview:gemiddeld:1 tot en met preview:gemiddeld:10", MEDIUM_PREVIEW_SEEDS.map(testSeedUrl)],
] as const) {
  test(`UI-HINT: ook als de pagina zich nog niet heeft voorbereid, staat de hint na een klik met een 4 keer vertraagde processor binnen 2 seconden in de statusregio, bij ${group} (rekentijd)`, async ({ page }) => {
    test.setTimeout(60_000);
    await holdIdleWork(page);
    const times: Array<[string, number]> = [];
    for (const url of urls) times.push([url, await firstClickWithoutPreparationMs(page, url)]);
    console.log(`Rekentijd van de eerste klik zonder voorbereiding, 4 keer vertraagd, in ms: ${times.map(([url, ms]) => `${url.replace(/^.*\/|\.html$/g, "")} ${ms}`).join(", ")}`);
    expect(times.filter(([, ms]) => ms > 2000), JSON.stringify(times)).toEqual([]);
  });
}

test("UI-HINT: de gemiddelde puzzel van de dag op gemiddeld/ heeft de knop \"Geef een hint\" tussen \"Controleer oplossing\" en \"Potlood\", zonder de knoppen van de preview, en geeft de drie niveaus van de hint die de pagina uit haar eigen puzzel berekent (UI-DAILY, UI-LEVEL, G-4, besluit V86)", async ({ page }) => {
  const html = await (await page.request.get("gemiddeld/")).text();
  const data = /<script type="application\/json" id="daily-puzzles">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "{}";
  const days = JSON.parse(data) as Record<string, unknown>;
  const day = Object.keys(days)[1] ?? "";
  await page.clock.setFixedTime(new Date(`${day}T11:00:00Z`));
  await page.goto("gemiddeld/");
  const parsed = parsePuzzle(JSON.stringify(days[day]));
  if (!parsed.ok) throw new Error(`de gemiddelde puzzel van ${day} is niet in te lezen`);
  expect(parsed.value.difficulty).toBe("gemiddeld");
  expect(await page.locator(".play-board > .board-tools button, .play-board > .preview-tools button").allTextContents()).toEqual([CHECK, HINT, "Potlood", CLEAR]);
  const expected = expectedMessages(parsed.value, 4);
  expect(expected[0]).toMatch(/^Hint: /);
  for (const [index, text] of expected.entries()) {
    await button(page, HINT).click();
    await expect(status(page), `klik ${index + 1}`).toHaveText(text);
  }
  await page.reload();
  await button(page, HINT).click();
  await expect(status(page)).toHaveText(expected[0] ?? "");
});
