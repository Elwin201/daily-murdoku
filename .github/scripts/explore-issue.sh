#!/usr/bin/env bash
# Maakt een GitHub-issue voor een commit op main waarvan de exploratieve E2E (verkenning) tegen
# de preview-deploy een doel niet haalt of niet goed draaide (spec §7; besluit V75): één issue
# per commit, met label bug. Bestaat er al een open issue met dezelfde titel, bijvoorbeeld na
# "Re-run failed jobs", dan komt er geen tweede. De verkenning is adviserend: productie wacht
# er niet op.
#
# Verwacht GH_TOKEN (voor gh), de variabelen die GitHub Actions zelf zet, en EXPLORE_GOALS: de
# nummers van de doelen die niet gehaald zijn ("1,2"), leeg als de verkenning zelf faalde.
set -euo pipefail

: "${GITHUB_SHA:?GITHUB_SHA ontbreekt}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY ontbreekt}"
: "${GITHUB_SERVER_URL:?GITHUB_SERVER_URL ontbreekt}"
: "${GITHUB_RUN_ID:?GITHUB_RUN_ID ontbreekt}"

goals="${EXPLORE_GOALS:-}"
case "$goals" in
  "") which="de verkenning zelf draaide niet goed (geen toegang, een fout van de runner, onleesbare uitvoer of een geheim in de uitvoer)" ;;
  *[!0-9,]*)
    echo "EXPLORE_GOALS is geen lijst van doelnummers." >&2
    exit 1
    ;;
  *) which="niet gehaald: doel ${goals//,/, doel }" ;;
esac

title="Verkenning faalt op main: ${GITHUB_SHA:0:7}"
run_url="${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}"

# De zoekopdracht van GitHub vindt ook titels die erop lijken; alleen een gelijke titel telt.
# Zonder --limit geeft gh hoogstens 30 resultaten, en dan kan het issue met precies deze titel
# ontbreken tussen titels die erop lijken. 1000 is het maximum van de zoekopdracht van GitHub.
open="$(gh issue list --repo "$GITHUB_REPOSITORY" --state open --limit 1000 --search "in:title \"${title}\"" \
  --json title --jq "[.[] | select(.title == \"${title}\")] | length")"

case "$open" in
  0) ;;
  *[!0-9]* | "")
    echo "Het zoeken naar een open issue \"${title}\" gaf geen aantal." >&2
    exit 1
    ;;
  *)
    echo "Er is al een open issue \"${title}\": er komt geen tweede."
    exit 0
    ;;
esac

gh issue create --repo "$GITHUB_REPOSITORY" --label bug --title "$title" --body "De exploratieve E2E (verkenning) tegen de preview-deploy van commit ${GITHUB_SHA} op \`main\`: ${which}.

De verkenning is adviserend: productie wacht er niet op (spec, besluit V75). Een AI-agent is niet deterministisch; dit is een signaal om te onderzoeken, geen bewijs van een fout. Het rapport met elke stap staat in de samenvatting van de run, en met de screenshots in het artefact.

Run: ${run_url}"
