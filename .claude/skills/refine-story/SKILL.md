---
name: refine-story
description: Zet een idee, wens of bestaand GitHub-issue om in een uitvoerbare user story met Gherkin-acceptatiecriteria die naar spec-regel-ID's verwijzen. Gebruik bij "refine", "maak een story", "werk dit issue uit" of vóór het bouwen van iets nieuws.
argument-hint: "[issue-nummer of korte beschrijving]"
---

# Story refinement

Input: $ARGUMENTS (een issue-nummer, of een beschrijving van wat de gebruiker wil).

## Stappen
1. **Begrijp de vraag.** Is het een issue-nummer, lees het dan met `gh issue view <nr>`. Lees altijd `docs/spec/murdoku-rules.md` en zoek de regel-ID's die erbij horen.
2. **Toets aan de spec.** Vraagt de wens iets wat de spec niet dekt of tegenspreekt, dan schrijf je geen story. Benoem het gat en stel voor eerst de spec aan te passen.
3. **Snijd klein.** Een story is in één PR op te leveren en levert zelfstandig waarde of een testbaar stuk fundament. Te groot? Splits het en geef de volgorde en afhankelijkheden aan.
4. **Schrijf de story** volgens [story-template.md](story-template.md):
   - een "Als ... wil ik ... zodat ..."-zin;
   - acceptatiecriteria in Gherkin, elk scenario met de spec-ID's die het bewijst;
   - minstens één negatief scenario (wat moet worden afgewezen);
   - wat expliciet buiten scope is.
5. **Leg open vragen voor** aan de gebruiker in plaats van ze zelf in te vullen.
6. **Laat de gebruiker de story eerst zien.** Maak pas een issue aan als die akkoord geeft:
   `gh issue create --title "<titel>" --label story --body-file - <<'EOF' ... EOF` (de body via stdin, want de refiner schrijft geen bestanden).
   Bestaat het label `story` nog niet, maak het dan aan met `gh label create story`.

## Kwaliteitscheck vóór je oplevert
- Is elk scenario door een geautomatiseerde test te bewijzen? Geen vage woorden als "snel" of "gebruiksvriendelijk" zonder meetbare grens.
- Staat bij elk scenario minstens één spec-ID?
- Kan een ontwikkelaar beginnen zonder iets te hoeven vragen?
