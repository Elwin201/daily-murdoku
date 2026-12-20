#!/usr/bin/env bash
# Maakt een GitHub-issue voor een commit op main waarvan de E2E-tests tegen de
# preview-deploy falen (spec §7, rij "E2E"; besluit V70): één issue per commit, met label
# bug. Bestaat er al een open issue met dezelfde titel, bijvoorbeeld na "Re-run failed
# jobs", dan komt er geen tweede (issue.sh).
#
# Verwacht GH_TOKEN (voor gh) en de variabelen die GitHub Actions zelf zet.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/issue.sh"

open_issue "E2E faalt op main: ${short_sha}" "De E2E-tests falen tegen de preview-deploy van commit ${GITHUB_SHA} op \`main\`.

Productie is voor deze commit niet gedeployd en blijft op de vorige versie tot de productie-deploy van een nieuwere commit doorgaat. De preview-deploy van deze commit blijft staan om te onderzoeken (spec, besluit V70).

Run: ${run_url}"
