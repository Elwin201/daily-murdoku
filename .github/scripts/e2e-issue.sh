#!/usr/bin/env bash
# Maakt een GitHub-issue voor een commit op main waarvan de E2E-tests falen (spec §7, rij
# "E2E"; besluiten V70 en V82): de volledige suite tegen een lokaal geserveerde preview-build,
# de rooktest tegen de preview-deploy, of beide. Eén issue per commit, met label bug. Bestaat
# er al een open issue met dezelfde titel, bijvoorbeeld na "Re-run failed jobs", dan komt er
# geen tweede.
#
# Verwacht GH_TOKEN (voor gh), de variabelen die GitHub Actions zelf zet, en de uitkomst van de
# twee E2E-jobs: E2E_SUITE_RESULT (volledige suite) en E2E_ROOKTEST_RESULT (rooktest), elk
# success, failure, cancelled of skipped.
set -euo pipefail

: "${GITHUB_SHA:?GITHUB_SHA ontbreekt}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY ontbreekt}"
: "${GITHUB_SERVER_URL:?GITHUB_SERVER_URL ontbreekt}"
: "${GITHUB_RUN_ID:?GITHUB_RUN_ID ontbreekt}"

failed=()
for part in "suite:${E2E_SUITE_RESULT:-}" "rooktest:${E2E_ROOKTEST_RESULT:-}"; do
  case "${part#*:}" in
    success | cancelled | skipped) ;;
    failure)
      case "${part%%:*}" in
        suite) failed+=("de volledige suite tegen een lokaal geserveerde preview-build") ;;
        rooktest) failed+=("de rooktest tegen de preview-deploy") ;;
      esac
      ;;
    *)
      echo "Onbekende uitkomst van een E2E-job: \"${part}\"." >&2
      exit 1
      ;;
  esac
done
case "${#failed[@]}" in
  1) which="${failed[0]}" ;;
  2) which="${failed[0]} en ${failed[1]}" ;;
  *)
    echo "Geen van beide E2E-delen faalde: er komt geen issue." >&2
    exit 1
    ;;
esac

title="E2E faalt op main: ${GITHUB_SHA:0:7}"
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

gh issue create --repo "$GITHUB_REPOSITORY" --label bug --title "$title" --body "De E2E-tests falen voor commit ${GITHUB_SHA} op \`main\`. Rood: ${which}.

Productie is voor deze commit niet gedeployd en blijft op de vorige versie tot de productie-deploy van een nieuwere commit doorgaat. Een preview-deploy van deze commit, als die er is, blijft staan om te onderzoeken (spec, besluiten V70 en V82).

Run: ${run_url}"
