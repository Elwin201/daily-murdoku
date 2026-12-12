---
name: write-tests
description: Leid tests af uit de Murdoku-spec en de acceptatiecriteria van een story, en schrijf ze op het juiste niveau (unit, fixture, property-based, E2E). Gebruik bij "schrijf tests", "testontwerp", "wat moeten we testen" of om de testdekking van een PR te versterken.
argument-hint: "[issue-nummer, PR-nummer of spec-ID's]"
---

# Tests ontwerpen en schrijven

Input: $ARGUMENTS.

## Twee fasen
Bij een story werk je in twee fasen (CLAUDE.md, "Volgorde per story"):
- **Ontwerp**, parallel aan de developer: stap 1 tot en met 3, alleen op basis van de spec en de story. Lees **geen code**: alleen de spec (`git show origin/main:docs/spec/murdoku-rules.md`) en de story (`gh issue view`), niets in `src/` en geen andere branches. Schrijf niets in de repo. Lever per spec-ID een tabel met testgevallen (situatie, verwachte uitkomst, niveau, techniek) als rapport.
- **Uitvoeren**, na de PR van de developer: je krijgt je ontwerp terug. Doe stap 4 tot en met 6 tegen de echte API. Wijkt de API af van wat de story suggereert, sluit dan aan op de API; wijkt het **gedrag** af van de spec, dan is dat een bevinding.

Zonder story (bijvoorbeeld om de dekking van een bestaande PR te versterken) doe je alle stappen in één keer.

## Werkwijze
1. **Bepaal wat bewezen moet worden:** de spec-ID's uit de story of PR, of de opgegeven ID's. Lees die regels letterlijk in `docs/spec/murdoku-rules.md`.
2. **Ontwerp per regel**, met technieken uit het testvak:
   - **Equivalentieklassen en randwaarden:** randen van het raster, een kamer van één cel, een muur tussen twee buurcellen, het hoekgeval.
   - **Positief én negatief:** voor elke regel minstens één geldige en één ongeldige situatie. Spec §7 eist voor elke `R-`- en `V-`-regel een ongeldige fixture die **precies die ene** regel schendt.
   - **Beslistabel** voor clues met meerdere voorwaarden, zoals C-ALONE-WITH: zelfde kamer, en precies twee personen.
3. **Kies het niveau** volgens spec §7:
   - **Unit:** losse predicaten en hulpfuncties, tabelgedreven.
   - **Fixture:** handgemaakte puzzels in JSON.
   - **Property-based:** eigenschappen die voor élke gegenereerde puzzel gelden.
   - **E2E (Playwright):** alleen voor gedrag dat een speler in de browser ziet.
4. **Schrijf de tests:**
   - Gebruik `node:test` en `node:assert/strict`.
   - Het bestand staat naast de code als `*.test.ts`.
   - Een testnaam begint met het spec-ID, of met `ALG:` voor een algemene eigenschap zonder spec-regel (CLAUDE.md).
   - Gebruik geen willekeur zonder vaste seed: elke falende test moet reproduceerbaar zijn.
5. **Bewijs dat de test iets vangt:** breek de implementatie tijdelijk (of gebruik een fixture die de regel schendt) en zie de test falen. Zet daarna alles terug.
6. **Rapporteer** welke spec-ID's nu gedekt zijn, welke nog niet, en welke gevallen je bewust niet hebt getest en waarom.

## Wat je niet doet
- De implementatie aanpassen om een test te laten slagen. Faalt een test terecht, dan is dat een bevinding: push die test niet, maar meld de fout met de test als reproductie.
- Assertions afzwakken, zoals `ok` in plaats van `equal` of een te ruime `match`.
