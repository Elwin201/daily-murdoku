import type { Person } from "../model/puzzle.js";
import { CLOTHING, drawFace, drawPortrait, HAIRSTYLES, type Hairstyle, INK, type PortraitParts } from "./portrait-drawing.js";

/*
 * Het portret van elke persoon in een puzzel (UI-PORTRAIT, besluit V88): welke onderdelen iemand
 * krijgt. De tekening zelf staat in portrait-drawing.ts.
 *
 * De keuze volgt alleen uit de namen en geslachten van alle personen in de puzzel. Rol, clues en
 * de rest van de puzzel gaan niet in deze functies, dus een portret kan niets verraden
 * (V-CLUE-NO-REVEAL, G-4). Er wordt alleen met gehele getallen van 32 bits gerekend, zodat elke
 * browser hetzelfde kiest.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/.
 */

const SKINS = ["#f7ecd8", "#f3dcc0", "#ead2b4", "#d8b592", "#c39a76", "#a97c5c", "#8a6047"];
const HAIRS = ["#3a302b", "#5d4738", "#8a5a3c", "#a8694a", "#c99a5a", "#d8bf8f"];
const GREY_HAIRS = ["#bdb2a2", "#e4ddd0"];
const CLOTH_COLORS = ["#9c4a3f", "#6b7a72", "#7a6a58", "#8a5a4a", "#66705e", "#8a6f86", "#5f7387", "#b0894f", "#4e5b52", "#a06a5c"];
const ACCENTS = ["#8f2c26", INK, "#b0894f", "#5f7387", "#66705e", "#8a6f86"];
const HAT_COLORS = ["#5a4a3e", "#6d6a5c", "#3f4a50", "#8a6d4a"];
/** Zes kleuren: precies genoeg om er bij zes personen geen twee keer te gebruiken. */
const BACKGROUNDS = ["#efe2c8", "#e3e6d6", "#e6dfe6", "#f0dccf", "#dde4e4", "#e9e0b9"];

/** Hoe vaak er voor iemand een nieuw gezichtje wordt gezocht: bij een puzzel van 16 personen ruim genoeg. */
const FACE_TRIES = 10;

/** De persoon van een portret: meer dan naam en geslacht krijgt de keuze niet te zien. */
export type Sitter = Readonly<Pick<Person, "name" | "gender">>;

/** De volgende keuze uit de reeks: een element van `items`. */
type Choose = <T>(items: readonly T[]) => T;

/** Een reeks keuzes die vastligt door `seed`: FNV-1a over de UTF-16-code-eenheden, daarna mulberry32. */
function createPick(seed: string): Choose {
  let state = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    state = Math.imul(state ^ seed.charCodeAt(i), 0x01000193);
  }
  return <T>(items: readonly T[]): T => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return items[((t ^ (t >>> 14)) >>> 0) % items.length] as T;
  };
}

/** De elementen die nog niet gebruikt zijn; zijn ze allemaal gebruikt, dan weer alle elementen. */
function unused<T>(items: readonly T[], used: ReadonlySet<T>): readonly T[] {
  const rest = items.filter((item) => !used.has(item));
  return rest.length > 0 ? rest : items;
}

/**
 * UI-PORTRAIT: de onderdelen van het portret van elke persoon, in de volgorde van `persons`.
 * `persons` zijn alle personen van één puzzel; hun volgorde verandert niemands portret. Tot en
 * met zes personen heeft niemand hetzelfde kapsel of hoofddeksel of dezelfde achtergrondkleur
 * als een ander; bij meer personen zijn geen twee portretten en geen twee gezichtjes gelijk.
 */
export function choosePortraits(persons: readonly Sitter[]): PortraitParts[] {
  // Op naam (UTF-16-code-eenheden): namen zijn uniek (R-PERS-2), dus dit is voor elke volgorde hetzelfde.
  const sorted = [...persons].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const pick = createPick(JSON.stringify(sorted.map(({ name }) => name)));
  const hairstyles = new Set<Hairstyle>();
  const backgrounds = new Set<string>();
  const faces = new Set<string>();
  const portraits = new Set<string>();
  const chosen = new Map<Sitter, PortraitParts>();

  for (const person of sorted) {
    const man = person.gender === "m";
    const hairstyle = pick(unused<Hairstyle>(HAIRSTYLES[person.gender], hairstyles));
    const background = pick(unused(BACKGROUNDS, backgrounds));
    let parts: PortraitParts;
    let tries = 0;
    do {
      const old = pick([true, false, false, false]);
      parts = {
        hairstyle,
        background,
        hair: pick(old ? GREY_HAIRS : HAIRS),
        wrinkles: old,
        skin: pick(SKINS),
        head: pick(["oval", "round", "square"]),
        brows: pick(["flat", "arched", "stern", "worried"]),
        nose: pick(["straight", "round", "pointed"]),
        mouth: pick(["smile", "smile", "flat", "crooked", "pout"]),
        beard: man ? pick(["none", "none", "moustache", "full", "goatee"]) : "none",
        // Ongeveer een op de drie draagt een bril; een monocle is alleen voor mannen.
        glasses: pick([...Array<"none">(9).fill("none"), "round", "round", "square", "square", ...(man ? (["monocle"] as const) : [])]),
        clothing: pick(CLOTHING[person.gender]),
        clothColor: pick(CLOTH_COLORS),
        // Een zwarte hoofddoek zou zijn eigen lijnen verbergen.
        accent: pick(hairstyle === "headscarf" ? ACCENTS.filter((color) => color !== INK) : ACCENTS),
        hatColor: pick(HAT_COLORS),
        earrings: !man && pick([true, false]),
        lipstick: !man,
      };
      // Twee keuzes kunnen dezelfde tekening geven, zoals een andere hoedkleur zonder hoed: vergelijk dus de tekening.
      // Verschillen de gezichtjes, dan verschillen de portretten ook: alles van een gezichtje staat ook in het portret. Bij
      // duizenden personen zijn de gezichtjes op; dan is een ander portret genoeg.
      tries++;
    } while (tries <= FACE_TRIES ? faces.has(drawFace(parts)) : portraits.has(drawPortrait(parts)));
    hairstyles.add(hairstyle);
    backgrounds.add(background);
    faces.add(drawFace(parts));
    portraits.add(drawPortrait(parts));
    chosen.set(person, parts);
  }
  return persons.map((person) => chosen.get(person) as PortraitParts);
}

/** Bewaart per lijst personen wat `draw` van hun portretten maakte. */
function drawnOnce(draw: (parts: PortraitParts) => string): (persons: readonly Sitter[]) => readonly string[] {
  const drawn = new WeakMap<readonly Sitter[], readonly string[]>();
  return (persons) => {
    let drawings = drawn.get(persons);
    if (drawings === undefined) {
      drawings = choosePortraits(persons).map(draw);
      drawn.set(persons, drawings);
    }
    return drawings;
  };
}

/**
 * UI-PORTRAIT: de tekening van elke persoon als inline-SVG, in de volgorde van `persons`. Geef altijd alle
 * personen van de puzzel mee, ook voor het portret van één van hen: hun namen en geslachten bepalen samen
 * wie welk gezicht krijgt. De pagina tekent bord en dossier bij elke klik; daarom worden de tekeningen
 * van een lijst één keer gemaakt en daarna hergebruikt.
 */
export const renderPortraits = drawnOnce(drawPortrait);

/** UI-PORTRAIT, UI-NOTE: het gezichtje van elke persoon, van hetzelfde portret en op dezelfde manier als `renderPortraits`. */
export const renderFaces = drawnOnce(drawFace);
