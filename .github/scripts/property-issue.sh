#!/usr/bin/env bash
# Maakt een GitHub-issue voor een commit op main waarvan de volle property-test faalt
# (spec §7, rij "Property-based"; story 6e), in de wekelijkse of handmatige run van de
# workflow property.yml: één issue per commit, met label bug. Bestaat er al een open issue
# met dezelfde titel, dan komt er geen tweede (issue.sh).
#
# Verwacht GH_TOKEN (voor gh) en de variabelen die GitHub Actions zelf zet.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/issue.sh"

open_issue "Property-test faalt op main: ${short_sha}" "De volle property-test faalt op commit ${GITHUB_SHA} op \`main\`: een shard of het rapport over alle seeds is rood. De log van de run noemt de falende seed of wat er aan de hele set niet klopt.

Lokaal herhalen: \`npm run test:property:local\`, of voor één seed de regressieseeds in src/property/regression-seeds.ts.

Run: ${run_url}"
