import { localOptions, runLocal } from "./local.js";

/*
 * De volle property-test op de eigen machine, alle seeds: `npm run test:property:local`
 * (local.ts). Eindigt met code 1 als een shard of het rapport over de hele set faalt.
 */
process.exitCode = await runLocal(localOptions(process.env));
