#!/usr/bin/env bash
# Maakt een GitHub-issue voor een commit op main waarvan de productiecontrole faalt (spec §7, rij
# "Productiecontrole"; besluit V83): de kleine set tests die direct na de deploy naar GitHub
# Pages tegen productie draait. Eén issue per commit, met label bug. Bestaat er al een open issue
# met dezelfde titel, bijvoorbeeld na "Re-run failed jobs", dan komt er geen tweede.
#
# De controle draait ná de deploy: productie draait deze commit dan al, en wordt niet vanzelf
# teruggezet.
#
# Verwacht GH_TOKEN (voor gh) en de variabelen die GitHub Actions zelf zet.
set -euo pipefail

: "${GITHUB_SHA:?GITHUB_SHA ontbreekt}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY ontbreekt}"
: "${GITHUB_SERVER_URL:?GITHUB_SERVER_URL ontbreekt}"
: "${GITHUB_RUN_ID:?GITHUB_RUN_ID ontbreekt}"

title="Productiecontrole faalt op main: ${GITHUB_SHA:0:7}"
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

gh issue create --repo "$GITHUB_REPOSITORY" --label bug --title "$title" --body "De productiecontrole faalt voor commit ${GITHUB_SHA} op \`main\`, direct na de deploy naar GitHub Pages.

Productie draait deze commit al: de controle draait ná de deploy en kan hem niet tegenhouden. Productie wordt niet vanzelf teruggezet; herstel gaat via een nieuwe commit op \`main\` (een fix of een revert), via een pull request (spec, besluit V83).

Run: ${run_url}"
