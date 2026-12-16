---
name: implement-story
description: Implementeer een goedgekeurde user story (GitHub-issue) test-first op een feature-branch en lever op als pull request met groene pipeline. Gebruik bij "bouw", "implementeer", "pak issue #N op".
argument-hint: "<issue-nummer>"
---

# Story implementeren

Input: issue $ARGUMENTS.

Een story bouwt altijd de `developer`-subagent, in een eigen worktree (CLAUDE.md, "Volgorde per story"). De hoofdsessie roept deze skill dus niet zelf aan voor een story. Vraagt de gebruiker in de hoofdsessie om `/implement-story <nr>`, dan start de hoofdsessie de `developer` in een worktree met deze skill, en tegelijk de `tester` in fase *ontwerp*.

## Stappen
1. **Lees de story** met `gh issue view $ARGUMENTS` en de spec-secties waar de acceptatiecriteria naar verwijzen. Onduidelijk of in strijd met de spec? Stop en vraag het, in plaats van te gokken.
2. **Worktree:** je werkt in een eigen worktree zonder lokale branch (CLAUDE.md, "Worktrees"): `git fetch origin && git switch --detach origin/main`, daarna `npm ci`. Kies de branchnaam `<type>/<issue>-<korte-naam>`, bijvoorbeeld `feat/12-clue-predicaten`. Werk je verder op een bestaande PR-branch, begin dan met `git switch --detach origin/<branch>`.
3. **Test-first, per acceptatiecriterium:**
   - Schrijf de test met het spec-ID voorop in de naam (zie CLAUDE.md).
   - Draai `npm test` en zie hem **falen om de juiste reden**.
   - Implementeer het minimale om hem te laten slagen.
   - Refactor terwijl alles groen blijft.
4. **Lokaal controleren:** `npm run typecheck`, `npm run lint` en `npm test` slagen alle drie. Heb je een dependency toegevoegd of bijgewerkt, draai dan ook `npm run audit`.
5. **Commit** in kleine stappen met Conventional Commits; vermeld het issue (`Refs #<nr>`).
6. **Push en open de PR:** `git push origin HEAD:refs/heads/<branch>` (bij een bestaande PR-branch `git push origin HEAD:<branch>`), dan
   `gh pr create --base main --head <branch> --title "<type>: <samenvatting>" --body-file <bestand>`, met deze body:

   ```markdown
   Closes #<nr>

   ## Wat
   <korte beschrijving>

   ## Spec-regels
   | ID | Test(s) |
   |---|---|
   | R-... | `src/...test.ts`: "<testnaam>" |

   ## Hoe getest
   <welke tests; wat lokaal gedraaid is>

   ## Aandachtspunten voor de reviewer
   <keuzes, risico's, twijfels>

   ## Vraag aan de mens
   <alleen een keuze over gedrag die de spec of de story had moeten vastleggen, of een vraag die alleen de mens kan beantwoorden; bouwkeuzes horen onder "Aandachtspunten voor de reviewer". Laat de kop anders weg>
   ```
7. **Pipeline:** volg hem met `/check-pipeline <pr-nr>` (met nummer: vanaf een losse HEAD kan `gh` de branch niet zelf bepalen). Is hij rood, zoek dan de oorzaak en los die op. Een test uitschakelen of versoepelen is geen oplossing.
8. **Tester en review:** bij een groene PR volgt de fase *uitvoeren* van de `tester` en daarna de `reviewer` (CLAUDE.md, "Volgorde per story"). Die start de hoofdsessie. Meld in je eindrapport dat de PR nog langs de tester en de reviewer moet, en wacht er niet op.
9. **Stop daarna.** Meld de PR-link. Merge niet zelf: dat doet de hoofdsessie of de mens (CLAUDE.md, werkafspraken).
