import { readFileSync } from "node:fs";

/**
 * Leest een JSON-fixture als tekst, voor tests. De fixtures staan in
 * `src/model/fixtures/`; `tsc` kopieert geen JSON naar `dist/`, dus het pad
 * loopt vanuit `dist/model/` terug naar `src/`.
 */
export function readFixture(name: string): string {
  return readFileSync(new URL(`../../src/model/fixtures/${name}`, import.meta.url), "utf8");
}
