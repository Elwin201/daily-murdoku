#!/usr/bin/env bash
# Wat e2e-issue.sh en property-issue.sh delen: de gegevens van de run en het maken van één
# issue per titel, met label bug. Bestaat er al een open issue met dezelfde titel,
# bijvoorbeeld na "Re-run failed jobs", dan komt er geen tweede. Dit bestand wordt alleen
# ingelezen (source), niet zelf gedraaid.
#
# Verwacht GH_TOKEN (voor gh) en de variabelen die GitHub Actions zelf zet.
set -euo pipefail

: "${GITHUB_SHA:?GITHUB_SHA ontbreekt}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY ontbreekt}"
: "${GITHUB_SERVER_URL:?GITHUB_SERVER_URL ontbreekt}"
: "${GITHUB_RUN_ID:?GITHUB_RUN_ID ontbreekt}"

short_sha="${GITHUB_SHA:0:7}"
run_url="${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}"

# open_issue <titel> <tekst>: maakt het issue, tenzij er al een open issue met precies deze titel is.
open_issue() {
  local title="$1" body="$2" open

  # De zoekopdracht van GitHub vindt ook titels die erop lijken; alleen een gelijke titel telt.
  open="$(gh issue list --repo "$GITHUB_REPOSITORY" --state open --search "in:title \"${title}\"" \
    --json title --jq "[.[] | select(.title == \"${title}\")] | length")"

  case "$open" in
    0) ;;
    *[!0-9]* | "")
      echo "Het zoeken naar een open issue \"${title}\" gaf geen aantal." >&2
      return 1
      ;;
    *)
      echo "Er is al een open issue \"${title}\": er komt geen tweede."
      return 0
      ;;
  esac

  gh issue create --repo "$GITHUB_REPOSITORY" --label bug --title "$title" --body "$body"
}
