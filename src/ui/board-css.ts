import { PATTERN_PALETTE, ROOM_PALETTE } from "./board-drawing.js";
import { WIDE_BOARD_MIN_WIDTH } from "./board-projection.js";
import { VICTIM_CHIP_COLOR } from "./chip-css.js";
import { CARD, INK } from "./style.js";

/*
 * De stijl van de plattegrond (spec §9.2, UI-VIEW). `renderBoard` zet klassen en de plaats van elk
 * onderdeel op de HTML; deze regels maken daar het schuine bord van: de kleuren van de tekening
 * (UI-ROOM, UI-WALL, UI-BLOCK, UI-LIGHT), de vorm van een cel, het dimmen (UI-DIM), het kruis van een
 * doorstreping (UI-CROSS), de markering van een hint (UI-MARK), de focusrand (UI-A11Y), de nummers op de rand (UI-AXIS), de plaats van een
 * pion en van de gezichtjes in een cel (UI-CHIP, UI-NOTE), de kamernamen en de legenda. De pagina zet `BOARD_CSS` in een
 * `<style>`-element.
 *
 * Het bord neemt het lettertype van de pagina over. `cqw` is hier een procent van de breedte van het
 * bord; een browser zonder container queries houdt de vaste maat die er in dezelfde regel voor staat.
 * Alleen de build gebruikt deze code: de browser tekent met board.ts en heeft de stijl al.
 */

/** De grootste breedte van het bord: ernaast blijft op een breed scherm met één kolom ruimte over. */
const MAX_BOARD_WIDTH_PX = 640;

/** Het bovenvlak van het plateau. */
const WOOD = "#CFA878";
/** UI-CROSS: het rood van een doorstreping. */
const CROSS_COLOR = "#8F2C26";

/**
 * UI-A11Y: de kleur van de focusrand, op het bord en op de rest van de pagina. Hij verschilt
 * van de inkt van de muren, zodat de rand ook langs een muur opvalt, en hij
 * heeft minstens 3 : 1 met elke vloer: met de kleur en met het patroon, ook in een gedimde cel.
 */
export const FOCUS_COLOR = "#144393";

/** UI-A11Y: de dikte van de focusrand, in CSS-pixels. */
export const FOCUS_WIDTH_PX = 3;

/**
 * UI-A11Y, UI-KEYS: de dikte van de focusrand van een cel, vanaf de grens van de cel. Hij ligt deels
 * over de muur, en is daarom een pixel dikker. De kamernaam laat deze strook vrij (UI-ROOM).
 */
const CELL_FOCUS_WIDTH_PX = FOCUS_WIDTH_PX + 1;

// UI-BLOCK: het vakje van de arcering in de legenda. Op het bord staat de arcering in de tekening.
const HATCH = "repeating-linear-gradient(135deg,rgba(43,38,34,.55) 0 2px,transparent 2px 6px)";
/** UI-MARK: de donkere strepen van het koord op een gemarkeerde cel. */
export const MARK_COLOR = "#17603A";
/** UI-MARK: hoe ver het koord van de grens van de cel ligt, en hoe dik het is: samen de strook van de focusrand. */
const MARK_INSET_PX = 1.5;
const MARK_WIDTH_PX = CELL_FOCUS_WIDTH_PX - MARK_INSET_PX;
/** UI-MARK: hoe dik het koord is op een cel met een kamernaam én de focus. */
const NAMED_MARK_WIDTH_PX = 2;
/**
 * UI-ROOM: de strook van een kamernaam die dan voor het koord wegvalt: links blijft hij net voor de letters, boven is hij zo
 * breed als het koord. De browser zet een regel tekst op een hele pixel en het bordje niet; hoe ver een hoge letter in die
 * strook steekt, hangt dus van de plaats van het bord af. Daarom houdt elke letter daar zelf een randje papier onder zich:
 * zo ziet hij er overal uit als op het bordje. Het randje is een halve en een hele pixel breed, voor schermen met twee
 * beeldpunten per pixel en met één.
 */
const NAME_STRIP = `1.5px ${NAMED_MARK_WIDTH_PX}px`;
const NAME_HALO = [0.5, 1].flatMap((up) => [-up, 0, up].map((x) => `${x}px ${-up}px ${CARD}`)).join(",");
/** UI-MARK: de breedte van "Hier kan Marieke nog staan" in de legenda, met het vakje ervoor. */
const LEGEND_MARK_WIDTH_PX = 195;
/** UI-LIGHT: de lichte kern in de muur rond een kamer die oplicht, en de gloed op haar vloer. */
const LIGHT_CORE = "#FFD34D";
const LIGHT_FLOOR = "#FFF3B0";
// UI-DIM: de donkere laag over een cel in een bezette rij of kolom.
const DIM = "rgba(43,38,34,.26)";

/** UI-ROOM: de lettergrootte van een kamernaam. */
const NAME_SIZE = "clamp(10px,2.2cqw,13px)";

/** UI-NOTE: hoe ver de gezichtjes van de grens van de cel blijven: net buiten de strook van de focusrand. */
const NOTE_INSET_PX = CELL_FOCUS_WIDTH_PX + 0.25;
/** UI-NOTE: de ruimte tussen twee gezichtjes. */
const NOTE_GAP_PX = 1;
/**
 * UI-NOTE: de plaats per gezichtje, in de breedte en in de hoogte. `cqw` en `cqh` zijn hier een procent van `.notes`, het vak om de
 * gezichtjes. Eén of twee vullen niet de hele cel: daarom is een gezichtje hoogstens 38% van dat vak breed.
 */
const NOTE_WIDTH = `min((100cqw - (var(--cols) - 1)*${NOTE_GAP_PX}px)/var(--cols),38cqw)`;
const NOTE_HEIGHT = `((100cqh - (var(--rows) - 1)*${NOTE_GAP_PX}px)/var(--rows))`;

/** De CSS-variabelen van een plaats op het bord (`placeStyle` in board.ts): die van een smal (n) of een breed bord (w). */
const place = (prefix: "n" | "w"): string =>
  ["x", "y", "w", "h", "tl", "tr", "br", "bl"].map((name) => `--${name}:var(--${prefix}-${name})`).join(";");

export const BOARD_CSS: string = [
  `.board-section{color:${INK}}`,
  // UI-VIEW: het bord ligt los op de pagina. Het steekt aan elke kant 8 pixels uit de kolom, zodat ook
  // op een telefoon elke cel groot genoeg is (UI-MOBILE). Het beeld volgt uit de breedte van het bord.
  `.board-frame{container-type:inline-size;margin-left:-8px;width:min(100% + 16px,${MAX_BOARD_WIDTH_PX}px)}`,
  // UI-A11Y: ook met een contrastthema van het systeem houdt het bord zijn eigen kleuren, anders vallen de
  // focusrand en de nummers weg tegen de vloer.
  `.board{--leading:1.15;--above:0px;position:relative;color:${INK};forced-color-adjust:none}`,
  ".board-drawing{display:block;width:100%;height:auto;overflow:visible;stroke-linejoin:round}",
  ".view-wide{display:none}",
  `.cell,.axis span,.room-name{${place("n")}}`,
  // De tekening: hout, vloer, vloerpatroon, arcering, lijnen en muren. De meubels hebben hun kleuren in de SVG.
  `.plateau-shadow{fill:${INK};opacity:.28;filter:blur(9px);transform:translate(6px,14px)}`,
  `.plateau-front{fill:#9B724A;stroke:${INK}}`,
  `.plateau-top{fill:${WOOD};stroke:${INK}}`,
  ".plateau-trim{fill:none;stroke:#B98D5C}",
  ...ROOM_PALETTE.map((color, index) => `.room-color-${index}{fill:${color}}`),
  // UI-ROOM: het patroon van een vloer bestaat uit lijnen of uit gevulde vormen, in de toon bij de kamerkleur.
  ...PATTERN_PALETTE.map((tone, index) => `.pattern-tone-${index}{fill:none;stroke:${tone}}.pattern-tone-${index}.filled{fill:${tone};stroke:none}`),
  ".floor-patterns{fill-rule:evenodd;stroke-linecap:round}",
  `.hatch{fill:none;stroke:${INK};opacity:.32}`,
  ".lines{fill:none;stroke:#6B5A48;opacity:.6}",
  `.walls{fill:${INK}}`,
  // UI-LIGHT: het licht ligt in de tekening, dus onder de cellen: dimlaag, markering, pion, kruis en focusrand liggen erboven.
  `.light-floor{fill:${LIGHT_FLOOR};opacity:.6}`,
  `.light-wall{fill:${INK}}`,
  `.light-core{fill:${LIGHT_CORE}}`,
  // UI-AXIS: de nummers liggen plat op de houten rand: de camera drukt ze in de hoogte iets samen.
  // `text-box` maakt het vak precies zo hoog als het cijfer, zodat het cijfer zelf in het midden staat. De
  // browser rondt de plaats van tekst af, gemeten ongeveer .4 pixel naar boven; `translate` haalt dat eruit.
  ".axis span{--flat:.92;position:absolute;left:var(--x);top:var(--y);transform:translate(-50%,calc(-50% + .4px)) scaleY(var(--flat));font-size:11px;font-size:clamp(11px,2.95cqw,18px);font-weight:600;line-height:1;text-box:trim-both cap alphabetic;pointer-events:none}",
  `@container (min-width:${WIDE_BOARD_MIN_WIDTH}px){.view-narrow{display:none}.view-wide{display:block}.cell,.axis span,.room-name{${place("w")}}.axis span{--flat:.84}.board{--leading:1.08;--above:1px}}`,
  // UI-VIEW: een cel is precies zo groot als ze getekend is; ook haar klikvlak en alles erin.
  ".cell{position:absolute;left:var(--x);top:var(--y);width:var(--w);height:var(--h);clip-path:polygon(var(--tl) 0,var(--tr) 0,var(--br) 100%,var(--bl) 100%);display:block;margin:0;padding:0;border:0;border-radius:0;color:inherit;background:none;font:inherit;cursor:pointer;appearance:none}",
  // UI-DIM: een eigen laag over de cel, met de vloer, de arcering (UI-BLOCK) en het meubel (UI-ICON) eronder: ook
  // een tapijt dat de cel bijna vult, wordt donkerder. Ze steekt een pixel uit, zodat er langs de cel geen
  // lichte naad blijft; `clip-path` houdt haar in de cel. De pion en de kamernaam liggen erboven.
  `.cell.dimmed::before{content:"";position:absolute;inset:-1px;background-color:${DIM};pointer-events:none}`,
  // UI-MARK: langs de rand, in de vorm van de cel, een koord van om en om groene en lichte strepen: zo is het op elke
  // vloer, op een muur en op elk meubel te zien. Het ligt in de strook die de kamernaam vrij laat (UI-ROOM), en laat
  // aan de buitenkant de muur zien (UI-WALL). Daarbinnen blijft de vloer zoals hij is: een kamer blijft één geheel.
  `.mark{--in:${MARK_INSET_PX + MARK_WIDTH_PX / 2}px;position:absolute;left:var(--in);top:var(--in);width:calc(100% - 2*var(--in));height:calc(100% - 2*var(--in));overflow:visible;fill:none;stroke:${MARK_COLOR};stroke-width:${MARK_WIDTH_PX}px;stroke-dasharray:8 6;pointer-events:none}`,
  `.mark .mark-cell{stroke:${CARD};stroke-dasharray:none}`,
  ".mark path{vector-effect:non-scaling-stroke}",
  // De focusrand ligt op dezelfde strook: het koord ligt dan erbinnen, zodat allebei te zien zijn (UI-A11Y).
  `.cell:focus-visible .mark{--in:${CELL_FOCUS_WIDTH_PX + 1 + MARK_WIDTH_PX / 2}px}`,
  // Onder een kamernaam is daar geen plaats voor. Het koord ligt dan smaller en strak tegen de focusrand,
  // en het papier van de bordjes laat die strook vrij: het koord is langs alle zijden te zien, en er verandert geen
  // letter (UI-ROOM).
  `.cell.named:focus-visible .mark{--in:${CELL_FOCUS_WIDTH_PX + NAMED_MARK_WIDTH_PX / 2}px;stroke-width:${NAMED_MARK_WIDTH_PX}px}`,
  `.board:has(.cell.named.marked:focus-visible) .room-name{background:linear-gradient(${CARD},${CARD}) ${NAME_STRIP} no-repeat;text-shadow:${NAME_HALO}}`,
  // UI-CHIP: een pion staat onderaan in zijn cel en is bijna zo hoog als de cel. Op een meubel staat hij iets
  // hoger, zodat er onder hem nog iets van dat meubel te zien is (UI-ICON). Een klik erop is een klik op de cel.
  ".cell .chip{position:absolute;bottom:6%;left:50%;transform:translateX(-50%);height:84%;font-size:10px;font-size:clamp(10px,2.2cqw,14px);pointer-events:none}",
  ".cell.furnished .chip{bottom:19%;height:74%}",
  // Onder een kamernaam is hij zo hoog als er ruimte is: de naam bedekt hoogstens de bovenrand (UI-ROOM).
  `.cell.named .chip{bottom:5%;height:50%;height:min(84%,95% + .2em - ${CELL_FOCUS_WIDTH_PX}px - var(--above) - var(--name-lines,1)*var(--leading)*${NAME_SIZE})}`,
  // Op twee regels blijft er weinig over: het schijfje is klein en toont vooral het gezicht, en de badge staat
  // ernaast in plaats van erop.
  ".cell.long-name .chip{--name-lines:2;padding:.12em;left:calc(50% - .33em - .27em*var(--chip-chars,1));font-size:10px;font-size:clamp(10px,1.9cqw,12px)}",
  ".cell.long-name .chip-badge{right:auto;left:78%;bottom:0}",
  ".cell.long-name .portrait{transform:scale(1.25);transform-origin:50% 60%}",
  // UI-NOTE: de gezichtjes staan linksonder in de cel, onder de kamernaam en binnen de strook van de focusrand. Een klik erop is
  // een klik op de cel. Ze zijn zo groot als er plaats is (`NOTE_WIDTH`), en liggen boven de dimlaag en het meubel. De
  // eerste drie staan op de onderste rij, de andere erboven.
  `.notes{position:absolute;left:calc(max(var(--tl),var(--bl)) + ${NOTE_INSET_PX}px);right:calc(100% - min(var(--tr),var(--br)) + ${NOTE_INSET_PX}px);top:16px;top:calc(${NOTE_INSET_PX}px + var(--above) + var(--name-lines)*var(--leading)*${NAME_SIZE});bottom:${NOTE_INSET_PX}px;container-type:size;display:grid;grid-template-columns:repeat(3,max-content);align-content:end;gap:${NOTE_GAP_PX}px;pointer-events:none}`,
  `.note{grid-row:2;box-sizing:border-box;width:12px;width:min(${NOTE_WIDTH},1.05*${NOTE_HEIGHT});height:12px;height:min(${NOTE_HEIGHT},1.2*${NOTE_WIDTH});overflow:hidden;border:1px solid ${INK};border-radius:3px;background-color:${CARD}}`,
  ".note:nth-child(n+4){grid-row:1}",
  `.note-victim{border-color:${VICTIM_CHIP_COLOR}}`,
  ".note .face{display:block;width:100%;height:100%}",
  // "+{n}" is een bordje zonder rand, zoals een kamernaam: "+4" is op het smalste bord bijna zo breed als een gezichtje.
  ".note-more{display:grid;place-items:center;border:0;padding-right:.08em;font-size:10px;font-weight:600;line-height:1;letter-spacing:-.08em}",
  // UI-CROSS: het kruis ligt over het meubel heen, ook op een gedimde cel.
  `.cross{position:absolute;inset:0;width:100%;height:100%;fill:none;stroke:${CROSS_COLOR};stroke-width:3px;stroke-width:max(3px,.95cqw);stroke-linecap:round;pointer-events:none}`,
  ".cross path{vector-effect:non-scaling-stroke}",
  ".long-name .cross{top:14%}",
  // UI-A11Y, UI-KEYS: de focusrand volgt de vorm van de cel. Een `outline` zou door `clip-path` wegvallen;
  // daarom is hij een vlak met een gat: de vorm van de cel, een paar pixels naar binnen.
  ".cell:focus-visible{outline:none}",
  `.cell:focus-visible::after{content:"";position:absolute;inset:0;background-color:${FOCUS_COLOR};clip-path:polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,calc(var(--tl) + ${CELL_FOCUS_WIDTH_PX}px) ${CELL_FOCUS_WIDTH_PX}px,calc(var(--tr) - ${CELL_FOCUS_WIDTH_PX}px) ${CELL_FOCUS_WIDTH_PX}px,calc(var(--br) - ${CELL_FOCUS_WIDTH_PX}px) calc(100% - ${CELL_FOCUS_WIDTH_PX}px),calc(var(--bl) + ${CELL_FOCUS_WIDTH_PX}px) calc(100% - ${CELL_FOCUS_WIDTH_PX}px),calc(var(--tl) + ${CELL_FOCUS_WIDTH_PX}px) ${CELL_FOCUS_WIDTH_PX}px);pointer-events:none}`,
  // UI-ROOM: een bordje linksboven in de eerste cel, binnen de strook van de focusrand. Het ligt
  // boven alle cellen en laat klikken door naar de cel eronder. Een naam breekt alleen op zijn
  // zachte koppelteken (room-name.ts); alleen een naam buiten de kamerlijst breekt desnoods overal. Op een breed
  // bord staan de regels dichter op elkaar: zo blijft er ruimte voor een pion eronder (UI-CHIP).
  `.room-name{position:absolute;left:calc(var(--x) + ${CELL_FOCUS_WIDTH_PX}px);top:calc(var(--y) + ${CELL_FOCUS_WIDTH_PX}px);max-width:calc(var(--w) - ${2 * CELL_FOCUS_WIDTH_PX}px);box-sizing:border-box;padding:var(--above) 2px 0;border-radius:0 0 3px;font-size:10px;font-size:${NAME_SIZE};font-weight:600;line-height:var(--leading);letter-spacing:-.02em;overflow-wrap:anywhere;color:${INK};background-color:${CARD};pointer-events:none}`,
  // UI-MARK: de regel over de markering komt en gaat. Zolang hij er niet is, houdt een leeg vak zijn plaats vrij: anders
  // springt het dossier eronder op een smalle telefoon (tot 385 pixels) en op een smalle tablet (rond 535 tot 730), precies als
  // de speler daar iemand kiest. Beide zijn zo breed als de regel met de langste naam uit de namenlijst (§2.5). Op een
  // telefoon van 390 pixels past dat naast "Rij of kolom al bezet", en kost het geen extra regel.
  ".legend{display:flex;flex-wrap:wrap;gap:8px 14px;margin:0;padding:0;list-style:none;font-size:13px;line-height:18px;color:#4A423B}",
  ".legend li{display:flex;align-items:center;gap:6px}",
  `.legend li:has(.legend-marked){min-width:${LEGEND_MARK_WIDTH_PX}px}`,
  `.legend:not(:has(.legend-marked))::after{content:"";width:${LEGEND_MARK_WIDTH_PX}px;height:18px}`,
  ".legend-swatch{flex:none;width:18px}",
  `.legend-blocked{height:18px;box-sizing:border-box;border:1px solid #8A7F72;background-image:${HATCH}}`,
  `.legend-wall{height:6px;background-color:${INK}}`,
  `.legend-dimmed{height:18px;box-sizing:border-box;border:1px solid #8A7F72;background-color:${DIM}}`,
  `.legend-marked{height:18px;box-sizing:border-box;border:2px dashed ${MARK_COLOR};background-color:${CARD}}`,
].join("\n");
