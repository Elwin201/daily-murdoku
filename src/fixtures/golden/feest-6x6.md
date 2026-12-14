# Golden fixture `feest-6x6`

Een 6×6-puzzel met vier kamers, clues over wie bij wie in de kamer was en de globale clue "geen lege kamer". Cellen
staan als `[r, c]`, vanaf 0 geteld (R-GRID-3). De zinnen bij de clues zijn een leeshulp; de clue zelf staat in
`feest-6x6.puzzle.json`.

## Plattegrond

`B` = Bar, `K` = Keuken, `Z` = Balzaal, `H` = Hal.
`k` = kruk (bezetbaar), `t` = tafel van twee cellen, `p` = plant, `s` = standbeeld, `i` = piano (alle vier
blokkerend).

```
       c0  c1  c2  c3  c4  c5
  r0    B   Bk  B   K   K   K
  r1    B   Bk  B   Kt  Kt  K
  r2    Z   Z   Z   Z   Hp  H
  r3    Z   Z   Zs  Z   H   H
  r4    Z   Z   Z   Z   H   H
  r5    Z   Zi  Z   Z   H   H
```

## Personen en clues

| Persoon | Geslacht | Rol | Clues |
|---|---|---|---|
| Eva | v | slachtoffer | "Was alleen met de moordenaar." (R-KILL-1) |
| Femke | v | verdachte | 0: "Zat op een kruk." (C-ON `stool`) |
| Joost | m | verdachte | 0: "Stond naast een piano." (C-BESIDE `piano`) |
| Koen | m | verdachte | 0: "Was niet samen met een vrouw." (C-WITH-GENDER `v`, ontkend) |
| Ruben | m | verdachte | 0: "Was alleen met Tess." (C-ALONE-WITH Tess) · 1: "Stond in de vijfde rij." (C-ROW `k = 4`) |
| Tess | v | verdachte | 0: "Stond in een hoek van de kamer." (C-ROOM-CORNER) |

Globale clues:

| # | Clue |
|---|---|
| 0 | "Er was geen lege kamer." (G-NO-EMPTY) |

Bij R-CLUE-9: behalve Koen zijn er drie vrouwen (Eva, Femke en Tess).

## Oplossing

Koen `[0, 3]`, Femke `[1, 1]`, Tess `[2, 5]`, Eva `[3, 0]`, Ruben `[4, 4]`, Joost `[5, 2]`.
**Moordenaar: Joost.**

```
       c0      c1      c2      c3      c4      c5
  r0    .       k       .     Koen      .       .
  r1    .     Femke     .       t       t       .
  r2    .       .       .       .       p     Tess
  r3   Eva      .       s       .       .       .
  r4    .       .       .       .     Ruben     .
  r5    .       i     Joost     .       .       .
```

## Deductie

1. **In de Bar en de Keuken staat elk één persoon, in de Balzaal en de Hal elk twee.** De Bar en de Keuken vullen
   samen precies de rijen 0 en 1. In twee rijen staan twee personen (R-PLACE-1), en geen kamer was leeg: dus één in
   de Bar en één in de Keuken. De andere vier staan in de Balzaal en de Hal. Eva's kamer bevat precies twee personen
   (R-KILL-1); dat is dus de Balzaal of de Hal, en dan staan er in de andere ook twee.
2. **Ruben en Tess staan samen in de ene kamer van twee, Eva en haar moordenaar in de andere.** Ruben was alleen met
   Tess: hun kamer bevat precies twee personen, dus het is de Balzaal of de Hal. Eva kan daar niet bij staan.
3. **Koen staat alleen.** Koen was niet samen met een vrouw. Hij staat dus niet bij Eva en niet bij Tess, en dan
   blijven de Bar en de Keuken over.
4. **Femke staat alleen in de Bar, Koen alleen in de Keuken, en Joost is de moordenaar.** Femke zat op een kruk, en
   beide krukken staan in de Bar. Zij is dus de ene persoon in de Bar, en Koen de ene in de Keuken. Voor de plek naast
   Eva blijft alleen Joost over.
5. **Koen staat op `[0, 3]`.** De Hal is twee kolommen breed (4 en 5) en bevat twee personen; die bezetten dus kolom
   4 en kolom 5. In de Keuken (kolom 3 tot en met 5) blijft voor Koen kolom 3 over. `[1, 3]` is een tafel.
6. **Femke staat op `[1, 1]`.** De krukken staan op `[0, 1]` en `[1, 1]`. Rij 0 is van Koen.
7. **Joost staat op `[5, 0]` of `[5, 2]`; Eva en Joost staan dus in de Balzaal, Ruben en Tess in de Hal.** Naast de
   piano op `[5, 1]` liggen `[4, 1]`, `[5, 0]` en `[5, 2]`, alle drie in de Balzaal. Kolom 1 is van Femke.
8. **Tess staat op `[2, 5]`, Ruben op `[4, 4]`.** De hoeken van de Hal zijn `[2, 4]`, `[2, 5]`, `[5, 4]` en `[5, 5]`;
   de cellen in rij 3 en 4 hebben boven en onder een cel van de Hal. Rij 5 is van Joost, dus Tess staat in rij 2.
   `[2, 4]` is een plant, dus Tess staat op `[2, 5]`. Ruben stond in rij 4 van de Hal en kolom 5 is van Tess:
   `[4, 4]`.
9. **Eva staat op `[3, 0]`, Joost op `[5, 2]`.** Voor Eva is alleen rij 3 nog vrij. De vrije kolommen zijn 0 en 2.
   `[3, 2]` is een standbeeld, dus Eva staat op `[3, 0]` en Joost in kolom 2.
10. **Joost is de moordenaar.** In de Balzaal staan precies Eva en Joost (R-KILL-1, R-KILL-2).

Elke stap was gedwongen, dus de oplossing is uniek.

## Denkstappen (k = 2)

Dit zijn de denkstappen van spec §6.2 waarmee de verifier V-LOGIC en V-DIFFICULTY beoordeelt (S-4). Bij elke stap
staan de gebruikte clues (hoogstens twee, D-3), of de ene rij of kolom die hij gebruikt. In een stap met clues geldt
R-PLACE alleen tussen de personen die de gekozen clues noemen. Een rij- of kolomstap zegt "in deze rij (kolom) staat
precies één persoon" en telt niet als clue.

Stap 14 combineert twee clues; elke andere stap gebruikt er hoogstens één. De puzzel is dus `makkelijk` (D-3), en
het is de fixture die precies `k = 2` vraagt: met één clue per stap loopt het vast vóór stap 14.

1. **Clue 0 van Femke** ("op een kruk"). Femke staat op `[0, 1]` of `[1, 1]`.
2. **Kolom 1.** Alle cellen van Femke liggen in kolom 1, dus kolom 1 valt af voor alle anderen.
3. **Clue 0 van Joost** ("naast een piano"). Naast de piano liggen `[4, 1]`, `[5, 0]` en `[5, 2]`; kolom 1 is van
   Femke. Joost staat op `[5, 0]` of `[5, 2]`.
4. **Rij 5.** Alle cellen van Joost liggen in rij 5, dus rij 5 valt af voor alle anderen.
5. **Clue 0 van Koen** ("niet samen met een vrouw"). Femke staat in de Bar, dus Koen niet.
6. **Clue 0 van Ruben** ("alleen met Tess"). In hun kamer staan alleen zij tweeën. Dat is niet de Bar (Femke) en niet
   de Balzaal (Joost), dus de Keuken of de Hal. De clue noemt Ruben en Tess, dus ze staan in verschillende rijen en
   kolommen: `[0, 5]` valt af, want de enige keukencel buiten rij 0 is `[1, 5]`, in dezelfde kolom. Ruben en Tess
   staan elk op `[0, 3]`, `[0, 4]`, `[1, 5]`, `[2, 5]`, `[3, 4]`, `[3, 5]`, `[4, 4]` of `[4, 5]`.
7. **Clue 1 van Ruben** ("vijfde rij"). Ruben staat op `[4, 4]` of `[4, 5]`.
8. **Rij 4.** Alle cellen van Ruben liggen in rij 4, dus rij 4 valt af voor alle anderen.
9. **Clue 0 van Ruben** ("alleen met Tess"), opnieuw. Ruben staat in de Hal, dus Tess ook: `[2, 5]`, `[3, 4]` of
   `[3, 5]`. Verder staat er niemand in de Hal: die drie cellen vallen af voor Eva en Koen.
10. **Clue 0 van Tess** ("in een hoek"). Van haar drie cellen is alleen `[2, 5]` een hoek van de Hal. Tess staat op
    `[2, 5]`.
11. **Rij 2.** De cel van Tess ligt in rij 2, dus rij 2 valt af voor alle anderen.
12. **Kolom 5.** De cel van Tess ligt in kolom 5, dus kolom 5 valt af voor alle anderen. Ruben staat op `[4, 4]`.
13. **Kolom 4.** De cel van Ruben ligt in kolom 4, dus kolom 4 valt af voor alle anderen. Eva: `[0, 0]`, `[0, 2]`,
    `[0, 3]`, `[1, 0]`, `[1, 2]`, `[3, 0]` of `[3, 3]`. Koen: `[0, 3]`, `[3, 0]` of `[3, 3]`.
14. **De moordregel en clue 0 van Koen** ("niet samen met een vrouw"), samen. De gekozen clues noemen Eva en Koen, dus
    tussen hen geldt R-PLACE.
    - Eva staat niet op `[0, 3]` (Keuken). Alleen Koen kan daar nog bij haar staan, maar hij was niet samen met een
      vrouw.
    - Eva staat niet op `[3, 3]` (Balzaal). Joost staat altijd in de Balzaal, dus Koen staat er dan niet: Koen op
      `[0, 3]`, in de kolom van Eva.

    Met alleen de moordregel blijven beide cellen staan: dan mag Koen in de cel of de kolom van Eva staan, en telt
    zijn eigen clue niet mee. Eva: `[0, 0]`, `[0, 2]`, `[1, 0]`, `[1, 2]` of `[3, 0]`.
15. **Kolom 3.** Alleen Koen heeft nog een cel in kolom 3, dus Koen staat op `[0, 3]` of `[3, 3]`.
16. **Globale clue 0** ("geen lege kamer"). Alleen Koen kan nog in de Keuken staan: Eva in de Bar of de Balzaal, Femke
    in de Bar, Joost in de Balzaal, Ruben en Tess in de Hal. Koen staat op `[0, 3]`.
17. **Rij 0.** De cel van Koen ligt in rij 0, dus rij 0 valt af voor alle anderen. Femke staat op `[1, 1]`. Eva:
    `[1, 0]`, `[1, 2]` of `[3, 0]`.
18. **Rij 1.** De cel van Femke ligt in rij 1, dus rij 1 valt af voor Eva: `[3, 0]`.
19. **Kolom 0.** De cel van Eva ligt in kolom 0, dus kolom 0 valt af voor Joost: `[5, 2]`.

Elke persoon heeft nu één cel: Koen `[0, 3]`, Femke `[1, 1]`, Tess `[2, 5]`, Eva `[3, 0]`, Ruben `[4, 4]`,
Joost `[5, 2]`. Dat is de oplossing.

## Nodige clue

**Clue 1 van Ruben: "Stond in de vijfde rij."** Zonder die clue blijven de stappen 1 tot en met 7 staan, en ook Tess
op `[2, 5]` (stap 8 gebruikt daarvoor alleen de hoek, de plant en rij 5 van Joost). Ruben staat dan in kolom 4 van de
Hal, in rij 3 of rij 4. Staat hij op `[3, 4]`, dan staat Eva in rij 4 van de Balzaal, in kolom 0 of 2, en Joost in
rij 5 in de andere kolom. Er staat geen object in de weg.

Alternatieve oplossing: Koen `[0, 3]`, Femke `[1, 1]`, Tess `[2, 5]`, Ruben `[3, 4]`, Eva `[4, 0]`, Joost `[5, 2]`.
Moordenaar: Joost.

```
       c0      c1      c2      c3      c4      c5
  r0    .       k       .     Koen      .       .
  r1    .     Femke     .       t       t       .
  r2    .       .       .       .       p     Tess
  r3    .       .       s       .     Ruben     .
  r4   Eva      .       .       .       .       .
  r5    .       i     Joost     .       .       .
```

Controle van de overgebleven clues: Femke zit op een kruk; Joost staat naast de piano; Koen is alleen in de Keuken;
Ruben is alleen met Tess in de Hal; Tess staat in een hoek van de Hal; in elke kamer staat iemand; Eva is alleen met
Joost in de Balzaal. In de puzzel zelf keurt alleen clue 1 van Ruben deze plaatsing af: Ruben staat er in rij 3.

Er is nog een derde oplossing zonder deze clue: dezelfde, met Eva op `[4, 2]` en Joost op `[5, 0]`.

## Omgedraaide clue

**Clue 0 van Tess** wordt "Stond niet in een hoek van de kamer." De bekende oplossing schendt die clue. Bij het
narekenen met de verifier heeft de puzzel dan meer dan één oplossing.
