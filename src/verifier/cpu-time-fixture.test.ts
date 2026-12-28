import { test } from "node:test";
import assert from "node:assert/strict";
import { measureCpuTime } from "./cpu-time-fixture.js";

/** Laat deze thread stilstaan zonder te rekenen, zoals een thread die op een core wacht. */
function standStill(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Laat deze thread minstens `ms` rekenen, gemeten met de rekentijd van de thread zelf. */
function compute(ms: number): void {
  const start = process.threadCpuUsage();
  let used = 0;
  while (used < ms * 1000) {
    const { user, system } = process.threadCpuUsage(start);
    used = user + system;
  }
}

test("ALG: measureCpuTime telt stilstaan niet mee in de rekentijd, wel in de kloktijd", () => {
  const { cpuMs, wallMs } = measureCpuTime(() => standStill(500));
  assert.ok(wallMs >= 490, `kloktijd ${wallMs} ms`);
  assert.ok(cpuMs < 250, `rekentijd ${cpuMs} ms`);
});

test("ALG: measureCpuTime telt rekenen mee in de rekentijd, zodat een traag algoritme opvalt, en geeft de uitkomst door", () => {
  const { result, cpuMs } = measureCpuTime(() => {
    compute(200);
    return "klaar";
  });
  assert.equal(result, "klaar");
  assert.ok(cpuMs >= 190, `rekentijd ${cpuMs} ms`);
});
