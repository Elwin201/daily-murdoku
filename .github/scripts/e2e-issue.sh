#!/usr/bin/env bash
# Maakt een GitHub-issue voor een commit op main waarvan de E2E-tests tegen de
# preview-deploy falen (spec §7, rij "E2E"; besluit V70): één issue per commit, met label
# bug. Bestaat er al een open issue met dezelfde titel, bijvoorbeeld na "Re-run failed
# jobs", dan komt er geen tweede.
#
# Verwacht GH_TOKEN (voor gh) en de variabelen die GitHub Actions zelf zet.
set -euo pipefail

: "${GITHUB_SHA:?GITHUB_SHA ontbreekt}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY ontbreekt}"
: "${GITHUB_SERVER_URL:?GITHUB_SERVER_URL ontbreekt}"
: "${GITHUB_RUN_ID:?GITHUB_RUN_ID ontbreekt}"

title="E2E faalt op main: ${GITHUB_SHA:0:7}"
run_url="${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}"

# De zoekopdracht van GitHub vindt ook titels die erop lijken; alleen een gelijke titel telt.
open="$(gh issue list --repo "$GITHUB_REPOSITORY" --state open --search "in:title \"${title}\"" \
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

gh issue create --repo "$GITHUB_REPOSITORY" --label bug --title "$title" --body "De E2E-tests falen tegen de preview-deploy van commit ${GITHUB_SHA} op \`main\`.

Productie is voor deze commit niet gedeployd en blijft op de vorige versie tot de productie-deploy van een nieuwere commit doorgaat. De preview-deploy van deze commit blijft staan om te onderzoeken (spec, besluit V70).

Run: ${run_url}"
