# Golden fixture `landhuis-6x6`

Een 6×6-puzzel met zes kamers, vooral clues over de eigen cel, en twee globale clues. Cellen staan als `[r, c]`,
vanaf 0 geteld (R-GRID-3). De zinnen bij de clues zijn een leeshulp; de clue zelf staat in
`landhuis-6x6.puzzle.json`.

## Plattegrond

`W` = Woonkamer, `K` = Keuken, `H` = Hal, `B` = Bibliotheek, `E` = Eetkamer, `S` = Serre.
`t` = tafel (blokkerend), `b` = bank van twee cellen (bezetbaar), `f` = fauteuil (bezetbaar).

```
       c0  c1  c2  c3  c4  c5
  r0    W   W   W   K   Kt  K
  r1    W   Wb  Wb  K   K   K
  r2    W   W   H   H   K   K
  r3    B   B   H   H   S   S
  r4    B   Bf  H   E   E   S
  r5    B   B   E   Et  E   S
```

## Personen en clues

| Persoon | Geslacht | Rol | Clues |
|---|---|---|---|
| Henk | m | verdachte | 0: "Stond naast een tafel." (C-BESIDE `table`) |
| Julia | v | verdachte | 0: "Was in de Hal." (C-ROOM `hal`) |
| Lotte | v | slachtoffer | "Was alleen met de moordenaar." (R-KILL-1) |
| Lucas | m | verdachte | 0: "Zat in een fauteuil." (C-ON `armchair`) |
| Pieter | m | verdachte | 0: "Stond in de vijfde kolom." (C-COL `k = 4`) |
| Sophie | v | verdachte | 0: "Zat op een bank." (C-ON `sofa`) |

Globale clues:

| # | Clue |
|---|---|
| 0 | "Niemand was in de Eetkamer." (G-EMPTY-ROOM `eetkamer`) |
| 1 | "Er was precies één persoon in de Keuken." (G-COUNT-ROOM `keuken`, `k = 1`) |

## Oplossing

Henk `[0, 5]`, Sophie `[1, 2]`, Julia `[2, 3]`, Pieter `[3, 4]`, Lucas `[4, 1]`, Lotte `[5, 0]`.
**Moordenaar: Lucas.**

```
       c0      c1      c2      c3      c4      c5
  r0    .       .       .       .       t      Henk
  r1    .       .     Sophie    .       .       .
  r2    .       .       .     Julia     .       .
  r3    .       .       .       .     Pieter    .
  r4    .     Lucas     .       .       .       .
  r5  Lotte     .       .       t       .       .
```

## Deductie

1. **Lucas staat op `[4, 1]`.** Dat is de enige fauteuil.
2. **Sophie staat op `[1, 2]`.** De bank beslaat `[1, 1]` en `[1, 2]`. Kolom 1 is van Lucas.
3. **Julia staat op `[2, 3]` of `[3, 3]`.** De Hal bestaat uit `[2, 2]`, `[2, 3]`, `[3, 2]`, `[3, 3]` en `[4, 2]`.
   Kolom 2 is van Sophie. Julia staat dus in kolom 3.
4. **Pieter staat op `[2, 4]` of `[3, 4]`.** In kolom 4 is `[0, 4]` een tafel, rij 1 is van Sophie en rij 4 van
   Lucas. `[5, 4]` ligt in de Eetkamer, en daar was niemand.
5. **Henk staat op `[0, 5]`.** Naast de tafel op `[0, 4]` liggen in de Keuken `[0, 3]`, `[0, 5]` en `[1, 4]`. Naast
   de tafel op `[5, 3]` liggen `[4, 3]`, `[5, 2]` en `[5, 4]`, alle drie in de Eetkamer, en daar was niemand. Rij 1 is
   van Sophie en kolom 3 van Julia. Blijft `[0, 5]`, in de Keuken.
6. **Pieter staat op `[3, 4]`, Julia op `[2, 3]`.** In de Keuken was precies één persoon, en dat is Henk. `[2, 4]`
   ligt in de Keuken, dus Pieter staat op `[3, 4]`, in de Serre. Rij 3 is dan van Pieter, dus Julia staat op
   `[2, 3]`.
7. **Lotte staat op `[5, 0]`.** Alleen rij 5 en kolom 0 zijn nog vrij.
8. **Lucas is de moordenaar.** Lotte staat in de Bibliotheek. Daar staat ook Lucas (`[4, 1]`) en verder niemand:
   Henk staat in de Keuken, Sophie in de Woonkamer, Julia in de Hal en Pieter in de Serre (R-KILL-1, R-KILL-2).

Elke stap was gedwongen, dus de oplossing is uniek.

## Denkstappen (k = 2)

Dit zijn de denkstappen van spec §6.2 waarmee de verifier V-LOGIC en V-DIFFICULTY beoordeelt (S-4). Bij elke stap
staan de gebruikte clues (hoogstens twee, D-3), of de ene rij of kolom die hij gebruikt. In een stap met clues geldt
R-PLACE alleen tussen de personen die de gekozen clues noemen. Een rij- of kolomstap zegt "in deze rij (kolom) staat
precies één persoon" en telt niet als clue.

Elke stap hieronder gebruikt hoogstens één clue. De puzzel is dus `makkelijk` (D-3; er is geen lagere graad, D-5).

1. **Clue 0 van Henk** ("naast een tafel"). Henk staat op `[0, 3]`, `[0, 5]` of `[1, 4]` (Keuken), of op `[4, 3]`,
   `[5, 2]` of `[5, 4]` (Eetkamer).
2. **Clue 0 van Julia** ("in de hal"). Julia staat op `[2, 2]`, `[2, 3]`, `[3, 2]`, `[3, 3]` of `[4, 2]`.
3. **Clue 0 van Lucas** ("in een fauteuil"). Lucas staat op `[4, 1]`.
4. **Kolom 1.** De cel van Lucas ligt in kolom 1, dus kolom 1 valt af voor alle anderen.
5. **Rij 4.** De cel van Lucas ligt in rij 4, dus rij 4 valt af voor alle anderen. Henk verliest `[4, 3]`, Julia
   `[4, 2]`.
6. **Clue 0 van Pieter** ("vijfde kolom"). Pieter staat op `[1, 4]`, `[2, 4]`, `[3, 4]` of `[5, 4]`; `[0, 4]` is een
   tafel en rij 4 is van Lucas.
7. **Kolom 4.** Alle cellen van Pieter liggen in kolom 4, dus kolom 4 valt af voor alle anderen. Henk: `[0, 3]`,
   `[0, 5]` of `[5, 2]`.
8. **Clue 0 van Sophie** ("op een bank"). De bank is `[1, 1]` en `[1, 2]`; kolom 1 is van Lucas. Sophie staat op
   `[1, 2]`.
9. **Rij 1.** De cel van Sophie ligt in rij 1, dus rij 1 valt af voor alle anderen. Pieter: `[2, 4]`, `[3, 4]` of
   `[5, 4]`.
10. **Kolom 2.** De cel van Sophie ligt in kolom 2, dus kolom 2 valt af voor alle anderen. Henk: `[0, 3]` of `[0, 5]`.
    Julia: `[2, 3]` of `[3, 3]`.
11. **Kolom 3.** Alle cellen van Julia liggen in kolom 3, dus kolom 3 valt af voor alle anderen. Henk staat op
    `[0, 5]`.
12. **Rij 0.** De cel van Henk ligt in rij 0, dus rij 0 valt af voor Lotte.
13. **Kolom 5.** De cel van Henk ligt in kolom 5, dus kolom 5 valt af voor Lotte. Voor Lotte zijn nu de kolommen 1
    tot en met 5 en de rijen 0, 1 en 4 afgevallen: `[2, 0]`, `[3, 0]` of `[5, 0]`.
14. **Globale clue 0** ("niemand in de eetkamer"). Pieter staat niet op `[5, 4]`: `[2, 4]` of `[3, 4]`.
15. **Rij 5.** Alleen Lotte heeft nog een cel in rij 5, dus Lotte staat op `[5, 0]`.
16. **Globale clue 1** ("precies één persoon in de keuken"). Henk staat in de Keuken, dus Pieter niet: `[3, 4]`.
17. **Rij 3.** De cel van Pieter ligt in rij 3, dus rij 3 valt af voor Julia: `[2, 3]`.

Elke persoon heeft nu één cel: Henk `[0, 5]`, Sophie `[1, 2]`, Julia `[2, 3]`, Pieter `[3, 4]`, Lucas `[4, 1]`,
Lotte `[5, 0]`. Dat is de oplossing.

## Nodige clue

**Globale clue 1: "Er was precies één persoon in de Keuken."** Zonder die clue vervalt stap 6. De stappen 1 tot en met
5 blijven staan: Pieter staat op `[2, 4]` of `[3, 4]`, Julia op `[2, 3]` of `[3, 3]`, in verschillende rijen. Pieter
kan dan ook op `[2, 4]` staan, in de Keuken bij Henk, met Julia op `[3, 3]`. Stap 7 en 8 gaan daarna net zo.

Alternatieve oplossing: Henk `[0, 5]`, Sophie `[1, 2]`, Pieter `[2, 4]`, Julia `[3, 3]`, Lucas `[4, 1]`,
Lotte `[5, 0]`. Moordenaar: Lucas.

```
       c0      c1      c2      c3      c4      c5
  r0    .       .       .       .       t      Henk
  r1    .       .     Sophie    .       .       .
  r2    .       .       .       .     Pieter    .
  r3    .       .       .     Julia     .       .
  r4    .     Lucas     .       .       .       .
  r5  Lotte     .       .       t       .       .
```

Controle van de overgebleven clues: Henk staat naast de tafel op `[0, 4]`; Julia staat in de Hal; Lucas zit in de
fauteuil; Pieter staat in kolom 4; Sophie zit op de bank; de Eetkamer is leeg; Lotte is alleen met Lucas in de
Bibliotheek. In de puzzel zelf keurt alleen globale clue 1 deze plaatsing af: in de Keuken staan er Henk en Pieter.

## Omgedraaide clue

**Clue 0 van Pieter** wordt "Stond niet in de vijfde kolom." De bekende oplossing schendt die clue. De puzzel heeft
dan geen oplossing meer: de stappen 1, 2, 3 en 5 blijven staan, dus voor Pieter en Lotte blijven de kolommen 0 en 4
over en Lotte moet in kolom 4. Op `[2, 4]` staat zij met Henk in de Keuken (dan zijn daar twee personen), op `[3, 4]`
is zij alleen in de Serre, en `[5, 4]` ligt in de lege Eetkamer.
