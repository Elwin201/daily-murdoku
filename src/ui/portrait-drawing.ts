import type { Gender } from "../model/puzzle.js";

/*
 * De tekening van een portret (UI-PORTRAIT, besluit V88): losse onderdelen die op elkaar worden
 * gelegd, als inline-SVG op een raster van 100 × 100. De stijl is die van het goedgekeurde
 * ontwerp (docs/ontwerp/ronde-3/Portretten.png). Welke onderdelen iemand krijgt, kiest
 * portrait.ts.
 *
 * Een tekening heeft geen id's: hetzelfde portret staat straks in het dossier én op het bord.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/, en bouwt
 * de tekening als tekst, zonder DOM.
 */

/** De kleur van de lijnen. */
export const INK = "#2b2622";

/** De kapsels en hoofddeksels: per stijl wat achter en wat voor het hoofd ligt. Een hoed en een pet staan in `hat` en `cap`. */
const HAIR = {
  short: { front: "M30 42C28 35 28 28 30 23L36 23L39 17L44 20L49 15L54 19L60 16L63 21L69 21C72 28 72 35 70 42C69 37 68 34 66 32C55 34 45 34 34 32C32 34 31 37 30 42Z" },
  parting: { front: "M29 43C25 17 74 14 71 43C69 38 68 35 66 32C56 34 46 31 40 26C38 32 33 36 29 43Z" },
  quiff: { front: "M30 42C28 32 32 27 36 26C34 14 62 8 68 20C74 26 72 36 70 42C68 36 66 33 63 31C54 33 44 32 37 32C34 33 32 37 30 42Z" },
  balding: { front: "M30 42C28 26 38 22 42 24C36 28 34 34 33 42ZM70 42C72 26 62 22 58 24C64 28 66 34 67 42Z" },
  curls: {
    back: "M50 12C58 8 68 13 70 20C80 24 82 36 77 42C84 50 80 62 72 63C68 70 32 70 28 63C20 62 16 50 23 42C18 36 20 24 30 20C32 13 42 8 50 12Z",
    front: "M30 42C27 30 34 22 42 24C48 18 58 19 61 25C69 24 73 34 70 43C66 41 64 36 62 34C57 38 52 34 48 34C43 38 36 35 30 42Z",
  },
  hat: { front: "M30 42C30 36 32 32 34 30L66 30C68 32 70 36 70 42L67 38L33 38Z" },
  cap: { front: "M31 42L32 32H68L69 42L66 37H34Z" },
  bald: {},
  bob: {
    back: "M27 44C22 14 78 14 73 44C76 58 74 66 70 70L30 70C26 66 24 58 27 44Z",
    front: "M30 45C28 20 72 18 71 45C66 40 62 34 60 29C52 37 40 39 34 38C33 41 32 43 30 45Z",
  },
  bun: { back: "M40 13A10 10 0 1 0 60 13A10 10 0 1 0 40 13Z", front: "M30 43C27 18 73 18 70 43C66 35 58 30 50 30C42 30 34 35 30 43Z" },
  long: {
    back: "M27 46C22 16 78 16 73 46C74 62 80 76 76 88L24 88C20 76 26 62 27 46Z",
    front: "M30 46C27 18 73 18 71 46C68 36 60 30 52 28C46 34 36 36 30 46Z",
  },
  ponytail: {
    back: "M66 24C84 20 90 40 82 58C80 64 76 66 74 62C78 50 76 40 66 34Z",
    front: "M30 43C26 17 74 17 70 43C67 33 60 29 54 29C44 29 35 33 30 43Z",
  },
  // Twee vlechten van drie bolletjes en een kwastje, over de schouders.
  braids: {
    front:
      "M30 46C26 18 48 20 50 25C52 20 74 18 70 46C68 38 58 34 50 27C42 34 32 38 30 46Z" +
      "M21.5 57a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0ZM21.5 68a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0ZM21.5 79a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0ZM25 84.5H29L31 93H23Z" +
      "M67.5 57a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0ZM67.5 68a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0ZM67.5 79a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0ZM71 84.5H75L77 93H69Z",
  },
  swept: { front: "M72 43C75 22 60 13 46 15C27 17 22 36 25 57C30 56 33 51 34 44C44 40 56 36 62 29C67 33 70 38 72 43Z" },
  headscarf: {
    back: "M24 46C20 12 80 12 76 46C78 62 80 72 86 80L14 80C20 72 22 62 24 46Z",
    front: "M29 47C27 18 73 18 71 47C73 62 62 74 50 76C38 74 27 62 29 47ZM34 45C34 60 41 68 50 68C59 68 66 60 66 45C64 28 36 28 34 45Z",
  },
} satisfies Record<string, { back?: string; front?: string }>;

export type Hairstyle = keyof typeof HAIR;

/** UI-PORTRAIT: per geslacht de vaste lijst van kapsels en hoofddeksels. Krullen staan in beide lijsten. */
export const HAIRSTYLES = {
  m: ["short", "parting", "quiff", "balding", "curls", "hat", "cap", "bald"],
  v: ["bob", "bun", "long", "curls", "ponytail", "braids", "swept", "headscarf"],
} as const satisfies Record<Gender, readonly Hairstyle[]>;

/** UI-PORTRAIT: per geslacht de vaste lijst van kleding. */
export const CLOTHING = {
  m: ["tie", "bowtie", "v-neck", "turtleneck", "scarf"],
  v: ["v-neck", "turtleneck", "pearls", "scarf"],
} as const;

export type Clothing = (typeof CLOTHING)[Gender][number];

const HEADS = {
  oval: "M31 42C31 24 69 24 69 42C69 58 60 68 50 68C40 68 31 58 31 42Z",
  round: "M30 44C30 25 70 25 70 44C70 60 61 67 50 67C39 67 30 60 30 44Z",
  square: "M31 41C31 25 69 25 69 41L68 56C66 64 58 69 50 69C42 69 34 64 32 56Z",
};

const BROWS = {
  flat: "M37.5 40H46M54 40H62.5",
  arched: "M38 41Q42 37.5 46 40.5M54 40.5Q58 37.5 62 41",
  stern: "M38 38.5L46 41.5M54 41.5L62 38.5",
  worried: "M38 41.5L46 38.5M54 38.5L62 41.5",
};

const NOSES = {
  straight: "M50 47L48 54L51 54.5",
  round: "M50 47V52Q46.5 55 50 56Q53 56 53 54",
  pointed: "M51 46L46.5 54.5L51 55.5",
};

const MOUTHS = {
  smile: "M45 60Q50 64 55 60",
  flat: "M45 61.5H55",
  crooked: "M45 61Q51 63 55.5 59",
  pout: "M45.5 62.5Q50 59 54.5 62.5",
};

const BEARDS = {
  none: "",
  full: "M31 47C30 78 70 78 69 47C65 56 59 55 50 55C41 55 35 56 31 47Z",
  goatee: "M42 60C42 74 58 74 58 60C54 63 46 63 42 60Z",
  moustache: "M50 57C46 54 40 56 37 61C43 62 47 61 50 59C53 61 57 62 63 61C60 56 54 54 50 57Z",
};

const LENS = 'fill="#ffffff66"';
const GLASSES = {
  none: "",
  round: `<g ${LENS}><circle cx="42" cy="46.5" r="6.5"/><circle cx="58" cy="46.5" r="6.5"/><path d="M48.5 46.5H51.5"/></g>`,
  square: `<g ${LENS} stroke-width="2"><rect x="35" y="41.5" width="13" height="10" rx="2"/><rect x="52" y="41.5" width="13" height="10" rx="2"/><path d="M48 45H52"/></g>`,
  monocle: `<g ${LENS} stroke="#a07a2e" stroke-width="2"><circle cx="58" cy="46.5" r="6.5"/><path d="M63 51C67 60 66 72 62 80" fill="none" stroke-width="1.2"/></g>`,
};

/** De keuzes voor één portret. Een kleur is een hexkleur. */
export interface PortraitParts {
  hairstyle: Hairstyle;
  /** Ook de kleur van een baard of snor. */
  hair: string;
  skin: string;
  head: keyof typeof HEADS;
  brows: keyof typeof BROWS;
  nose: keyof typeof NOSES;
  /** Een snor bedekt de mond. */
  mouth: keyof typeof MOUTHS;
  beard: keyof typeof BEARDS;
  glasses: keyof typeof GLASSES;
  clothing: Clothing;
  clothColor: string;
  /** De kleur van een stropdas, strik, sjaal, hoofddoek en hoedband. */
  accent: string;
  hatColor: string;
  earrings: boolean;
  lipstick: boolean;
  wrinkles: boolean;
  background: string;
}

const path = (d: string, fill: string): string => `<path d="${d}" fill="${fill}"/>`;
const line = (d: string, width: number, stroke = ""): string =>
  `<path d="${d}" stroke-width="${width}"${stroke && ` stroke="${stroke}"`}/>`;

/** Kleding over de schouders heen. */
function drawClothing({ clothing, clothColor, accent }: PortraitParts): string {
  const shirt = path("M41 74L50 90L59 74L66 77L57 104L43 104L34 77Z", "#fcf6ea");
  switch (clothing) {
    case "tie":
      return shirt + path("M47 87L53 87L55 104L45 104Z", accent);
    case "bowtie":
      return shirt + path("M50 87L40 81L40 93ZM50 87L60 81L60 93Z", accent);
    case "v-neck":
      return path("M40 75L50 88L60 75L64 78L52 94L48 94L36 78Z", "#f3e4c8");
    case "turtleneck":
      return path("M39 70C44 75 56 75 61 70L63 81C56 87 44 87 37 81Z", clothColor);
    case "scarf":
      return path("M37 71C44 79 56 79 63 71L67 79C58 90 42 90 33 79Z", accent) + path("M55 85L64 82L68 100L58 102Z", accent);
    case "pearls":
      return `<g fill="#fffaf0" stroke-width=".9">${[[40, 77], [43, 81], [47.5, 83.5], [52.5, 83.5], [57, 81], [60, 77]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.7"/>`).join("")}</g>`;
  }
}

/** De hoed of pet zelf; het haar eronder staat in `HAIR`. */
function drawHat({ hairstyle, hatColor, accent }: PortraitParts): string {
  if (hairstyle === "hat") {
    return (
      path("M20 31C32 25 68 25 80 31C70 36 30 36 20 31Z", hatColor) +
      path("M32 28C33 8 42 11 50 13C58 11 67 8 68 28C56 31 44 31 32 28Z", hatColor) +
      path("M32 28C44 31 56 31 68 28L67.5 23C56 26 44 26 32.5 23Z", accent)
    );
  }
  if (hairstyle === "cap") {
    return path("M27 32C24 12 74 10 73 31C60 27 42 27 27 32Z", hatColor) + path("M27 32C40 26 60 27 73 31C78 34 70 36 64 34C52 32 38 34 27 32Z", hatColor);
  }
  return "";
}

/** De lagen van een tekening, van achter naar voor. Een gezichtje (`face`) is alleen het hoofd, zonder de fijne lijnen en met grotere ogen. */
function drawLayers(parts: PortraitParts, face: boolean): string {
  const { hairstyle, skin, beard } = parts;
  const { back = "", front = "" }: { back?: string; front?: string } = HAIR[hairstyle];
  const hair = hairstyle === "headscarf" ? parts.accent : parts.hair;
  const earsCovered = hairstyle === "headscarf" || hairstyle === "bob" || hairstyle === "long";
  const eye = face ? 'rx="3.4" ry="3.9"' : 'rx="2.2" ry="2.6"';
  const portraitOnly = (layer: () => string): string => (face ? "" : layer());
  return [
    `<rect width="100" height="100" fill="${parts.background}" stroke="none"/>`,
    back && path(back, hair),
    portraitOnly(() => path("M8 104C9 84 24 78 40 75L60 75C76 78 91 84 92 104Z", parts.clothColor) + path("M42 60L42 76C45 83 55 83 58 76L58 60Z", skin) + drawClothing(parts)),
    earsCovered ? "" : path("M31 44C26 41 26 52 32 52ZM69 44C74 41 74 52 68 52Z", skin),
    path(HEADS[parts.head], skin),
    beard === "full" || beard === "goatee" ? path(BEARDS[beard], parts.hair) : "",
    front && `<path d="${front}" fill="${hair}" fill-rule="evenodd"/>`,
    drawHat(parts),
    parts.earrings && hairstyle !== "headscarf" ? '<g fill="#d9ae4e" stroke-width="1"><circle cx="29.5" cy="56" r="2.8"/><circle cx="70.5" cy="56" r="2.8"/></g>' : "",
    portraitOnly(() => line(BROWS[parts.brows], 2)),
    `<g fill="${INK}" stroke="none"><ellipse cx="42" cy="46.5" ${eye}/><ellipse cx="58" cy="46.5" ${eye}/></g>`,
    portraitOnly(() => (parts.wrinkles ? line("M36 50.5L38.5 52M64 50.5L61.5 52M42 57L40.5 60M58 57L59.5 60", 1.2) : "") + line(NOSES[parts.nose], 1.7)),
    GLASSES[parts.glasses],
    beard === "moustache" ? path(BEARDS.moustache, parts.hair) : portraitOnly(() => line(MOUTHS[parts.mouth], 2.4, parts.lipstick ? "#a33b3b" : "#6d3a30")),
  ].join("");
}

const drawing = (className: string, viewBox: string, strokeWidth: number, layers: string): string =>
  `<svg class="${className}" aria-hidden="true" viewBox="${viewBox}" preserveAspectRatio="xMidYMid slice" fill="none" stroke="${INK}" stroke-width="${strokeWidth}" stroke-linejoin="round" stroke-linecap="round">${layers}</svg>`;

/**
 * UI-PORTRAIT: de tekening van één portret als inline-SVG, met de achtergrondkleur over het hele
 * vlak. Ze is versiering (`aria-hidden`): de naam staat ernaast of op de knop of pion eromheen.
 * Het gezicht vult het midden van het vlak, dus een ronde of smallere uitsnede kan ook.
 */
export function drawPortrait(parts: PortraitParts): string {
  return drawing("portrait", "0 0 100 100", 1.8, drawLayers(parts, false));
}

/**
 * UI-PORTRAIT: het gezichtje van een notitie (UI-NOTE, besluit V90): een uitsnede van hetzelfde portret met
 * alleen het hoofd, dat ook van 13 pixels breed nog te herkennen is. Kapsel, hoofddeksel, baard, bril en alle
 * kleuren zijn die van het portret; de lijnen en de ogen zijn dikker.
 */
export function drawFace(parts: PortraitParts): string {
  return drawing("face", "22 5 56 66", 3, drawLayers(parts, true));
}
