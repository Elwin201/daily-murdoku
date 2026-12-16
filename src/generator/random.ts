/*
 * De toevalsbron van de generator (G-1). Alle keuzes van de generator komen uit de seed:
 * dezelfde seed geeft dezelfde reeks, op elke machine en op elk moment. Er is geen
 * dependency, en `Math.random` en de klok spelen geen rol.
 *
 * Twee bekende bouwstenen: cyrb128 maakt van de seed vier getallen van 32 bits, en sfc32
 * maakt daar een reeks van. Beide rekenen alleen met gehele getallen van 32 bits
 * (`Math.imul`, `|`, `>>>`), dus de uitkomst hangt niet af van de machine.
 */

/** De toevalsbron van de generator: een reeks keuzes die vastligt door de seed. */
export interface Random {
  /** Een geheel getal van 0 tot en met `bound − 1`. `bound` is een positief geheel getal. */
  int(bound: number): number;
  /** Een geheel getal van `min` tot en met `max`. */
  between(min: number, max: number): number;
  /** Een element uit een niet-lege lijst. */
  pick<T>(items: readonly T[]): T;
  /** Dezelfde elementen in een willekeurige volgorde, als nieuwe lijst. */
  shuffle<T>(items: readonly T[]): T[];
}

/** Een toevalsbron voor deze seed. Elke tekenreeks is een seed, ook de lege. */
export function createRandom(seed: string): Random {
  const next = sfc32(cyrb128(seed));

  const int = (bound: number): number => {
    if (!Number.isInteger(bound) || bound < 1) {
      throw new RangeError(`de grens moet een positief geheel getal zijn, maar is ${bound}`);
    }
    // `next()` is een veelvoud van 2^-32 in [0, 1): het product is exact genoeg voor de
    // kleine grenzen van de generator, en de uitkomst is kleiner dan `bound`.
    return Math.floor(next() * bound);
  };
  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new RangeError("kiezen uit een lege lijst kan niet");
    }
    return items[int(items.length)] as T;
  };
  const shuffle = <T>(items: readonly T[]): T[] => {
    // Fisher-Yates: elke volgorde is even waarschijnlijk.
    const rest = [...items];
    const result: T[] = [];
    while (rest.length > 0) {
      result.push(...rest.splice(int(rest.length), 1));
    }
    return result;
  };
  return { int, between: (min, max) => min + int(max - min + 1), pick, shuffle };
}

/** cyrb128: een hash van de seed, per UTF-16-code-eenheid, als vier getallen van 32 bits. */
function cyrb128(seed: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) {
    const unit = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ unit, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ unit, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ unit, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ unit, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  return [h1 >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

/** sfc32: een reeks getallen in [0, 1), elk een veelvoud van 2^-32, uit vier getallen van 32 bits. */
function sfc32([seedA, seedB, seedC, seedD]: [number, number, number, number]): () => number {
  let a = seedA;
  let b = seedB;
  let c = seedC;
  let d = seedD;
  const next = (): number => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  // De eerste getallen hangen nog zichtbaar samen met de vier startwaarden; sla ze over.
  for (let i = 0; i < 15; i++) {
    next();
  }
  return next;
}
