import { parentPort } from "node:worker_threads";
import { runGeneration, toMessage, type GenerationJob } from "./generations.js";

/*
 * De worker van generations.ts: krijgt steeds één seed, roept `generate` aan en stuurt de uitkomst
 * terug. generations.ts stopt hem als er geen seed meer is.
 */
parentPort?.on("message", (job: GenerationJob) => {
  const generation = runGeneration(job);
  try {
    parentPort?.postMessage(toMessage(generation));
  } catch (cause) {
    // Een gegooide waarde die niet in een bericht past, bijvoorbeeld een fout met een functie als veld.
    if (!("thrown" in generation)) throw cause;
    const { thrown, ms } = generation;
    const copy = new Error(thrown instanceof Error ? thrown.message : String(thrown));
    if (thrown instanceof Error) Object.assign(copy, { name: thrown.name, stack: thrown.stack });
    parentPort?.postMessage(toMessage({ thrown: copy, ms }));
  }
});
