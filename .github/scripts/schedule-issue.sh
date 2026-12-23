#!/usr/bin/env bash
# Meldt een rode geplande of handmatige run van de pipeline op main (spec §7, rij "Geplande
# run"; besluit V80): één open issue met label bug en de titel "Geplande run faalt op main". Staat
# er al een open issue met precies die titel, dan komt er een reactie op dat issue in plaats van
# een tweede. Issue en reactie noemen de Amsterdamse datum van de start van de run, de volledige
# commit-sha en de link naar de run.
#
# De starttijd van de run (run_started_at) komt van de API van GitHub, niet van de klok van de
# runner: de issue-job draait pas als de andere jobs klaar zijn, soms na middernacht.
#
# Verwacht GH_TOKEN (voor gh, met actions: read en issues: write) en de variabelen die GitHub
# Actions zelf zet. Lukt een van de vragen aan GitHub niet, dan faalt het script zonder iets te
# schrijven.
set -euo pipefail

: "${GITHUB_SHA:?GITHUB_SHA ontbreekt}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY ontbreekt}"
: "${GITHUB_SERVER_URL:?GITHUB_SERVER_URL ontbreekt}"
: "${GITHUB_RUN_ID:?GITHUB_RUN_ID ontbreekt}"

title="Geplande run faalt op main"
run_url="${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}"

started="$(gh api "repos/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}" --jq .run_started_at)"
if ! [[ "$started" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]]; then
  echo "De starttijd van de run is geen tijdstip: \"${started}\"." >&2
  exit 1
fi
date="$(TZ=Europe/Amsterdam date -d "$started" +%F)"

# De zoekopdracht van GitHub vindt ook titels die erop lijken; alleen een gelijke titel telt.
# Het antwoord is het nummer van het oudste open issue met die titel, of 0 als er geen is.
# Zonder --limit geeft gh er hoogstens 30, nieuwste eerst: bij meer issues die erop lijken valt
# het oudste weg en komt er een tweede issue (V80). 1000 is het maximum dat de zoek-API van GitHub
# teruggeeft, dus de limiet laat zelf niets weg; gh haalt alleen zoveel pagina's op als er
# resultaten zijn.
number="$(gh issue list --repo "$GITHUB_REPOSITORY" --state open --limit 1000 \
  --search "in:title \"${title}\"" --json number,title --jq "[.[] | select(.title == \"${title}\") | .number] | min // 0")"

details="Datum (Amsterdam, start van de run): ${date}
Commit: ${GITHUB_SHA}
Run: ${run_url}"

case "$number" in
  "" | *[!0-9]*)
    echo "Het zoeken naar een open issue \"${title}\" gaf geen nummer." >&2
    exit 1
    ;;
  0)
    gh issue create --repo "$GITHUB_REPOSITORY" --label bug --title "$title" --body "De geplande of handmatige run van de pipeline op \`main\` is rood.

${details}

Productie is in deze run niet gedeployd, of de deploy zelf faalde; productie blijft op de vorige deploy. Het venster van de puzzels van de dag schuift dan niet op; blijft dat zo, dan toont productie na hoogstens 29 dagen \"Er is nog geen puzzel voor vandaag.\" (spec, UI-DAILY en besluit V80). Elke volgende rode geplande run komt als reactie op dit issue."
    ;;
  *)
    gh issue comment "$number" --repo "$GITHUB_REPOSITORY" --body "Weer een rode geplande of handmatige run van de pipeline op \`main\`.

${details}"
    ;;
esac
