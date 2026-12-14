# Golden fixture `tuinhuis-4x4`

Een 4×4-puzzel met drie kamers en één plant. Cellen staan als `[r, c]`, vanaf 0 geteld (R-GRID-3).
De zinnen bij de clues zijn een leeshulp; de clue zelf staat in `tuinhuis-4x4.puzzle.json`.

## Plattegrond

`K` = Keuken, `H` = Hal, `S` = Serre. `*` = plant (blokkerend, R-OBJ-1).

```
       c0  c1  c2  c3
  r0    K   K   K   K
  r1    H   H   S   S
  r2    H   H   S*  S
  r3    H   S   S   S
```

## Personen en clues

| Persoon | Geslacht | Rol | Clues |
|---|---|---|---|
| Bram | m | verdachte | 0: "Stond naast een plant." (C-BESIDE `plant`) · 1: "Was samen met een vrouw." (C-WITH-GENDER `v`) |
| Emma | v | slachtoffer | "Was alleen met de moordenaar." (R-KILL-1) |
| Noor | v | verdachte | 0: "Stond niet in een hoek van de kamer." (C-ROOM-CORNER, ontkend) |
| Thijs | m | verdachte | 0: "Stond precies drie rijen boven Bram." (C-OFFSET `boven`, Bram, `k = 3`) |

Er zijn geen globale clues.

Bij R-CLUE-9: behalve Bram zijn er twee vrouwen (Emma en Noor), dus "samen met een vrouw" wijst niet vanzelf het
slachtoffer aan.

## Oplossing

Thijs `[0, 1]`, Emma `[1, 3]`, Noor `[2, 0]`, Bram `[3, 2]`. **Moordenaar: Bram.**

```
       c0     c1     c2     c3
  r0    .     Thijs   .      .
  r1    .      .      .     Emma
  r2   Noor    .      *      .
  r3    .      .     Bram    .
```

## Deductie

1. **Thijs staat in rij 0, Bram in rij 3.** Thijs stond precies drie rijen boven Bram. Op vier rijen kan dat maar op
   één manier.
2. **Bram staat op `[3, 2]`.** Naast de plant op `[2, 2]` liggen, in dezelfde kamer (de Serre), alleen `[1, 2]`,
   `[2, 3]` en `[3, 2]`. De cel `[2, 1]` grenst ook aan de plant, maar hoort bij de Hal en ligt er dus niet naast
   (§4.1). Bram staat in rij 3, dus op `[3, 2]`.
3. **Noor staat in rij 2, Emma in rij 1.** Voor Noor en Emma blijven de rijen 1 en 2 over. In rij 1 is elke cel een
   hoek van zijn kamer: boven elke cel ligt de muur met de Keuken, en `[1, 0]` en `[1, 3]` liggen aan de rand,
   `[1, 1]` en `[1, 2]` aan de muur tussen Hal en Serre. Noor stond niet in een hoek, dus Noor staat in rij 2 en
   Emma in rij 1.
4. **Noor staat op `[2, 0]` of `[2, 3]`.** In rij 2 is `[2, 2]` de plant. `[2, 1]` is een hoek van de Hal (rechts de
   muur met de Serre, onder de muur met `[3, 1]`). `[2, 0]` en `[2, 3]` zijn geen hoek: ze hebben wel een rand
   opzij, maar boven en onder ligt een cel van dezelfde kamer.
5. **Noor staat op `[2, 0]`.** Stel dat Noor op `[2, 3]` staat, in de Serre. Dan zijn de kolommen 2 (Bram) en 3
   (Noor) bezet en staat Emma op `[1, 0]` of `[1, 1]`, in de Hal. Daar is zij alleen: Noor en Bram staan in de
   Serre, Thijs in de Keuken. Dat schendt R-KILL-1. Dus Noor staat op `[2, 0]`, in de Hal.
6. **Emma staat op `[1, 3]`.** Bram staat in de Serre en was samen met een vrouw. Noor staat in de Hal, dus die
   vrouw is Emma. Emma staat dus in rij 1 van de Serre: `[1, 2]` of `[1, 3]`. Kolom 2 is van Bram, dus `[1, 3]`.
7. **Thijs staat op `[0, 1]`.** Alleen kolom 1 is nog vrij.
8. **Bram is de moordenaar.** In de Serre staan precies Emma en Bram (R-KILL-1, R-KILL-2).

Elke stap was gedwongen, dus de oplossing is uniek.

## Denkstappen (k = 2)

Dit zijn de denkstappen van spec §6.2 waarmee de verifier V-LOGIC en V-DIFFICULTY beoordeelt (S-4). Bij elke stap
staan de gebruikte clues (hoogstens twee, D-3), of de ene rij of kolom die hij gebruikt. In een stap met clues geldt
R-PLACE alleen tussen de personen die de gekozen clues noemen. Een rij- of kolomstap zegt "in deze rij (kolom) staat
precies één persoon" en telt niet als clue.

Elke stap hieronder gebruikt hoogstens één clue. De puzzel is dus `makkelijk` (D-3; er is geen lagere graad, D-5).

1. **Clue 0 van Bram** ("naast een plant"). Bram staat op `[1, 2]`, `[2, 3]` of `[3, 2]`.
2. **Clue 0 van Noor** ("niet in een hoek"). Noor staat op `[0, 1]`, `[0, 2]`, `[2, 0]`, `[2, 3]` of `[3, 2]`: de andere
   cellen zijn een hoek van hun kamer, of de plant.
3. **Clue 0 van Thijs** ("precies drie rijen boven Bram"). Thijs staat in rij 0 en Bram in rij 3, dus Bram op `[3, 2]`.
   De clue noemt Thijs en Bram, dus Thijs staat niet in kolom 2: `[0, 0]`, `[0, 1]` of `[0, 3]`.
4. **Rij 0.** Alle cellen van Thijs liggen in rij 0, dus rij 0 valt af voor Emma en Noor. Noor: `[2, 0]`, `[2, 3]` of
   `[3, 2]`.
5. **Rij 1.** Alleen Emma heeft nog een cel in rij 1, dus Emma staat in rij 1.
6. **Rij 3.** De cel van Bram ligt in rij 3, dus rij 3 valt af voor Noor: `[2, 0]` of `[2, 3]`.
7. **Kolom 2.** De cel van Bram ligt in kolom 2, dus kolom 2 valt af voor Emma: `[1, 0]`, `[1, 1]` of `[1, 3]`.
8. **De moordregel.** Noor staat niet op `[2, 3]`: dan staan Noor en Bram in de Serre. Emma is daar dan met z'n
   drieën, en in de Hal is zij alleen (Thijs staat in de Keuken). Noor staat op `[2, 0]`.
9. **Kolom 0.** De cel van Noor ligt in kolom 0, dus kolom 0 valt af voor Emma (`[1, 1]` of `[1, 3]`) en voor Thijs
   (`[0, 1]` of `[0, 3]`).
10. **Clue 1 van Bram** ("samen met een vrouw"). Bram staat in de Serre en Noor in de Hal, dus Emma staat in de Serre:
    `[1, 3]`.
11. **Kolom 3.** De cel van Emma ligt in kolom 3, dus kolom 3 valt af voor Thijs: `[0, 1]`.

Elke persoon heeft nu één cel: Thijs `[0, 1]`, Emma `[1, 3]`, Noor `[2, 0]`, Bram `[3, 2]`. Dat is de oplossing.

## Nodige clue

**Clue 1 van Bram: "Was samen met een vrouw."** Zonder die clue vervalt stap 6. De stappen 1 tot en met 5 blijven
staan: Thijs in rij 0, Bram op `[3, 2]`, Noor op `[2, 0]`, Emma in rij 1 en niet in kolom 0 of 2. Emma kan dan ook op
`[1, 1]` staan, in de Hal bij Noor. Dan staan er precies twee personen in de Hal, en is Noor de moordenaar.

Alternatieve oplossing: Thijs `[0, 3]`, Emma `[1, 1]`, Noor `[2, 0]`, Bram `[3, 2]`. Moordenaar: Noor.

```
       c0     c1     c2     c3
  r0    .      .      .     Thijs
  r1    .     Emma    .      .
  r2   Noor    .      *      .
  r3    .      .     Bram    .
```

Controle van de overgebleven clues: Thijs staat drie rijen boven Bram; Bram staat naast de plant; Noor staat niet in
een hoek; Emma is alleen met Noor. In de puzzel zelf keurt alleen clue 1 van Bram deze plaatsing af: Bram is er
alleen in de Serre.

## Omgedraaide clue

**Clue 0 van Thijs** wordt "Stond niet precies drie rijen boven Bram." De bekende oplossing schendt die clue. Bij het
narekenen met de verifier heeft de puzzel dan meer dan één oplossing.
