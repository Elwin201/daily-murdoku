# Fonts van de site

De site host haar fonts zelf (spec UI-FONTS, besluit V43). De build zet deze bestanden in
`fonts/` van de site; `src/ui/fonts.ts` geeft de `@font-face`-regels.

| Bestand | Font | Bron | Licentie |
|---|---|---|---|
| `fraunces-latin.woff2` | Fraunces, gewicht 500 tot en met 700 (variabel), Latin-subset | Google Fonts, `fonts.gstatic.com/s/fraunces/v40/` (via `fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500..700`) | `OFL-fraunces.txt` |
| `inter-latin.woff2` | Inter, gewicht 400 tot en met 600 (variabel), Latin-subset | Google Fonts, `fonts.gstatic.com/s/inter/v21/` (via `fonts.googleapis.com/css2?family=Inter:wght@400..600`) | `OFL-inter.txt` |

De licenties zijn de SIL Open Font License 1.1, letterlijk uit de repository van Google Fonts
(`github.com/google/fonts`, `ofl/fraunces/OFL.txt` en `ofl/inter/OFL.txt`). Geen van beide
fonts heeft een Reserved Font Name.
