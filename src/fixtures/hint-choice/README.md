# Verwachtingen voor de keuze van de hint

`orakel.json` bevat de verwachte hints voor `src/ui/hint-choice-gelijk.test.ts` (spec UI-HINT, L-12). De waarden komen
uit een eenvoudig orakel dat alleen uit de spec is geschreven: brute force over alle toewijzingen van de genoemde
personen, zonder code uit `src/solver/consequence.ts`, en met het sorteren van "Keuze" letterlijk. Het orakel zelf
staat niet in de repo; de uitkomsten zijn eenmalig berekend en hier vastgelegd.

Elke rij is een bord (`place`, `cross`, `prev`) bij een puzzel (`fixture`, met de personen in de volgorde `order`) en
de verwachte hint of reeks hints (`expected`). Een puzzel is een golden fixture, of `preview:gemiddeld:1` of
`snapshot:1` uit `src/fixtures/snapshots/`. Een `order` is een andere volgorde van `persons` dan die van de fixture.
