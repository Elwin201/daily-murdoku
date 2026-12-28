/*
 * Meethulp voor tests die bewaken dat een algoritme niet uit de hand loopt. Ze meten de
 * rekentijd van het eigen proces en niet de kloktijd: de testbestanden draaien naast elkaar in
 * eigen processen, en op een drukke machine telt kloktijd ook het wachten op een core mee.
 */

export interface Measured<T> {
  result: T;
  /** De rekentijd (user en system) van het hele proces, dus ook van zijn hulpthreads zoals de garbage collector. */
  cpuMs: number;
  /** De kloktijd, alleen om in een diagnose te tonen. */
  wallMs: number;
}

/** Voert `run` uit en meet hoeveel rekentijd en kloktijd dat kostte. */
export function measureCpuTime<T>(run: () => T): Measured<T> {
  const wallStart = performance.now();
  const cpuStart = process.cpuUsage();
  const result = run();
  const { user, system } = process.cpuUsage(cpuStart);
  return { result, cpuMs: (user + system) / 1000, wallMs: performance.now() - wallStart };
}
