# Puzzelsnapshots van de generator

Vaste uitkomsten van `generate(seed, difficulty)` (`src/publish/generate.ts`) voor de snapshotseeds, als bewijs dat
de generator deterministisch is (spec G-1; §7, "Determinisme"): dezelfde seed en graad geven een bytegelijke puzzel en
oplossing. De test staat in `src/publish/generate.test.ts`.

Per seed staan hier twee bestanden. De naam is de seed met `-` in plaats van `:`.

| Bestand | Inhoud |
|---|---|
| `<naam>.puzzle.json` | `serializePuzzle(puzzle)`, met een regeleinde aan het eind |
| `<naam>.solution.json` | `serializeSolution(solution)`, met een regeleinde aan het eind |

De seeds staan in `src/publish/snapshot-seeds.ts`: `SNAPSHOT_SEEDS` voor `makkelijk` en `MEDIUM_SNAPSHOT_SEEDS` voor
`gemiddeld` (besluit V86). Het zijn **testseeds** (UI-PREVIEW). Een preview-build toont de puzzels van
`SNAPSHOT_SEEDS`, in de volgorde van die lijst, en die van `MEDIUM_SNAPSHOT_SEEDS` op hun plek in de reeks
`preview:gemiddeld:1` tot en met `preview:gemiddeld:10` (UI-INDEX). Een seed die begint met
`"daily-murdoku:"` hoort er nooit bij (besluit V65): zo komt de oplossing van een echte puzzel van de dag nooit in de
repo of op een site (G-4).

Dit zijn **geen golden fixtures**: ze zijn niet met de hand gemaakt of nagerekend, en staan daarom niet in
`src/fixtures/golden/`. Het zijn **data**, geen gedeelde code: geen code buiten de tests leest deze map (spec S-2).

## Bijwerken

Een snapshot verandert alleen als de generator verandert. Is dat de bedoeling, schrijf ze dan opnieuw en bekijk het
verschil in de PR:

```
npm run build && node dist/publish/write-snapshots.js
```

Faalt de snapshottest zonder dat de generator bewust is gewijzigd, dan is dat een fout: werk de snapshots dan niet bij.
