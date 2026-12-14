# Golden fixture `atelier-6x6`

Een 6×6-puzzel met vijf kamers en zonder objecten, met vooral clues over richting en afstand en over wie bij wie in
de kamer was. Cellen staan als `[r, c]`, vanaf 0 geteld (R-GRID-3). De zinnen bij de clues zijn een leeshulp; de clue
zelf staat in `atelier-6x6.puzzle.json`.

## Plattegrond

`S` = Slaapkamer, `A` = Atelier, `W` = Werkkamer, `G` = Garage, `K` = Kelder. Er zijn geen objecten.

```
       c0  c1  c2  c3  c4  c5
  r0    S   S   S   A   A   A
  r1    S   S   S   A   A   A
  r2    S   W   W   W   W   A
  r3    G   W   W   W   W   K
  r4    G   G   K   K   K   K
  r5    G   G   K   K   K   K
```

## Personen en clues

| Persoon | Geslacht | Rol | Clues |
|---|---|---|---|
| Anna | v | verdachte | 0: "Stond precies vier rijen boven Bas." (C-OFFSET `boven`, Bas, `k = 4`) |
| Bas | m | verdachte | 0: "Stond precies één kolom rechts van Karin." (C-OFFSET `rechts`, Karin, `k = 1`) |
| Daan | m | verdachte | 0: "Stond boven Anna." (C-DIR `boven`, Anna) · 1: "Was alleen." (C-ALONE) |
| Karin | v | verdachte | 0: "Was samen met Bas." (C-WITH Bas) · 1: "Was niet alleen met Bas." (C-ALONE-WITH Bas, ontkend) |
| Maud | v | verdachte | 0: "Stond niet onder Karin." (C-DIR `onder`, Karin, ontkend) |
| Victor | m | slachtoffer | "Was alleen met de moordenaar." (R-KILL-1) |

Er zijn geen globale clues.

## Oplossing

Daan `[0, 4]`, Anna `[1, 1]`, Victor `[2, 0]`, Maud `[3, 5]`, Karin `[4, 2]`, Bas `[5, 3]`.
**Moordenaar: Anna.**

```
       c0      c1      c2      c3      c4      c5
  r0    .       .       .       .     Daan      .
  r1    .     Anna      .       .       .       .
  r2  Victor    .       .       .       .       .
  r3    .       .       .       .       .     Maud
  r4    .       .     Karin     .       .       .
  r5    .       .       .      Bas      .       .
```

## Deductie

1. **Daan staat in rij 0, Anna in rij 1, Bas in rij 5.** Anna stond precies vier rijen boven Bas: Anna in rij 0 en
   Bas in rij 4, of Anna in rij 1 en Bas in rij 5. Daan stond boven Anna, dus Anna staat niet in rij 0.
2. **Maud staat op `[3, 5]`, Karin in rij 4 van de Kelder, Bas in de Kelder en Victor in rij 2.** Karin was samen met
   Bas, maar niet alleen met hem: in hun kamer staan minstens drie personen. Bas staat in rij 5, dus in de Garage of
   de Kelder. De Garage ligt alleen in de kolommen 0 en 1 en bevat dus hooguit twee personen (R-PLACE-2). Het is dus
   de Kelder. De Kelder ligt alleen in de rijen 3, 4 en 5, dus de drie personen van die rijen staan er alle drie; in
   rij 3 heeft de Kelder alleen de cel `[3, 5]`. De rijen 2, 3 en 4 zijn voor Karin, Maud en Victor. Victor kan niet
   in de Kelder staan, want daar staan drie personen (R-KILL-1): Victor staat in rij 2. Maud stond niet onder Karin,
   en ze staan in verschillende rijen, dus Maud staat boven Karin (R-CLUE-4): Maud in rij 3, Karin in rij 4.
3. **Victor staat op `[2, 0]`.** In rij 2 ligt `[2, 0]` in de Slaapkamer, liggen `[2, 1]` tot en met `[2, 4]` in de
   Werkkamer en is kolom 5 van Maud. De Werkkamer ligt alleen in de rijen 2 en 3, en in rij 3 staat Maud in de
   Kelder. In de Werkkamer zou Victor dus alleen zijn (R-KILL-1).
4. **Anna staat in de Slaapkamer en is de moordenaar; Daan staat in het Atelier.** Bij Victor in de Slaapkamer staat
   precies één ander. Bas, Karin en Maud staan in de Kelder, dus het is Daan of Anna. Daan was alleen, dus het is
   Anna: zij staat op `[1, 1]` of `[1, 2]` (kolom 0 is van Victor). Daan staat in rij 0 en niet in de Slaapkamer, dus
   in het Atelier: op `[0, 3]` of `[0, 4]` (kolom 5 is van Maud).
5. **Karin staat op `[4, 2]`, Bas op `[5, 3]`, Anna op `[1, 1]` en Daan op `[0, 4]`.** Voor Anna, Daan, Karin en Bas
   zijn de kolommen 1 tot en met 4 over. Karin en Bas staan in de Kelder, dus in kolom 2, 3 of 4. Bas stond precies
   één kolom rechts van Karin: Karin in 2 en Bas in 3, of Karin in 3 en Bas in 4. In het tweede geval is er voor Daan
   geen kolom 3 of 4 meer. Dus Karin staat in kolom 2 en Bas in kolom 3. Over zijn de kolommen 1 en 4: Anna staat op
   `[1, 1]` en Daan op `[0, 4]`.
6. **Anna is de moordenaar.** In de Slaapkamer staan precies Victor en Anna (R-KILL-1, R-KILL-2).

Elke stap was gedwongen, dus de oplossing is uniek.

## Denkstappen (k = 2)

Dit zijn de denkstappen van spec §6.2 waarmee de verifier V-LOGIC en V-DIFFICULTY beoordeelt (S-4). Bij elke stap
staan de gebruikte clues (hoogstens twee, D-3), of de ene rij of kolom die hij gebruikt. In een stap met clues geldt
R-PLACE alleen tussen de personen die de gekozen clues noemen. Een rij- of kolomstap zegt "in deze rij (kolom) staat
precies één persoon" en telt niet als clue.

Met denkstappen van hoogstens twee clues is deze puzzel **niet** volledig op te lossen: er is een stap met drie clues
nodig. Als `makkelijk` haalt hij V-LOGIC en V-DIFFICULTY dus niet (D-3). Dit is de negatieve fixture van de set
(spec §7, Moeilijkheid). De deductie hierboven is daar niet mee in strijd: die combineert vrij, zoals in stap 2.

De denkstappen tot het vastloopt:

1. **Clue 0 van Anna** ("precies vier rijen boven Bas"). Anna staat in rij 0 of 1, Bas in rij 4 of 5.
2. **Clue 0 van Bas** ("precies één kolom rechts van Karin"). Bas staat niet in kolom 0, Karin niet in kolom 5.
3. **Clue 0 van Daan** ("boven Anna"). Anna staat hooguit in rij 1, dus Daan in rij 0 en Anna in rij 1.
4. **Rij 0.** Alle cellen van Daan liggen in rij 0, dus rij 0 valt af voor alle anderen.
5. **Rij 1.** Alle cellen van Anna liggen in rij 1, dus rij 1 valt af voor alle anderen.
6. **Clue 0 van Anna**, opnieuw. Anna staat in rij 1, dus Bas in rij 5: `[5, 1]` tot en met `[5, 5]`.
7. **Rij 5.** Alle cellen van Bas liggen in rij 5, dus rij 5 valt af voor alle anderen.
8. **Clue 0 van Karin** ("samen met Bas"). Bas staat in de Garage (`[5, 1]`) of de Kelder, dus Karin ook. De clue
   noemt Karin en Bas: op `[4, 1]` staat Karin in de kolom van Bas. Karin: `[3, 0]`, `[4, 0]`, `[4, 2]`, `[4, 3]`
   of `[4, 4]`.
9. **Clue 0 van Bas**, opnieuw. Karin staat in kolom 0, 2, 3 of 4, dus Bas in kolom 1, 3, 4 of 5.
10. **Clue 0 van Maud** ("niet onder Karin"). De clue noemt Maud en Karin, dus ze staan in verschillende rijen: Maud
    staat boven Karin. Karin staat hooguit in rij 4, dus rij 4 valt af voor Maud.
11. **Clue 0 van Bas en de moordregel**, samen. De gekozen clues noemen Bas, Karin en Victor. Bas en Karin staan
    samen in de Garage (Karin in kolom 0, Bas op `[5, 1]`) of samen in de Kelder. Victor staat niet op `[4, 0]` of
    `[4, 1]` (Garage): met Bas en Karin in de Garage zijn ze met z'n drieën, en in de Kelder staat Karin in rij 4,
    de rij van Victor.

Daarna streept geen rij, geen kolom en geen keuze van één of twee clues nog iets weg. De mogelijke cellen zijn dan:

| Persoon | Mogelijke cellen |
|---|---|
| Anna | `[1, 0]` `[1, 1]` `[1, 2]` `[1, 3]` `[1, 4]` `[1, 5]` |
| Bas | `[5, 1]` `[5, 3]` `[5, 4]` `[5, 5]` |
| Daan | `[0, 0]` `[0, 1]` `[0, 2]` `[0, 3]` `[0, 4]` `[0, 5]` |
| Karin | `[3, 0]` `[4, 0]` `[4, 2]` `[4, 3]` `[4, 4]` |
| Maud | `[2, 0]` `[2, 1]` `[2, 2]` `[2, 3]` `[2, 4]` `[2, 5]` `[3, 0]` `[3, 1]` `[3, 2]` `[3, 3]` `[3, 4]` `[3, 5]` |
| Victor | `[2, 0]` `[2, 1]` `[2, 2]` `[2, 3]` `[2, 4]` `[2, 5]` `[3, 0]` `[3, 1]` `[3, 2]` `[3, 3]` `[3, 4]` `[3, 5]` `[4, 2]` `[4, 3]` `[4, 4]` `[4, 5]` |

De test in `src/verifier/golden.test.ts` vergelijkt deze tabel met de uitkomst van de verifier.

### De stap met drie clues die verder komt

**Clue 0 van Bas, clue 1 van Daan ("was alleen") en de moordregel**, samen. Maud staat niet op `[2, 0]`
(Slaapkamer) en niet op `[2, 5]` (Atelier):

- Staat Maud op `[2, 0]`, dan staat Daan niet in de Slaapkamer (hij was alleen), dus in het Atelier. Anna staat dan
  niet in het Atelier, dus in de Slaapkamer, bij Maud.
- Victor kan dan nergens staan. In de Slaapkamer zijn ze met z'n drieën. In het Atelier staat hij bij Daan, die
  alleen was. In de Werkkamer is hij alleen. Bas en Karin staan samen in de Garage of samen in de Kelder (clue 0 van
  Bas): in hun kamer zijn ze met z'n drieën, en in de andere is Victor alleen.
- Voor `[2, 5]` geldt hetzelfde, met de Slaapkamer en het Atelier verwisseld.

Elk tweetal van deze drie clues mist iets. Zonder de clue van Bas kan één van Bas en Karin bij Victor in de Garage
staan. Zonder "Daan was alleen" kan Daan bij Maud in de Slaapkamer staan, en Victor met Anna in het Atelier. Zonder
de moordregel hoeft er niemand bij Victor te staan. Met drie clues per stap lossen de denkstappen de puzzel wel
volledig op.

## Nodige clue

**Clue 1 van Daan: "Was alleen."** Zonder die clue blijven de stappen 1 tot en met 3 staan. In stap 4 kan de persoon
bij Victor dan ook Daan zijn: Daan in de Slaapkamer op `[0, 1]` of `[0, 2]`, en Anna in het Atelier op `[1, 3]` of
`[1, 4]`. Stap 5 gaat dan zo: staan Karin en Bas in de kolommen 3 en 4, dan is er voor Anna geen kolom meer; staan ze
in 2 en 3, dan blijven de kolommen 1 en 4 over, voor Daan en Anna.

Alternatieve oplossing: Daan `[0, 1]`, Anna `[1, 4]`, Victor `[2, 0]`, Maud `[3, 5]`, Karin `[4, 2]`, Bas `[5, 3]`.
Moordenaar: Daan.

```
       c0      c1      c2      c3      c4      c5
  r0    .     Daan      .       .       .       .
  r1    .       .       .       .     Anna      .
  r2  Victor    .       .       .       .       .
  r3    .       .       .       .       .     Maud
  r4    .       .     Karin     .       .       .
  r5    .       .       .      Bas      .       .
```

Controle van de overgebleven clues: Anna staat vier rijen boven Bas; Bas staat één kolom rechts van Karin; Daan
staat boven Anna; Karin staat met Bas en Maud in de Kelder; Maud staat boven Karin; Victor is alleen met Daan in de
Slaapkamer. In de puzzel zelf keurt alleen clue 1 van Daan deze plaatsing af: Daan staat er bij Victor.

## Omgedraaide clue

**Clue 1 van Daan** wordt "Was niet alleen." De bekende oplossing schendt die clue. De puzzel heeft dan weer precies
één oplossing, maar een andere: de alternatieve oplossing hierboven, met Daan als moordenaar. De stappen 1 tot en met
3 blijven staan. Daan staat in rij 0, in de Slaapkamer of het Atelier. In het Atelier zou hij alleen met Anna kunnen
staan, maar dan is Victor alleen in de Slaapkamer. Dus Daan staat bij Victor, en de rest volgt zoals hierboven.
