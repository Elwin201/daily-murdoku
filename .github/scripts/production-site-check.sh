#!/usr/bin/env bash
# Controleert de gebouwde site vóór de deploy naar GitHub Pages (spec G-4, UI-PREVIEW, UI-BUILD;
# besluit V83): op productie staat nooit een testpuzzel of een oplossing.
#
# Gebruik: production-site-check.sh <map met de site>, in de pipeline `public`.
#
# Faalt, met het bestand in de melding, als de map
# - een map testpuzzels/ heeft (de pagina's van de testpuzzels van een preview-build);
# - een bestand heeft met "solution-data" (de oplossing van een testpuzzel);
# - een HTML-pagina heeft met "Toon oplossing (alleen preview)" (de knop van een testpuzzel).
# Die knop staat alleen als HTML op de pagina; de browsercode noemt hem ook in commentaar, en dat
# is geen knop. Faalt ook als de map er niet is of geen startpagina heeft.
set -euo pipefail

site="${1:?Geef de map met de site op, bijvoorbeeld public.}"
if [ ! -f "${site}/index.html" ]; then
  echo "${site}/index.html ontbreekt: dit is geen gebouwde site." >&2
  exit 1
fi

# De bestanden in de site die `tekst` bevatten, één per regel. grep geeft 1 als niets gevonden
# is; elke andere fout (bijvoorbeeld een bestand dat niet te lezen is) laat het script falen.
files_with() {
  local status=0
  grep -rlF "${@:2}" -- "$1" "$site" || status=$?
  [ "$status" -le 1 ] || exit "$status"
}

problems=0
if [ -e "${site}/testpuzzels" ]; then
  echo "${site}/testpuzzels staat in de site: dat zijn testpuzzels van een preview-build." >&2
  problems=1
fi
solution="$(files_with "solution-data")"
button="$(files_with "Toon oplossing (alleen preview)" --include=*.html)"
while IFS= read -r file; do
  [ -n "$file" ] || continue
  echo "${file} bevat solution-data: de oplossing van een testpuzzel." >&2
  problems=1
done <<< "$solution"
while IFS= read -r file; do
  [ -n "$file" ] || continue
  echo "${file} bevat de knop \"Toon oplossing (alleen preview)\"." >&2
  problems=1
done <<< "$button"

if [ "$problems" -ne 0 ]; then
  echo "Deze site gaat niet naar productie: hij bevat een testpuzzel of een oplossing (G-4)." >&2
  exit 1
fi
echo "${site} bevat geen testpuzzel en geen oplossing."
