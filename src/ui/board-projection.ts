/*
 * Het rekenmodel van het schuine bord (UI-VIEW, besluit V88): van bordcoördinaten naar
 * schermcoördinaten. De tekening en de klikvlakken gebruiken allebei deze functie en liggen dus
 * altijd op dezelfde plek. Hier wordt niets getekend.
 *
 * Bordcoördinaten zijn in cellen: x loopt langs de kolommen naar rechts, y langs de rijen naar de
 * speler toe en z omhoog. De speelvloer loopt van (0, 0) tot (N, N), op z = 0; cel `[r, c]` ligt
 * tussen de lijnen x = c en x = c + 1 en y = r en y = r + 1. Die lijnen zijn het midden van de
 * getekende lijn of muur, ook van de dikke lijn rond het bord (UI-VIEW).
 *
 * Schermcoördinaten zijn in CSS-pixels vanaf de linkerbovenhoek van de tekening, met y naar
 * beneden. Ze zijn niet afgerond.
 *
 * De projectie is die van `Cam` in het ontwerp (docs/ontwerp/ronde-3/gen3.py), zonder draaiing.
 *
 * Deze code draait ook in de browser: ze importeert niets en gebruikt geen DOM.
 */

/** Een punt op het scherm. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Een punt op het scherm met de schaal daar: het aantal CSS-pixels van één cellengte die recht naar de kijker staat. */
export interface ProjectedPoint extends Point {
  readonly scale: number;
}

/** Een vierhoek met zijn hoeken met de klok mee: linksboven, rechtsboven, rechtsonder, linksonder. */
export type Quad = readonly [Point, Point, Point, Point];

export interface BoardProjection {
  /** De breedte van de tekening: de gevraagde bordbreedte. */
  readonly width: number;
  /** De hoogte van de tekening bij die breedte, met onderaan ruimte voor de schaduw van het plateau. */
  readonly height: number;
  /** `cells[r][c]` is de vorm van cel `[r, c]` op het scherm. Buurcellen delen hun hoekpunten. */
  readonly cells: readonly (readonly Quad[])[];
  /** De zichtbare vlakken van het houten plateau: het bovenvlak, met de speelvloer erin, en de voorkant. */
  readonly plateau: { readonly top: Quad; readonly front: Quad };
  /** De breedte van de houten rand links, rechts en vóór de speelvloer, in cellen; de rijnummers van UI-AXIS liggen daarop. */
  readonly rim: number;
  /** De breedte van de houten rand achter de speelvloer, in cellen; de kolomnummers van UI-AXIS liggen daarop. */
  readonly rimBack: number;
  /** Het punt (x, y) van het bord op hoogte z, alles in cellen. Een punt naast de speelvloer mag ook. */
  project(x: number, y: number, z?: number): ProjectedPoint;
}

/** Een camera, met de maten van het plateau die erbij horen. De lengten zijn in ontwerpeenheden. */
interface Camera {
  /** Hoe steil de camera kijkt, in graden: 90 is recht van boven. */
  readonly pitch: number;
  /** De afstand tot het midden van de speelvloer: hoe verder, hoe minder perspectief. */
  readonly distance: number;
  /** De breedte van de houten rand links, rechts en vóór de speelvloer. */
  readonly rim: number;
  /**
   * De breedte van de rand achter de speelvloer. De camera drukt hem plat, dus hij is breder dan in het
   * ontwerp: zo staan de kolomnummers los van de buitenrand en van de muur (UI-AXIS). De cellen worden
   * er niet kleiner van, want de schaal volgt uit de voorkant.
   */
  readonly rimBack: number;
  /** De ruimte in de tekening links en rechts van het plateau, voor de lijn eromheen. */
  readonly marginSide: number;
  /** De ruimte onder het plateau, voor de lijn eromheen en de schaduw. */
  readonly marginBottom: number;
}

/** De zijde van de speelvloer, voor elke N: zo houdt het plateau dezelfde vorm. */
const FLOOR = 600;
/** De dikte van het plateau. */
const THICKNESS = 30;
/** De ruimte boven het plateau, voor de lijn eromheen. */
const MARGIN_TOP = 6;

/** De camera van het telefoonontwerp: steiler, zodat ook op een smal bord elke cel hoog genoeg is (UI-MOBILE). */
const NARROW: Camera = { pitch: 67, distance: 4600, rim: 36, rimBack: 46, marginSide: 5, marginBottom: 24 };
/** De camera van het brede ontwerp. */
const WIDE: Camera = { pitch: 57, distance: 2600, rim: 46, rimBack: 54, marginSide: 9, marginBottom: 34 };

/**
 * UI-MOBILE: vanaf deze bordbreedte, in CSS-pixels, geldt de camera van het brede ontwerp. Met die
 * camera is de achterste rij bij N = 6 pas vanaf ongeveer 444 pixels 44 pixels hoog. De grens gaat
 * over de breedte van het bord, niet over die van het scherm: naast het dossier kan het bord ook op
 * een breed scherm smal zijn.
 */
export const WIDE_BOARD_MIN_WIDTH = 480;

/**
 * UI-VIEW: het schuine bord van `size` bij `size` cellen in een tekening van `width` CSS-pixels breed.
 * Binnen één camera (zie `WIDE_BOARD_MIN_WIDTH`) schaalt alles evenredig met `width`.
 *
 * Gooit een `RangeError` als `size` geen geheel getal van minstens 2 is (R-GRID-2) of `width` geen
 * eindig getal groter dan 0.
 */
export function projectBoard(size: number, width: number): BoardProjection {
  if (!Number.isInteger(size) || size < 2) {
    throw new RangeError(`de rastergrootte moet een geheel getal van minstens 2 zijn, niet ${size} (R-GRID-2)`);
  }
  if (!Number.isFinite(width) || width <= 0) {
    throw new RangeError(`de bordbreedte moet een eindig getal groter dan 0 zijn, niet ${width}`);
  }

  const camera = width < WIDE_BOARD_MIN_WIDTH ? NARROW : WIDE;
  const pitch = (camera.pitch * Math.PI) / 180;
  const unitsPerCell = FLOOR / size;

  /** Het punt in ontwerpeenheden, vanaf het midden van de speelvloer. */
  const view = (x: number, y: number, z: number): ProjectedPoint => {
    const across = (x - size / 2) * unitsPerCell;
    const towards = (y - size / 2) * unitsPerCell;
    const up = z * unitsPerCell;
    const scale = camera.distance / (camera.distance - towards * Math.cos(pitch) - up * Math.sin(pitch));
    return { x: across * scale, y: (towards * Math.sin(pitch) - up * Math.cos(pitch)) * scale, scale };
  };

  // De voorste bovenrand van het plateau is het breedst, de achterste het hoogst op het scherm.
  const rim = camera.rim / unitsPerCell;
  const rimBack = camera.rimBack / unitsPerCell;
  const bottom = -THICKNESS / unitsPerCell;
  const drawingTop = view(size / 2, -rimBack, 0).y - MARGIN_TOP;
  const drawingBottom = view(size / 2, size + rim, bottom).y + camera.marginBottom;
  const pixelsPerUnit = width / (2 * (view(size + rim, size + rim, 0).x + camera.marginSide));

  const project = (x: number, y: number, z = 0): ProjectedPoint => {
    const point = view(x, y, z);
    return {
      x: width / 2 + point.x * pixelsPerUnit,
      y: (point.y - drawingTop) * pixelsPerUnit,
      scale: point.scale * unitsPerCell * pixelsPerUnit,
    };
  };
  const corner = (x: number, y: number, z = 0): Point => {
    const point = project(x, y, z);
    return { x: point.x, y: point.y };
  };

  const indexes = Array.from({ length: size }, (_, index) => index);
  const far = -rim;
  const near = size + rim;
  return {
    width,
    height: (drawingBottom - drawingTop) * pixelsPerUnit,
    cells: indexes.map((row) =>
      indexes.map((col): Quad => [corner(col, row), corner(col + 1, row), corner(col + 1, row + 1), corner(col, row + 1)]),
    ),
    plateau: {
      top: [corner(far, -rimBack), corner(near, -rimBack), corner(near, near), corner(far, near)],
      front: [corner(far, near), corner(near, near), corner(near, near, bottom), corner(far, near, bottom)],
    },
    rim,
    rimBack,
    project,
  };
}
