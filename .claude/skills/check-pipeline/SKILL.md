---
name: check-pipeline
description: Volg de GitHub Actions-pipeline van een PR of branch, en zoek bij een rode run de oorzaak in de logs. Gebruik na een push, bij "is de pipeline groen", "waarom faalt CI" of "check de deploy".
argument-hint: "[PR-nummer of branch]"
---

# Pipeline controleren

Input: $ARGUMENTS (een PR-nummer of branch; leeg = de huidige branch).

1. **Status:**
   - Voor een PR: `gh pr checks <nr> --watch`.
   - Voor een branch: `gh run list --branch <branch> --limit 1`, gevolgd door `gh run watch <run-id> --exit-status`.
2. **Bij groen:** meld per job het resultaat. Bij een deploy-job noem je ook de URL:
   - een preview staat bij de deployment-environment `preview` (alleen als de repo-variabele `VERCEL_ENABLED` op `true` staat);
   - productie is https://elwin201.github.io/daily-murdoku/ (GitHub Pages, deployment-environment `github-pages`); direct na de deploy draait in dezelfde job de productiecontrole (`npm run test:e2e:productie`) tegen die URL.
3. **Bij rood:**
   - Haal de fout-log op met `gh run view <run-id> --log-failed`. Zoek de **eerste** echte fout, niet de vervolgfouten.
   - Reproduceer die fout lokaal met hetzelfde commando (`npm ci`, `npm run typecheck`, `npm run lint`, `npm run audit`, `npm test`, `npm run build`).
   - Deel de oorzaak in:
     - **code of test:** oplossen in de PR;
     - **flaky:** de run één keer opnieuw starten met `gh run rerun <run-id> --failed`. Faalt hij weer, dan is hij niet flaky;
     - **infrastructuur, secrets of rechten:** melden aan de gebruiker, niet zelf omzeilen.
4. **Rapporteer:** de oorzaak, de bewijsregel uit de log, en wat je hebt gedaan of wat de gebruiker moet doen.

Je past nooit een workflow aan om een fout te verbergen. Denk aan `continue-on-error`, een stap verwijderen of een test overslaan.
