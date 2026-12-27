import { runDailyGate } from "./daily-gate.js";

/*
 * De pipeline-poort voor de puzzels van de dag: `npm run gate:daily` (spec §7, rij
 * "Pipeline-poort"; story 6f). In de pipeline is dat de job `daily-gate`, waar beide deploys
 * op wachten.
 *
 * Het script maakt de makkelijke en de gemiddelde puzzel van vandaag (de Amsterdamse datum van
 * dit moment, G-2) en van de 29 dagen erna (besluit V86), en logt per puzzel de datum, de seed,
 * de poging en de duur in milliseconden. Het schrijft geen bestand en toont geen puzzel of
 * oplossing. Heeft een datum in een van beide graden geen goedgekeurde puzzel (G-3), dan staan de redenen in de log en eindigt het script met code 1. Een
 * onverwachte fout van de generator is een bug: die komt als fout naar buiten, en het script
 * eindigt ook dan met een code die niet 0 is.
 */
const { ok } = await runDailyGate({ instant: new Date(), log: (line) => console.log(line) });
if (!ok) process.exitCode = 1;
