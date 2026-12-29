# Daily Murdoku: instructies voor AI-agents

Daily Murdoku genereert elke dag een Murdoku-puzzel die spelers op de website oplossen. Het project dient ook als leeromgeving: het hele ontwikkelproces wordt zo veel mogelijk door AI-agents gedaan, met een mens die beslist.

## Het belangrijkste
- **De spec is de bron van waarheid:** @docs/spec/murdoku-rules.md. Elke gepubliceerde puzzel MOET aan alle `V-*`-eisen voldoen. Twijfel je over een regel, kies dan niet zelf: stel het als vraag en wijzig eerst de spec (via een PR), daarna de code.
- **Regel-ID's zijn de rode draad.** Code en tests verwijzen naar spec-ID's (`R-PLACE-1`, `C-WITH`, `V-UNIQUE`, ...). Een testnaam begint met het ID dat hij bewijst, bijvoorbeeld `test("R-PLACE-1: twee personen in één rij is ongeldig", ...)`. Bewijst een test een algemene eigenschap van goede code zonder spec-regel (bijvoorbeeld "wijzigt zijn invoer niet"), dan begint hij met `ALG:`. Verzin nooit een spec-ID dat er niet bij hoort.
- **Generator en verifier delen geen code** (spec S-2), alleen het puzzelformaat en de clue-predicaten.

## Werkafspraken
- Werk altijd op een feature-branch en lever op via een pull request. Push nooit direct naar `main`.
- **Mergen mag alleen de hoofdsessie, en alleen als alles groen is en er niets te beslissen valt.** Een subagent merget nooit. De hoofdsessie merget een PR met `gh pr merge <nr> --merge --match-head-commit <sha>`, met de sha van de commit die de `reviewer` beoordeelde, als al het volgende geldt:
  1. Het laatste oordeel van de `reviewer` gaat over de laatste commit van de PR en luidt "Klaar om te mergen". Punten onder "Overweeg" houden de merge niet tegen; noteer ze voor een latere PR.
  2. Bij een story heeft de `tester` zijn fase *uitvoeren* afgerond en geen openstaande fout gemeld.
  3. De branch bevat de huidige `main` (`git fetch origin && git merge-base --is-ancestor origin/main origin/<branch>`) en de pipeline is groen op de laatste commit. Bevat hij `main` niet, merge dan eerst `main` in de branch; die commit gaat weer langs de `reviewer` (punt 1).
  4. De PR bevat geen beslissing voor de mens: hij wijzigt niets in `docs/spec/`, `CLAUDE.md`, `.claude/agents/`, `.claude/skills/`, `.claude/settings.json`, `.github/` of `vercel.json`, en er staan geen open vragen in de PR-beschrijving, de reviews, de reacties of de eindrapporten van developer, tester en reviewer. Een open vraag is een keuze over **gedrag** die de spec of de story had moeten vastleggen maar niet vastlegt, of een vraag die alleen de mens kan beantwoorden; zulke punten staan onder de kop "Vraag aan de mens". Bouwkeuzes binnen wat de spec toestaat (zoals de volgorde van even goedkope denkstappen, L-8) en meldingen ter informatie zijn geen open vraag; die staan onder "Aandachtspunten voor de reviewer" of in het rapport. Een open vraag is gesloten als de mens hem heeft beantwoord en het antwoord als reactie op de PR staat. Vraagt het antwoord een wijziging, dan volgt die eerst (met review); daarna mag de hoofdsessie mergen als de punten hierboven gelden.

  Geldt een van deze punten niet, dan legt de hoofdsessie de PR aan de mens voor. Meld na elke merge kort aan de mens welke PR is gemerged.
- **Elke PR en elke nieuwe commit op een PR gaat langs de `reviewer` voordat hij wordt gemerged**, ook docs-only PR's. Een aanpassing van alleen de titel of beschrijving telt niet. Bij een story komt de reviewer na de tester (zie "Volgorde per story"). De hoofdsessie start de reviewer, ook als een subagent de PR maakte of pushte; subagents kunnen zelf geen andere agent starten.
- Commitberichten volgen Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`) in het Nederlands.
- Test-first: schrijf of wijzig eerst de test die het gedrag vastlegt en zie hem falen. Implementeer daarna.
- Houd PR's klein: één story of één samenhangende wijziging per PR.
- Communiceer met de gebruiker in het Nederlands. Code, identifiers en commando's blijven Engels.

## Commando's
| Doel | Commando |
|---|---|
| Typecheck | `npm run typecheck` |
| Lint | `npm run lint` |
| Tests (bouwt eerst) | `npm test` |
| CVE-check van de dependencies | `npm run audit` |
| Property-test lokaal, alle seeds (zoals in CI) | `npm run test:property:local` |
| Poort voor de puzzels van de dag | `npm run gate:daily` |
| Preview-build bouwen (met testpuzzels) | `npm run build:preview` |
| Gebouwde site in `public/` lokaal serveren | `npm run serve` |
| E2E, volledige suite (serveert zelf `public/`, bouw eerst met `npm run build:preview`; tegen een andere site met `E2E_BASE_URL`, dan ook `VERCEL_AUTOMATION_BYPASS_SECRET`) | `npm run test:e2e` |
| E2E-rooktest (één viewport; zonder `E2E_BASE_URL` tegen de lokaal geserveerde `public/`, bouw eerst met `npm run build:preview`; met `E2E_BASE_URL` ook `VERCEL_AUTOMATION_BYPASS_SECRET`) | `npm run test:e2e:rooktest` |
| Schermafbeeldingen van `public/` op 390, 900 en 1280 breed, in `screenshots/` (bouw eerst met `npm run build:preview`; serveert zelf op een vrije poort) | `npm run screenshots` |
| Property-test per `N` met `PROPERTY_SEEDS` makkelijke (standaard 1000) en `PROPERTY_SEEDS_GEMIDDELD` gemiddelde seeds (standaard 200) | `npm run test:property` |
| Rapport van de property-test | `npm run property:report` |
| Exploratieve E2E (met de Claude CLI; tegen `EXPLORE_BASE_URL`: een Vercel-preview-deploy met `VERCEL_AUTOMATION_BYPASS_SECRET`, of lokaal `http://127.0.0.1:<poort>/`; vereist ook `EXPLORE_MCP_BIN`, `EXPLORE_OUT_DIR` en `EXPLORE_CONFIG_DIR`) | `npm run explore` |
| Site bouwen | `npm run build` |
| E2E-productiecontrole (één viewport; zonder `E2E_PRODUCTION_URL` tegen een lokaal geserveerde productiebuild onder `/daily-murdoku/`, bouw eerst met `npm run build`; met `E2E_PRODUCTION_URL` tegen die site, zonder geheim) | `npm run test:e2e:productie` |
| Pipeline van een PR volgen | `gh pr checks <nr> --watch` |
| Fout-log van een run | `gh run view <run-id> --log-failed` |

`gh` staat lokaal in `~/.local/bin/gh`. Staat het niet op het `PATH`, gebruik dan dat volledige pad.

Een wijziging is pas klaar als `npm run typecheck`, `npm run lint` en `npm test` lokaal slagen, de pipeline op de PR groen is **en** de `reviewer` de laatste commit heeft beoordeeld.

## Stack en structuur
- Node.js 26 (`.nvmrc`), TypeScript 7 strict, ES modules (`"type": "module"`, imports met `.js`-extensie).
- Tests: de ingebouwde `node:test`-runner en `node:assert/strict`. Testbestanden staan naast de code als `*.test.ts`.
- `src/`: broncode. `docs/spec/`: specificaties. `.github/workflows/pipeline.yml`: CI met deploy naar GitHub Pages (productie) en, als de schakelaar aan staat, naar Vercel (preview).
- Deploys: `main` gaat naar productie op GitHub Pages: https://elwin201.github.io/daily-murdoku/. Na elke productie-deploy draait de productiecontrole tegen productie. Een PR krijgt alleen een preview-URL op Vercel (achter Vercel-login) als de repo-variabele `VERCEL_ENABLED` op `true` staat; anders is de preview alleen de lokale preview-build (`npm run build:preview && npm run serve`), waartegen CI de volledige E2E-suite draait.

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

## Volgorde per story
De hoofdsessie regelt de volgorde. Een story wordt altijd gebouwd door de `developer`-subagent, nooit door de hoofdsessie zelf: dan blijft het testontwerp buiten het zicht van de bouwer.

**Worktrees:** elke subagent die code of tests schrijft (`developer`, `tester` in fase *uitvoeren*) werkt in een eigen git-worktree (Agent-tool met `isolation: "worktree"`) op een **losse HEAD**, niet op een lokale branch. Zo kunnen worktrees elkaars branch nooit bezet houden. (De Agent-tool maakt zelf een hulpbranch voor de worktree; die verlaat de agent meteen.)
- Begin: `git fetch origin && git switch --detach origin/main` (nieuwe story) of `git switch --detach origin/<branch>` (bestaande PR-branch), daarna `npm ci`.
- Push: `git push origin HEAD:refs/heads/<branch>` (nieuwe branch) of `git push origin HEAD:<branch>`.
- Laat bij je eindrapport niets ongecommit of ongepusht achter. Uitzondering is een terecht falende test (zie hieronder): zet die in je rapport en maak daarna je worktree schoon met `git reset --hard origin/<branch> && git clean -fd`.
- Opruimen door de hoofdsessie: controleer `git -C <pad> status --porcelain` en `git -C <pad> log --oneline HEAD --not --remotes` (commits die op geen enkele remote branch staan). Zijn beide leeg zonder foutmelding, dan `git worktree remove <pad>` en daarna `git branch -d <hulpbranch>`, met de naam die de Agent-tool in zijn resultaat teruggeeft. Geeft hij geen naam, sla deze stap dan over en raad geen naam. Is er uitvoer of een fout, dan geen `--force` of `-D`: meld het aan de gebruiker.
1. **Parallel:** de hoofdsessie start de `developer` in een eigen worktree, zodat zijn code niet in de gedeelde werkmap staat. Tegelijk ontwerpt de `tester` de testgevallen uit alleen de spec en de story (fase *ontwerp*: hij leest geen code en schrijft niets in de repo). Het ontwerp blijft bij de hoofdsessie tot de PR van de developer er is, zodat ze niet dezelfde tests schrijven.
2. **Na de PR:** de tester zet zijn ontwerp om in tests tegen de echte API, bewijst dat ze fouten vangen en pusht naar de PR-branch (fase *uitvoeren*).
3. **Review:** de `reviewer` beoordeelt code en tests in één ronde.
4. **Merge:** voldoet de PR aan de merge-regel (zie "Werkafspraken"), dan merget de hoofdsessie hem en volgt de pipeline op `main` tot de productie-deploy groen is. Anders legt hij de PR aan de mens voor.

Vindt de tester een echte fout in de code, dan pusht hij die falende test niet, maar rapporteert hij de fout met de test als reproductie. De PR gaat dan eerst terug naar de developer, die de fout oplost en de test overneemt, en daarna opnieuw langs de tester, vóór de reviewer.

## Niet doen
- Geen clue-type, regel of uitzondering verzinnen die niet in de spec staat.
- Geen tests uitschakelen, overslaan of versoepelen om een pipeline groen te krijgen.
- Geen secrets of tokens in code, logs, commits of PR-teksten.
- Geen nieuwe dependency zonder in de PR uit te leggen waarom.
