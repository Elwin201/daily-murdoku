---
name: review-pr
description: Beoordeel een pull request op correctheid tegen de Murdoku-spec, testkwaliteit en de afspraken in CLAUDE.md, en plaats de bevindingen als review-commentaar op GitHub. Gebruik bij "review", "beoordeel PR #N" of voordat een PR wordt gemerged.
argument-hint: "<PR-nummer>"
---

# PR-review

Input: PR $ARGUMENTS.

## Verzamelen
- `gh pr view $ARGUMENTS`: beschrijving, gekoppeld issue en spec-tabel.
- `gh pr diff $ARGUMENTS`: de wijziging.
- Het gekoppelde issue en de spec-regels waar het naar verwijst. Lees de regels zelf; ga niet uit van de samenvatting in de PR.
- `gh pr checks $ARGUMENTS`: de pipeline-status.
- Vervolgronde: staat er al een `## AI-review` op de PR (`gh pr view $ARGUMENTS --comments`), lees die dan en meld in je nieuwe review per eerdere bevinding of hij is opgelost. Beoordeel daarnaast de nieuwe commits.

## Beoordelen, in volgorde van gewicht
1. **Correctheid tegen de spec.** Doet de code precies wat de regel zegt? Let op randgevallen: kamermuren bij "naast", `<` tegenover `<=`, het slachtoffer meegeteld of niet, het verschil tussen "samen met" en "alleen met".
2. **Bewijst de test de regel echt?** Zou de test falen als de implementatie fout is? Ontbreken er negatieve gevallen? Klopt het spec-ID in de testnaam, en staat `ALG:` alleen bij tests die echt geen spec-regel bewijzen?
3. **Acceptatiecriteria.** Is elk scenario uit het issue gedekt?
4. **Onafhankelijkheid.** Deelt generatorcode iets met de verifier (S-2)?
5. **Afspraken uit CLAUDE.md.** Geen uitgeschakelde tests, geen secrets, geen onverklaarde dependencies.
6. **Onderhoudbaarheid.** Alleen noemen als het echt iets uitmaakt. Geen smaakkwesties.

Meld een punt alleen als je kunt aanwijzen wat er concreet misgaat (invoer, verwachte en werkelijke uitkomst). Twijfel je, verifieer het dan: draai de test of schrijf een kleine reproductie.

## Rapporteren
Plaats één review als commentaar, met de body via stdin (de reviewer schrijft geen bestanden): `gh pr review $ARGUMENTS --comment --body-file - <<'EOF' ... EOF`. Gebruik dit formaat:

```markdown
## AI-review

Beoordeeld op commit <volledige sha van de head die je hebt bekeken>.

**Oordeel:** <Klaar om te mergen | Aanpassen nodig>

### Moet aangepast
- `bestand:regel`: <probleem> → <gevolg> → <voorstel>

### Overweeg
- ...

### Vraag aan de mens
- <alleen als er iets te beslissen valt, bijvoorbeeld een spec-vraag; laat de kop anders weg>

### Gecontroleerd en in orde
- <welke spec-ID's en acceptatiecriteria je hebt nagelopen>
```

Gebruik **nooit** `--approve` en merge **nooit**. Mergen doet de hoofdsessie op basis van je oordeel, of de mens (CLAUDE.md, werkafspraken). Is er iets dat de mens moet beslissen, zet het dan onder de kop "Vraag aan de mens"; dan merget de hoofdsessie niet zelf, tot de mens de vraag heeft beantwoord (CLAUDE.md, voorwaarde 4).
