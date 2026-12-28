import { test } from "node:test";
import assert from "node:assert/strict";
import { ROOM_NAMES } from "../model/names.js";
import { SOFT_HYPHEN, breakableRoomName } from "./room-name.js";

/** UI-ROOM: de breekplek van een kamernaam. De verwachtingen zijn uitgeschreven uit de spec en de kamerlijst (§2.5). */
const EXPECTED: Record<string, string> = {
  Woonkamer: "Woon-kamer",
  Keuken: "Keuken",
  Eetkamer: "Eet-kamer",
  Slaapkamer: "Slaap-kamer",
  Badkamer: "Bad-kamer",
  Hal: "Hal",
  Bibliotheek: "Biblio-theek",
  Speelkamer: "Speel-kamer",
  Kelder: "Kelder",
  Wijnkelder: "Wijn-kelder",
  Serre: "Serre",
  Garage: "Garage",
  Werkkamer: "Werk-kamer",
  Logeerkamer: "Logeer-kamer",
  Bar: "Bar",
  Biljartkamer: "Biljart-kamer",
  Balzaal: "Bal-zaal",
  Kantoor: "Kan-toor",
  Atelier: "Atelier",
  Washok: "Was-hok",
};

test("UI-ROOM: elke naam uit de kamerlijst breekt op zijn vaste, leesbare plek, of staat in de lijst van namen die altijd passen", () => {
  assert.deepEqual(Object.keys(EXPECTED).sort(), ROOM_NAMES.map(({ name }) => name).sort());
  for (const { name } of ROOM_NAMES) assert.equal(breakableRoomName(name).replace(SOFT_HYPHEN, "-"), EXPECTED[name]);
});

test("UI-ROOM: zonder het zachte koppelteken is het de naam zelf, ook bij een naam buiten de kamerlijst", () => {
  for (const name of [...ROOM_NAMES.map((room) => room.name), "Zolder", "toString", ""]) {
    assert.equal(breakableRoomName(name).replaceAll(SOFT_HYPHEN, ""), name);
  }
});
