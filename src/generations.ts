import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import type { Generate } from "./generated-test-puzzles.js";
import type { Difficulty } from "./model/puzzle.js";
import { PublicationError, generate as publish, type Published, type RejectedAttempt } from "./publish/generate.js";

/*
 * Roept `generate` (G-3) voor een lijst seeds aan, verdeeld over worker threads: één per
 * processorkern. De build (site-builder.ts) en de poort (daily-gate.ts) maken zo hun puzzels
 * tegelijk. `generate` is deterministisch (G-1), dus welke worker een seed krijgt maakt niets uit.
 *
 * De aanroeper vraagt de uitkomsten één voor één op, in de volgorde van zijn lijst. Welke worker
 * eerst klaar is, is daardoor nergens te zien: niet in de volgorde van de puzzels of de log, en
 * ook niet in welke fout de aanroeper als eerste tegenkomt.
 */

/** Eén aanroep `generate(seed, difficulty)`. */
export interface GenerationJob {
  seed: string;
  difficulty: Difficulty;
}

/** Wat één aanroep van `generate` opleverde: een puzzel of een gegooide waarde, en hoe lang dat duurde in hele milliseconden. */
export type Generation = { ms: number } & ({ published: Published } | { thrown: unknown });

/** De uitkomsten van een lijst aanroepen. Sluit hem altijd, ook na een fout: daarna draait er geen worker meer. */
export interface Generations {
  /** De uitkomst van de volgende aanroep, in de volgorde van de lijst. */
  next(): Promise<Generation>;
  close(): Promise<void>;
}

/**
 * De bovengrens van het aantal workers. De runners in CI en de ontwikkelserver hebben 4 kernen. Op
 * een machine met meer kernen houdt de grens het geheugen binnen de perken, ook als tests een paar
 * builds naast elkaar draaien: een build met vier workers gebruikt ongeveer 600 MB.
 */
export const MAX_WORKERS = 4;

const WORKER_URL = new URL("./generations-worker.js", import.meta.url);

/** Roept `generate` aan en vangt en meet de uitkomst. */
export function runGeneration({ seed, difficulty }: GenerationJob, generate: Generate = publish): Generation {
  const start = performance.now();
  const elapsed = (): number => Math.round(performance.now() - start);
  try {
    const published = generate(seed, difficulty);
    return { published, ms: elapsed() };
  } catch (thrown) {
    return { thrown, ms: elapsed() };
  }
}

/**
 * Start de aanroepen van `jobs`, tegelijk in workers. Met een eigen `generate`, alleen in tests,
 * draaien ze in deze thread, elk pas als `next` erom vraagt: een functie kan niet naar een worker.
 */
export function startGenerations(jobs: readonly GenerationJob[], generate?: Generate): Generations {
  if (generate === undefined) return startInWorkers(jobs);
  let index = 0;
  return {
    next: async () => runGeneration(jobAt(jobs, index++), generate),
    close: async () => {},
  };
}

function jobAt(jobs: readonly GenerationJob[], index: number): GenerationJob {
  const job = jobs[index];
  if (job === undefined) throw new RangeError(`er zijn maar ${jobs.length} aanroepen van generate`);
  return job;
}

/**
 * Elke worker krijgt steeds de volgende seed van de lijst. Crasht een worker of stopt hij
 * voortijdig, dan is dat de uitkomst van de seed waar hij mee bezig was, net als een onverwachte
 * fout uit `generate`; er komt geen nieuwe worker. De seeds ervoor zijn dan al uitgedeeld en houden
 * hun eigen uitkomst. Na een onverwachte fout of een crash krijgt geen enkele worker nog een seed. Seeds
 * erna kunnen dus zonder uitkomst blijven: de aanroeper moet bij een onverwachte fout stoppen.
 */
function startInWorkers(jobs: readonly GenerationJob[]): Generations {
  const resolvers: Array<(generation: Generation) => void> = [];
  const outcomes = jobs.map(() => new Promise<Generation>((resolve) => resolvers.push(resolve)));
  let assigned = 0;
  let asked = 0;

  const startWorker = (): Worker => {
    const worker = new Worker(WORKER_URL);
    let current: number | undefined;
    const assign = (): void => {
      current = assigned < jobs.length ? assigned++ : undefined;
      if (current === undefined) void worker.terminate();
      else worker.postMessage(jobAt(jobs, current));
    };
    const crash = (thrown: unknown): void => {
      if (current === undefined) return;
      resolvers[current]?.({ thrown, ms: 0 });
      current = undefined;
      assigned = jobs.length;
    };
    worker.on("message", (message: GenerationMessage) => {
      if (current !== undefined) resolvers[current]?.(fromMessage(jobAt(jobs, current), message));
      // Een onverwachte fout: de aanroeper stopt erop, dus begint geen enkele worker nog aan een seed.
      if ("thrown" in message) assigned = jobs.length;
      assign();
    });
    worker.on("error", crash);
    worker.on("messageerror", crash);
    worker.on("exit", (code) => crash(new Error(`de worker stopte voortijdig, met code ${code}`)));
    assign();
    return worker;
  };

  const workers = Array.from({ length: Math.min(MAX_WORKERS, availableParallelism(), jobs.length) }, startWorker);
  return {
    next: async () => {
      jobAt(jobs, asked);
      return outcomes[asked++] as Promise<Generation>;
    },
    close: async () => {
      assigned = jobs.length;
      await Promise.all(workers.map((worker) => worker.terminate()));
    },
  };
}

/**
 * Een `Generation` als bericht van een worker. Een bericht bewaart van een fout de melding, de
 * stack en de oorzaak, maar niet haar klasse, een eigen naam en eigen velden. Daarom gaat een
 * afkeuring van G-3 als haar pogingen mee, en bij een andere fout de naam en de velden apart.
 */
export type GenerationMessage = { ms: number } & (
  | { published: Published }
  | { rejected: RejectedAttempt[] }
  | { thrown: unknown; name?: string; fields?: object }
);

export function toMessage(generation: Generation): GenerationMessage {
  if (!("thrown" in generation)) return generation;
  const { thrown, ms } = generation;
  if (thrown instanceof PublicationError) return { rejected: thrown.rejected, ms };
  return thrown instanceof Error ? { thrown, name: thrown.name, fields: { ...thrown }, ms } : { thrown, ms };
}

export function fromMessage({ seed }: GenerationJob, message: GenerationMessage): Generation {
  const { ms } = message;
  if ("published" in message) return { published: message.published, ms };
  if ("rejected" in message) return { thrown: new PublicationError(seed, message.rejected), ms };
  const { thrown, name, fields } = message;
  if (thrown instanceof Error) {
    Object.assign(thrown, fields);
    if (thrown.name !== name) Object.defineProperty(thrown, "name", { value: name, configurable: true, writable: true });
  }
  return { thrown, ms };
}
