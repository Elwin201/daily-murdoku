import type { Person } from "../model/puzzle.js";
import { escapeHtml } from "./html.js";

/*
 * Het fiche van een persoon (spec §9.3, UI-CHIP): een rond fiche met het begin van zijn naam.
 * Het dossier toont het op de kaart van de persoon; vanaf story F3a staat hetzelfde fiche op
 * het bord. De stijl staat in chip-css.ts.
 *
 * Deze code draait ook in de browser: ze importeert alleen uit src/ui/ en src/model/, en
 * bouwt de HTML als tekst, zonder DOM.
 */

/**
 * UI-CHIP: wat er op het fiche van elke persoon staat, in de volgorde van `names`: het kortste
 * beginstuk van de naam (minstens één letter) dat geen beginstuk is van een andere naam in
 * `names`. Bestaat dat niet, omdat de hele naam het begin van een andere naam is ("Bas" naast
 * "Bastiaan"), dan is het de hele naam.
 *
 * `names` zijn de namen van alle personen van één puzzel. Een beginstuk telt in hele tekens
 * (codepunten), zodat een teken van twee UTF-16-code-eenheden heel blijft. De vergelijking is
 * hoofdlettergevoelig, net als de namen zelf (R-PERS-2, besluit V11).
 */
export function chipLabels(names: readonly string[]): string[] {
  return names.map((name, index) => {
    let prefix = "";
    for (const char of name) {
      prefix += char;
      if (!names.some((other, otherIndex) => otherIndex !== index && other.startsWith(prefix))) {
        return prefix;
      }
    }
    return name;
  });
}

/**
 * UI-CHIP: het fiche van één persoon als HTML: een `span` met class `chip` en `label` als
 * tekst (het beginstuk uit `chipLabels`). Het fiche van het slachtoffer heeft ook de class
 * `chip-victim` en daarmee een eigen kleur. De toegankelijke naam is de volledige naam
 * (`role="img"` met `aria-label`). `--chip-chars` is het aantal tekens van `label`: daar
 * past de stijl de lettergrootte op aan.
 */
export function renderChip(person: Pick<Person, "name" | "role">, label: string): string {
  const classes = person.role === "victim" ? "chip chip-victim" : "chip";
  return `<span class="${classes}" style="--chip-chars:${[...label].length}" role="img" aria-label="${escapeHtml(person.name)}">${escapeHtml(label)}</span>`;
}
