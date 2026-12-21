/*
 * De seed van de puzzel van de dag (spec G-2, besluit V2): "daily-murdoku:" plus de lokale
 * datum in Europe/Amsterdam als YYYY-MM-DD. De puzzel wisselt dus om 00:00 Amsterdamse tijd,
 * ook rond zomer- en wintertijd.
 *
 * Dit bestand rekent alleen met datums en maakt geen puzzel. De Amsterdamse datum komt uit
 * src/ui/daily-date.ts, dezelfde functie waarmee de browser de puzzel van vandaag kiest (UI-DAILY).
 */

import { amsterdamDate } from "./ui/daily-date.js";

/**
 * G-2: zo begint de seed van een puzzel van de dag. Zo'n seed is nooit een testseed (besluit
 * V65): de oplossing van een echte puzzel van de dag komt nooit op een site (G-4).
 */
export const DAILY_SEED_PREFIX = "daily-murdoku:";

/** G-2: de seed van de puzzel van de datum `date` (YYYY-MM-DD). */
export function seedOfDate(date: string): string {
  return `${DAILY_SEED_PREFIX}${date}`;
}

/**
 * G-2: de seed van de puzzel van de dag op het moment `instant`: "daily-murdoku:" plus de
 * Amsterdamse datum van dat moment. De tijdzone van de machine speelt geen rol.
 *
 * Gooit een `RangeError` als `instant` geen geldig moment is.
 */
export function dailySeed(instant: Date): string {
  return seedOfDate(amsterdamDate(instant));
}

/**
 * De Amsterdamse datum van het moment `instant` en de dagen erna, samen `count` opeenvolgende
 * kalenderdatums als YYYY-MM-DD (spec §7, rij "Pipeline-poort"). `seedOfDate` maakt van elke
 * datum zijn seed; die van de eerste is `dailySeed(instant)`.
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
  const [year, month, day] = amsterdamDate(instant).split("-").map(Number) as [number, number, number];
  const pad = (value: number, length: number): string => String(value).padStart(length, "0");
  return Array.from({ length: count }, (_, index) => {
    // In UTC heeft elke dag 24 uur: een dag te veel loopt gewoon door naar de volgende maand.
    const date = new Date(Date.UTC(year, month - 1, day + index));
    return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`;
  });
}
