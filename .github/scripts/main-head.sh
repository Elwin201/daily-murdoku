#!/usr/bin/env bash
# Is de commit van deze run nog de laatste commit van main? (spec §7, rij "E2E"; besluit V70)
#
# Een productie-deploy gaat alleen door als dat zo is: anders zou een oudere commit
# productie over een nieuwere heen zetten. Het script vraagt de actuele stand van main aan
# de remote; de gegevens van de push zijn bij een wachtende job verouderd.
#
# Schrijft latest=true of latest=false naar $GITHUB_OUTPUT. Is de stand van main niet op te
# vragen, dan faalt het script: de job is dan rood en deployt niet.
set -euo pipefail

: "${GITHUB_SHA:?GITHUB_SHA ontbreekt}"
: "${GITHUB_OUTPUT:?GITHUB_OUTPUT ontbreekt}"

head="$(git ls-remote origin refs/heads/main | cut -f1)"
if [ -z "$head" ]; then
  echo "De laatste commit van main is niet op te vragen: de remote noemt geen refs/heads/main." >&2
  exit 1
fi

if [ "$head" = "$GITHUB_SHA" ]; then
  echo "${GITHUB_SHA} is de laatste commit van main: de productie-deploy gaat door."
  echo "latest=true" >> "$GITHUB_OUTPUT"
else
  echo "${GITHUB_SHA} is niet meer de laatste commit van main; dat is nu ${head}."
  echo "Deze run deployt niet naar productie. Dat doet de run van de nieuwere commit."
  echo "latest=false" >> "$GITHUB_OUTPUT"
fi
