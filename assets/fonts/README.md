# Fonts van de site

De site host haar fonts zelf (spec UI-FONTS, besluit V43). De build zet deze bestanden in
`fonts/` van de site; `src/ui/fonts.ts` geeft de `@font-face`-regels.

| Bestand | Font | Bron | sha256 | Licentie |
|---|---|---|---|---|
| `fraunces-latin.woff2` | Fraunces, variabel: `wght`-as 100 tot en met 900, `opsz`-as 9 tot en met 144; Latin-subset | Google Fonts, `fonts.gstatic.com/s/fraunces/v40/` (via `fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500..700`) | `460720442a1e802a99354e83b86bb39c1aef13bf3ccf421affa5cfcd34a302ae` | `OFL-fraunces.txt` |
| `inter-latin.woff2` | Inter, variabel: `wght`-as 100 tot en met 900; Latin-subset | Google Fonts, `fonts.gstatic.com/s/inter/v21/` (via `fonts.googleapis.com/css2?family=Inter:wght@400..600`) | `7607354f1c7c3affaa83d5efbc70b35528d5f4a9d2976f5537c21a5ffc9caa90` | `OFL-inter.txt` |

De assen staan in de `fvar`-tabel van de bestanden: Google Fonts levert de hele `wght`-as,
ook al vraagt de URL om een kleiner bereik. De site gebruikt alleen Fraunces 500 tot en met 700
en Inter 400 tot en met 600; dat bereik staat als `font-weight` in de `@font-face`-regels
(`src/ui/fonts.ts`).

De volledige bestandsnaam op `fonts.gstatic.com` is bij het toevoegen niet vastgelegd; de map en
de versie hierboven zijn wat er bekend is. De sha256 legt het bestand zelf vast; een test
controleert dat hij klopt met het bestand in de repo.

De licenties zijn de SIL Open Font License 1.1, letterlijk uit de repository van Google Fonts
(`github.com/google/fonts`, `ofl/fraunces/OFL.txt` en `ofl/inter/OFL.txt`). Geen van beide
fonts heeft een Reserved Font Name.
