# Daily Murdoku: instructies voor AI-agents

Daily Murdoku genereert elke dag een Murdoku-puzzel die spelers op de website oplossen. Het project dient ook als leeromgeving: het hele ontwikkelproces wordt zo veel mogelijk door AI-agents gedaan, met een mens die beslist.

## Het belangrijkste
- **De spec is de bron van waarheid:** @docs/spec/murdoku-rules.md. Elke gepubliceerde puzzel MOET aan alle `V-*`-eisen voldoen. Twijfel je over een regel, kies dan niet zelf: stel het als vraag en wijzig eerst de spec (via een PR), daarna de code.
- **Regel-ID's zijn de rode draad.** Code en tests verwijzen naar spec-ID's (`R-PLACE-1`, `C-WITH`, `V-UNIQUE`, ...). Een testnaam begint met het ID dat hij bewijst, bijvoorbeeld `test("R-PLACE-1: twee personen in één rij is ongeldig", ...)`.
- **Generator en verifier delen geen code** (spec S-2), alleen het puzzelformaat en de clue-predicaten.

## Werkafspraken
- Werk altijd op een feature-branch en lever op via een pull request. Push nooit direct naar `main`.
- **Merge nooit een PR.** Mergen is een beslissing van de mens.
- **Elke PR en elke nieuwe commit op een PR gaat eerst langs de `reviewer`**, ook docs-only PR's. Een aanpassing van alleen de titel of beschrijving telt niet. De hoofdsessie start de reviewer, ook als een subagent de PR maakte of pushte; subagents kunnen zelf geen andere agent starten. Pas daarna gaat de PR naar de mens.
- Commitberichten volgen Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`) in het Nederlands.
- Test-first: schrijf of wijzig eerst de test die het gedrag vastlegt en zie hem falen. Implementeer daarna.
- Houd PR's klein: één story of één samenhangende wijziging per PR.
- Communiceer met de gebruiker in het Nederlands. Code, identifiers en commando's blijven Engels.

## Commando's
| Doel | Commando |
|---|---|
| Typecheck | `npm run typecheck` |
| Tests (bouwt eerst) | `npm test` |
| Site bouwen | `npm run build` |
| Pipeline van een PR volgen | `gh pr checks <nr> --watch` |
| Fout-log van een run | `gh run view <run-id> --log-failed` |

`gh` staat lokaal in `~/.local/bin/gh`. Staat het niet op het `PATH`, gebruik dan dat volledige pad.

Een wijziging is pas klaar als `npm run typecheck` en `npm test` lokaal slagen, de pipeline op de PR groen is **en** de `reviewer` de laatste commit heeft beoordeeld.

## Stack en structuur
- Node.js 26 (`.nvmrc`), TypeScript 7 strict, ES modules (`"type": "module"`, imports met `.js`-extensie).
- Tests: de ingebouwde `node:test`-runner en `node:assert/strict`. Testbestanden staan naast de code als `*.test.ts`.
- `src/`: broncode. `docs/spec/`: specificaties. `.github/workflows/pipeline.yml`: CI met deploy naar Vercel.
- Deploys: een PR krijgt een preview-URL op Vercel (achter Vercel-login), `main` gaat naar productie: https://daily-murdoku.vercel.app

## Rollen
Elke stap van het proces heeft een eigen agent in `.claude/agents/` en een werkwijze als skill in `.claude/skills/`:

| Stap | Agent | Skill |
|---|---|---|
| Idee naar story met acceptatiecriteria | `refiner` | `/refine-story` |
| Story implementeren | `developer` | `/implement-story` |
| Tests afleiden uit spec en story | `tester` | `/write-tests` |
| PR beoordelen | `reviewer` | `/review-pr` |
| Pipeline controleren en fouten onderzoeken | (elke agent) | `/check-pipeline` |

De `tester` en de `reviewer` hebben bewust niet de context van de `developer`. Hun onafhankelijke blik is het punt.

## Niet doen
- Geen clue-type, regel of uitzondering verzinnen die niet in de spec staat.
- Geen tests uitschakelen, overslaan of versoepelen om een pipeline groen te krijgen.
- Geen secrets of tokens in code, logs, commits of PR-teksten.
- Geen nieuwe dependency zonder in de PR uit te leggen waarom.
