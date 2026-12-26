/*
 * De seeds van de puzzels van de dag (spec G-2, besluiten V2 en V86): "daily-murdoku:" plus de
 * lokale datum in Europe/Amsterdam als YYYY-MM-DD, en bij de graad gemiddeld
 * "daily-murdoku:gemiddeld:" plus die datum. De puzzels wisselen dus om 00:00 Amsterdamse tijd,
 * ook rond zomer- en wintertijd.
 *
 * Dit bestand rekent alleen met datums en importeert niets: het maakt geen puzzel.
 */

/**
 * G-2: zo begint de seed van een puzzel van de dag. Zo'n seed is nooit een testseed (besluit
 * V65): de oplossing van een echte puzzel van de dag komt nooit op een site (G-4).
 */
export const DAILY_SEED_PREFIX = "daily-murdoku:";

/** De graden waarin er elke dag een puzzel is (besluit V86), in de volgorde waarin de poort en de build ze maken. */
export const DAILY_DIFFICULTIES = ["makkelijk", "gemiddeld"] as const;
export type DailyDifficulty = (typeof DAILY_DIFFICULTIES)[number];

/** De tijdzone van "de dag" (besluit V2). */
const TIME_ZONE = "Europe/Amsterdam";

const AMSTERDAM_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

/** De datum `year`-`month`-`day` als YYYY-MM-DD; `month` telt vanaf 1. */
function isoDate(year: number, month: number, day: number): string {
  const pad = (value: number, length: number): string => String(value).padStart(length, "0");
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** Jaar, maand (vanaf 1) en dag van de lokale datum in Amsterdam op het moment `instant`. */
function amsterdamDate(instant: Date): [year: number, month: number, day: number] {
  // `formatToParts` gooit zelf een RangeError bij een ongeldig moment.
  const parts = AMSTERDAM_PARTS.formatToParts(instant);
  const part = (type: "year" | "month" | "day"): number => Number(parts.find((entry) => entry.type === type)?.value);
  return [part("year"), part("month"), part("day")];
}

/**
 * G-2: de seed van de puzzel van de datum `date` (YYYY-MM-DD) in de graad `difficulty`. Elke graad
 * heeft een eigen seed: het bord en de oplossing komen alleen uit de seed, dus met dezelfde seed
 * zou de makkelijke puzzel de oplossing van de gemiddelde verraden (besluit V86).
 */
export function seedOfDate(date: string, difficulty: DailyDifficulty = "makkelijk"): string {
  return difficulty === "gemiddeld" ? `${DAILY_SEED_PREFIX}gemiddeld:${date}` : `${DAILY_SEED_PREFIX}${date}`;
}

/**
 * G-2: de seed van de makkelijke puzzel van de dag op het moment `instant`: "daily-murdoku:" plus de
 * Amsterdamse datum van dat moment. De tijdzone van de machine speelt geen rol.
 *
 * Gooit een `RangeError` als `instant` geen geldig moment is.
 */
export function dailySeed(instant: Date): string {
  return seedOfDate(isoDate(...amsterdamDate(instant)));
}

/**
 * De Amsterdamse datum van het moment `instant` en de dagen erna, samen `count` opeenvolgende
 * kalenderdatums als YYYY-MM-DD (spec §7, rij "Pipeline-poort"). `seedOfDate` maakt van elke
 * datum zijn seed per graad; de makkelijke van de eerste is `dailySeed(instant)`.
 *
 * De functie telt kalenderdagen en geen stappen van 24 uur: een dag duurt in Amsterdam 23 of
 * 25 uur als de klok wordt verzet, en dan zou een dag wegvallen of dubbel voorkomen.
 *
 * Gooit een `RangeError` als `instant` geen geldig moment is of `count` geen geheel getal van
 * 0 of meer.
 */
export function dailyDates(instant: Date, count: number): string[] {
  if (!Number.isInteger(count) || count < 0) {
    throw new RangeError(`count moet een geheel getal van 0 of meer zijn, maar is ${String(count)}`);
  }
  const [year, month, day] = amsterdamDate(instant);
  return Array.from({ length: count }, (_, index) => {
    // In UTC heeft elke dag 24 uur: een dag te veel loopt gewoon door naar de volgende maand.
    const date = new Date(Date.UTC(year, month - 1, day + index));
    return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  });
}
