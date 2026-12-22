/*
 * De datum en de titel van de puzzel van de dag (spec G-2, UI-DAILY, UI-HEAD; besluit V76). De
 * browser kiest met `todaysDailyDate` de puzzel van de startpagina.
 *
 * Deze code draait ook in de browser: ze importeert niets en gebruikt geen DOM. Daarom rekent
 * ze de Amsterdamse datum zelf uit, net als src/daily-seed.ts voor de build en de
 * pipeline-poort; dat bestand mag niets importeren, en src/ui/ niets daarbuiten.
 * src/ui/daily-date.test.ts houdt de twee gelijk.
 */

/** De tijdzone van "de dag" (G-2, besluit V2). */
const TIME_ZONE = "Europe/Amsterdam";

const AMSTERDAM_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

/**
 * G-2: de lokale datum in Europe/Amsterdam op het moment `instant`, als YYYY-MM-DD. De
 * tijdzone en de taal van de machine of de browser spelen geen rol.
 *
 * Gooit een `RangeError` als `instant` geen geldig moment is.
 */
export function amsterdamDate(instant: Date): string {
  // `formatToParts` gooit zelf een RangeError bij een ongeldig moment.
  const parts = AMSTERDAM_PARTS.formatToParts(instant);
  const part = (type: "year" | "month" | "day", length: number): string =>
    (parts.find((entry) => entry.type === type)?.value ?? "").padStart(length, "0");
  return `${part("year", 4)}-${part("month", 2)}-${part("day", 2)}`;
}

/**
 * UI-DAILY: de datum van de puzzel die de startpagina op het moment `instant` toont: de
 * Amsterdamse datum van dat moment (G-2), als die in `dates` staat, de datums van het venster
 * op de pagina. Anders `undefined`: dan is er nog geen puzzel voor vandaag.
 */
export function todaysDailyDate(instant: Date, dates: readonly string[]): string | undefined {
  const today = amsterdamDate(instant);
  return dates.includes(today) ? today : undefined;
}

/** UI-HEAD: de maanden voluit, met kleine letters. */
const MONTHS = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];

/**
 * UI-HEAD: de titel van de puzzel van de dag van `date` (YYYY-MM-DD): "Puzzel van {d} {maand}
 * {jjjj}", met de dag zonder voorloopnul, de maand voluit met kleine letters en het jaar in vier
 * cijfers, bijvoorbeeld "Puzzel van 1 januari 2027".
 *
 * Gooit een `RangeError` als `date` geen YYYY-MM-DD met een maand van 01 tot en met 12 is.
 */
export function dailyTitle(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const month = match === null ? undefined : MONTHS[Number(match[2]) - 1];
  if (match === null || month === undefined) throw new RangeError(`geen datum als YYYY-MM-DD: ${JSON.stringify(date)}`);
  return `Puzzel van ${Number(match[3])} ${month} ${match[1]}`;
}
