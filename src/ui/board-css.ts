import { WIDE_BOARD_MIN_WIDTH } from "./board-projection.js";
import { CARD, INK } from "./style.js";

/*
 * De stijl van de plattegrond (spec §9.2, UI-VIEW). `renderBoard` zet klassen en de plaats van elk
 * onderdeel op de HTML; deze regels maken daar het schuine bord van: de kleuren van de tekening
 * (UI-ROOM, UI-WALL, UI-BLOCK), de vorm van een cel, het dimmen (UI-DIM), het kruis van een
 * doorstreping (UI-CROSS), de focusrand (UI-A11Y), de nummers op de rand (UI-AXIS), de plaats van een
 * fiche op een cel (UI-CHIP), de kamernamen en de legenda. De pagina zet `BOARD_CSS` in een
 * `<style>`-element.
 *
 * Het bord neemt het lettertype van de pagina over. `cqw` is hier een procent van de breedte van het
 * bord. Deze code draait ook in de browser: ze importeert alleen uit src/ui/.
 */

/** De grootste breedte van het bord: ernaast blijft op een breed scherm met één kolom ruimte over. */
const MAX_BOARD_WIDTH_PX = 640;

/**
 * UI-ROOM: het vaste palet van 8 achtergrondkleuren (besluit V62). Kamer `i`, 0-gebaseerd in
 * de volgorde van `rooms`, krijgt kleur `i mod 8`. De eerste vier komen uit de mock-up v0.1.
 */
export const ROOM_PALETTE: readonly string[] = [
  "#EAD7B4",
  "#D3E2D4",
  "#DAD5E8",
  "#F0D6CA",
  "#CFE0E6",
  "#DDE3B4",
  "#E3C9DC",
  "#D8D4CB",
];

/** Het bovenvlak van het plateau. */
const WOOD = "#CFA878";
/** UI-CROSS: het rood van een doorstreping. */
const CROSS_COLOR = "#8F2C26";

/**
 * UI-A11Y: de kleur van de focusrand, op het bord en op de rest van de pagina. Hij verschilt
 * van de inkt van de muren, zodat de rand ook langs een muur en op een gedimde cel opvalt.
 */
export const FOCUS_COLOR = "#1A56B8";

/** UI-A11Y: de dikte van de focusrand, in CSS-pixels. */
export const FOCUS_WIDTH_PX = 3;

/**
 * UI-A11Y, UI-KEYS: de dikte van de focusrand van een cel, vanaf de grens van de cel. Hij ligt deels
 * over de muur, en is daarom een pixel dikker. De kamernaam laat deze strook vrij (UI-ROOM).
 */
const CELL_FOCUS_WIDTH_PX = FOCUS_WIDTH_PX + 1;

// UI-BLOCK: het vakje van de arcering in de legenda. Op het bord staat de arcering in de tekening.
const HATCH = "repeating-linear-gradient(135deg,rgba(43,38,34,.55) 0 2px,transparent 2px 6px)";
// UI-DIM: de donkere laag over een cel in een bezette rij of kolom.
const DIM = "rgba(43,38,34,.26)";

/** De CSS-variabelen van een plaats op het bord (`placeStyle` in board.ts): die van een smal (n) of een breed bord (w). */
const place = (prefix: "n" | "w"): string =>
  ["x", "y", "w", "h", "tl", "tr", "br", "bl"].map((name) => `--${name}:var(--${prefix}-${name})`).join(";");

export const BOARD_CSS: string = [
  `.board-section{display:flex;flex-direction:column;gap:16px;color:${INK}}`,
  // UI-VIEW: het bord ligt los op de pagina. Het steekt aan elke kant 8 pixels uit de kolom, zodat ook
  // op een telefoon elke cel groot genoeg is (UI-MOBILE). Het beeld volgt uit de breedte van het bord.
  `.board-frame{container-type:inline-size;margin-left:-8px;width:min(100% + 16px,${MAX_BOARD_WIDTH_PX}px)}`,
  ".board{position:relative}",
  ".board-drawing{display:block;width:100%;height:auto;overflow:visible;stroke-linejoin:round}",
  ".view-wide{display:none}",
  `.cell,.axis span,.room-name{${place("n")}}`,
  // De tekening: hout, vloer, arcering, lijnen en muren.
  `.plateau-shadow{fill:${INK};opacity:.28;filter:blur(9px);transform:translate(6px,14px)}`,
  `.plateau-front{fill:#9B724A;stroke:${INK}}`,
  `.plateau-top{fill:${WOOD};stroke:${INK}}`,
  ".plateau-trim{fill:none;stroke:#B98D5C}",
  ...ROOM_PALETTE.map((color, index) => `.room-color-${index}{fill:${color}}`),
  `.hatch{fill:none;stroke:${INK};opacity:.32}`,
  ".lines{fill:none;stroke:#6B5A48;opacity:.6}",
  `.walls{fill:${INK}}`,
  // UI-AXIS: de nummers liggen plat op de houten rand: de camera drukt ze in de hoogte iets samen.
  ".axis span{--flat:.92;position:absolute;left:var(--x);top:var(--y);transform:translate(-50%,-50%) scaleY(var(--flat));font-size:clamp(11px,2.95cqw,17px);font-weight:600;line-height:1;pointer-events:none}",
  `@container (min-width:${WIDE_BOARD_MIN_WIDTH}px){.view-narrow{display:none}.view-wide{display:block}.cell,.axis span,.room-name{${place("w")}}.axis span{--flat:.84}.room-name{--leading:1.22}}`,
  // UI-VIEW: een cel is precies zo groot als ze getekend is; ook haar klikvlak en alles erin.
  ".cell{position:absolute;left:var(--x);top:var(--y);width:var(--w);height:var(--h);clip-path:polygon(var(--tl) 0,var(--tr) 0,var(--br) 100%,var(--bl) 100%);display:flex;align-items:flex-end;justify-content:center;margin:0;padding:0;border:0;border-radius:0;color:inherit;background:none;font:inherit;cursor:pointer;appearance:none}",
  // UI-DIM: een eigen laag over de cel, zodat de kamerkleur en de arcering van een blokkerende
  // cel eronder blijven staan (UI-BLOCK). Ze steekt een pixel uit, zodat er langs de cel geen lichte
  // naad blijft; `clip-path` houdt haar in de cel. Het icoon, het fiche en de kamernaam liggen erboven.
  `.cell.dimmed::before{content:"";position:absolute;inset:-1px;background-color:${DIM};pointer-events:none}`,
  ".icon{position:relative;width:62%;height:62%;margin-bottom:5%;pointer-events:none}",
  // UI-CHIP: het fiche van een persoon staat onderaan in de cel, over het icoon van een bezetbaar
  // object heen, zodat de kamernaam bovenin leesbaar blijft (UI-ROOM). Een klik erop is een klik
  // op de cel.
  ".cell .chip{position:absolute;bottom:9%;left:50%;transform:translateX(-50%);min-width:0;height:56%;width:auto;aspect-ratio:1;padding:0;font-size:clamp(11px,calc(4.6cqw - .75cqw*var(--chip-chars,1)),20px);pointer-events:none}",
  // Staat de naam op twee regels, dan zijn icoon en fiche kleiner: niets bedekt de letters van het fiche.
  ".long-name .icon{height:42%}",
  ".cell.long-name .chip{bottom:7%;height:44%}",
  // UI-CROSS: het kruis ligt over het icoon heen, ook op een gedimde cel.
  `.cross{position:absolute;inset:0;width:100%;height:100%;fill:none;stroke:${CROSS_COLOR};stroke-width:max(3px,.95cqw);stroke-linecap:round;pointer-events:none}`,
  ".cross path{vector-effect:non-scaling-stroke}",
  ".long-name .cross{top:14%}",
  // UI-A11Y, UI-KEYS: de focusrand volgt de vorm van de cel. Een `outline` zou door `clip-path` wegvallen;
  // daarom is hij een vlak met een gat: de vorm van de cel, een paar pixels naar binnen.
  ".cell:focus-visible{outline:none}",
  `.cell:focus-visible::after{content:"";position:absolute;inset:0;background-color:${FOCUS_COLOR};clip-path:polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,calc(var(--tl) + ${CELL_FOCUS_WIDTH_PX}px) ${CELL_FOCUS_WIDTH_PX}px,calc(var(--tr) - ${CELL_FOCUS_WIDTH_PX}px) ${CELL_FOCUS_WIDTH_PX}px,calc(var(--br) - ${CELL_FOCUS_WIDTH_PX}px) calc(100% - ${CELL_FOCUS_WIDTH_PX}px),calc(var(--bl) + ${CELL_FOCUS_WIDTH_PX}px) calc(100% - ${CELL_FOCUS_WIDTH_PX}px),calc(var(--tl) + ${CELL_FOCUS_WIDTH_PX}px) ${CELL_FOCUS_WIDTH_PX}px);pointer-events:none}`,
  // UI-ROOM: een bordje linksboven in de eerste cel, binnen de strook van de focusrand. Het ligt
  // boven alle cellen en laat klikken door naar de cel eronder. Een naam breekt alleen op zijn
  // zachte koppelteken (room-name.ts); alleen een naam buiten de kamerlijst breekt desnoods overal.
  `.room-name{position:absolute;left:calc(var(--x) + ${CELL_FOCUS_WIDTH_PX}px);top:calc(var(--y) + ${CELL_FOCUS_WIDTH_PX}px);max-width:calc(var(--w) - ${2 * CELL_FOCUS_WIDTH_PX}px);box-sizing:border-box;padding:0 2px;border-radius:0 0 3px;font-size:clamp(10px,2.2cqw,13px);font-weight:600;line-height:var(--leading,1.15);letter-spacing:-.02em;overflow-wrap:anywhere;color:${INK};background-color:${CARD};pointer-events:none}`,
  ".legend{display:flex;flex-wrap:wrap;gap:8px 20px;margin:0;padding:0;list-style:none;font-size:13px;line-height:18px;color:#4A423B}",
  ".legend li{display:flex;align-items:center;gap:8px}",
  ".legend-swatch{flex:none;width:18px}",
  `.legend-blocked{height:18px;box-sizing:border-box;border:1px solid #8A7F72;background-image:${HATCH}}`,
  `.legend-wall{height:6px;background-color:${INK}}`,
  `.legend-dimmed{height:18px;box-sizing:border-box;border:1px solid #8A7F72;background-color:${DIM}}`,
].join("\n");
