import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { stepScreenshotFile, stepScreenshots } from "./step-screenshots.js";

/*
 * Aanvulling op de tests van het tussenstuk tussen Claude Code en Playwright-MCP (story F9,
 * besluit V75): gelijktijdige aanroepen, berichten die over chunkgrenzen vallen, en een antwoord
 * op de screenshot dat nooit naar de agent gaat, ook niet bij een fout, een time-out of een
 * dubbel antwoord. Geen model, geen browser: een nagemaakte server.
 */

type Message = Record<string, unknown> & { id?: unknown; method?: string; params?: Record<string, any> };

function harness(timeoutMs = 1_000) {
  const toServer: Message[] = [];
  const toClient: Message[] = [];
  const proxy = stepScreenshots(
    { toServer: (line) => toServer.push(JSON.parse(line)), toClient: (line) => toClient.push(JSON.parse(line)) },
    { timeoutMs },
  );
  return {
    toServer,
    toClient,
    client: (message: Message) => proxy.fromClient(JSON.stringify({ jsonrpc: "2.0", ...message })),
    server: (message: Message) => proxy.fromServer(JSON.stringify({ jsonrpc: "2.0", ...message })),
    shots: () => toServer.filter((message) => message.params?.name === "browser_take_screenshot"),
  };
}

const call = (id: unknown, name: string, toolUseId?: unknown): Message => ({
  id,
  method: "tools/call",
  params: { name, arguments: {}, ...(toolUseId === undefined ? {} : { _meta: { "claudecode/toolUseId": toolUseId } }) },
});
const answer = (id: unknown, text = "ok"): Message => ({ id, result: { content: [{ type: "text", text }] } });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// --- Gelijktijdige aanroepen ----------------------------------------------------------------------

test("V75: gelijktijdige aanroepen krijgen elk hun eigen screenshot met hun eigen naam, en elk antwoord wacht alleen op zijn eigen screenshot", () => {
  const h = harness();
  h.client(call(1, "browser_click", "toolu_a"));
  h.client(call(2, "browser_hover", "toolu_b"));
  h.client(call(3, "browser_snapshot", "toolu_c"));
  // De server antwoordt in een andere volgorde dan de aanroepen.
  h.server(answer(2, "hover"));
  h.server(answer(3, "snapshot"));
  h.server(answer(1, "klik"));
  assert.deepEqual(h.toClient.map((message) => message.id), [3], "een snapshot wacht op niets");
  const shots = h.shots();
  assert.equal(shots.length, 2);
  assert.deepEqual(shots.map((shot) => shot.params!.arguments.filename), ["stappen/toolu_b.png", "stappen/toolu_a.png"]);
  assert.equal(new Set(shots.map((shot) => shot.id)).size, 2, "elke screenshot-aanroep heeft een eigen id");
  // Het antwoord op de tweede screenshot geeft alleen het antwoord op de klik vrij.
  h.server(answer(shots[1]!.id));
  assert.deepEqual(h.toClient.map((message) => message.id), [3, 1]);
  h.server(answer(shots[0]!.id));
  assert.deepEqual(h.toClient.map((message) => message.id), [3, 1, 2]);
  assert.deepEqual(h.toClient.map((message) => (message.result as { content: { text: string }[] }).content[0]!.text), ["snapshot", "klik", "hover"]);
});

test("V75: een id als tekst en hetzelfde id als getal zijn twee verschillende aanroepen", () => {
  const h = harness();
  h.client(call("1", "browser_click", "toolu_a"));
  h.server(answer(1, "ander antwoord"));
  assert.deepEqual(h.toClient.map((message) => message.id), [1], "een antwoord op een ander id gaat ongewijzigd door");
  assert.equal(h.shots().length, 0);
  h.server(answer("1"));
  assert.equal(h.shots().length, 1);
  assert.deepEqual(h.toClient.map((message) => message.id), [1]);
});

test("V75: een verzoek van de server met hetzelfde id als een lopende aanroep is geen antwoord: het gaat door zonder screenshot", () => {
  const h = harness();
  h.client(call(7, "browser_click", "toolu_a"));
  h.server({ id: 7, method: "roots/list" });
  assert.equal(h.shots().length, 0);
  assert.deepEqual(h.toClient.map((message) => message.method), ["roots/list"]);
  h.server(answer(7));
  assert.equal(h.shots().length, 1, "het echte antwoord krijgt daarna wel zijn screenshot");
});

test("V75: een tools/call zonder id (melding) krijgt geen screenshot en vergiftigt de volgende aanroep niet", () => {
  const h = harness();
  h.client({ method: "tools/call", params: { name: "browser_click", arguments: {}, _meta: { "claudecode/toolUseId": "toolu_a" } } });
  h.client(call(1, "browser_navigate", "toolu_b"));
  h.server(answer(1));
  assert.deepEqual(h.shots().map((shot) => shot.params!.arguments.filename), ["stappen/toolu_b.png"]);
});

test("V75: een antwoord met een JSON-RPC-fout op een klik krijgt ook een screenshot, en gaat daarna ongewijzigd door", () => {
  const h = harness();
  h.client(call(5, "browser_click", "toolu_a"));
  h.server({ id: 5, error: { code: -32000, message: "kapot" } });
  assert.equal(h.shots().length, 1);
  h.server(answer(h.shots()[0]!.id));
  assert.deepEqual(h.toClient, [{ jsonrpc: "2.0", id: 5, error: { code: -32000, message: "kapot" } }]);
});

// --- Het antwoord op de screenshot gaat nooit naar de agent ---------------------------------------

test("V75: een tweede antwoord op dezelfde screenshot geeft het antwoord van de agent niet twee keer, en een eigen id zonder aanroep lekt niet", () => {
  const h = harness();
  h.client(call(1, "browser_click", "toolu_a"));
  h.server(answer(1));
  const id = h.shots()[0]!.id;
  h.server(answer(id));
  h.server(answer(id));
  h.server({ id, error: { code: -1, message: "nog een" } });
  h.server(answer("explore-step-screenshot-999"));
  assert.deepEqual(h.toClient.map((message) => message.id), [1]);
});

test("V75: na een normaal antwoord op de screenshot komt de time-out niet nog eens met hetzelfde antwoord", async () => {
  const h = harness(40);
  h.client(call(1, "browser_click", "toolu_a"));
  h.server(answer(1));
  h.server(answer(h.shots()[0]!.id));
  await sleep(120);
  assert.deepEqual(h.toClient.map((message) => message.id), [1]);
});

test("V75: bij gelijktijdige aanroepen heeft elke screenshot zijn eigen time-out, en is het antwoord van de screenshot nooit voor de agent", async () => {
  const h = harness(150);
  h.client(call(1, "browser_click", "toolu_a"));
  h.client(call(2, "browser_click", "toolu_b"));
  h.server(answer(1));
  await sleep(100);
  h.server(answer(2));
  await sleep(100); // 200 ms: de eerste is voorbij zijn tijdgrens, de tweede (loopt tot 250 ms) niet
  assert.deepEqual(h.toClient.map((message) => message.id), [1]);
  h.server(answer(h.shots()[1]!.id, "te laat of op tijd, maar nooit voor de agent"));
  assert.deepEqual(h.toClient.map((message) => message.id), [1, 2]);
  h.server(answer(h.shots()[0]!.id, "te laat"));
  await sleep(150);
  assert.deepEqual(h.toClient.map((message) => message.id), [1, 2]);
});

test("V75: zonder eigen tijdgrens wacht de agent hoogstens een paar tientallen seconden op een screenshot, en niet meteen af", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const toClient: unknown[] = [];
  const proxy = stepScreenshots({ toServer: () => undefined, toClient: (line) => toClient.push(JSON.parse(line)) });
  proxy.fromClient(JSON.stringify({ jsonrpc: "2.0", ...call(1, "browser_click", "toolu_a") }));
  proxy.fromServer(JSON.stringify({ jsonrpc: "2.0", ...answer(1) }));
  t.mock.timers.tick(1_000);
  assert.equal(toClient.length, 0, "een screenshot van de hele pagina krijgt meer dan een seconde");
  t.mock.timers.tick(29_000);
  assert.equal(toClient.length, 1, "de agent wacht niet langer dan 30 seconden");
});

// --- Bestandsnamen -------------------------------------------------------------------------------

test("V75: elk id dat geen veilige bestandsnaam is, geeft een volgnummer als naam en nooit een pad buiten de map stappen", () => {
  const unsafe: unknown[] = ["a.b", "a b", "a\\b", "..", ".", "x\ny", "é", "a\u0000b", "%2e%2e", "toolu/../../x", 5, ["toolu_a"], null, { a: 1 }, "x".repeat(101)];
  for (const id of unsafe) {
    const h = harness();
    h.client(call(1, "browser_click", id));
    h.server(answer(1));
    const filename = h.shots()[0]!.params!.arguments.filename as string;
    assert.match(filename, /^stappen\/zonder-id-\d+\.png$/, JSON.stringify(id));
  }
  // De grens ligt bij 100 tekens.
  assert.equal(stepScreenshotFile("x".repeat(100)), `stappen/${"x".repeat(100)}.png`);
  assert.equal(stepScreenshotFile("x".repeat(101)), undefined);
  assert.equal(stepScreenshotFile("A-z_0-9"), "stappen/A-z_0-9.png");
});

test("V75: aanroepen zonder bruikbaar id krijgen elk een andere naam, zodat de ene screenshot de andere niet overschrijft", () => {
  const h = harness();
  h.client(call(1, "browser_click"));
  h.client(call(2, "browser_click", "../x"));
  h.client(call(3, "browser_press_key", ""));
  for (const id of [1, 2, 3]) h.server(answer(id));
  const names = h.shots().map((shot) => shot.params!.arguments.filename);
  assert.equal(new Set(names).size, 3, names.join());
});

// --- Het echte programma: chunkgrenzen, gelijktijdig, fouten --------------------------------------

/** Een nagemaakte MCP-server: logt elke regel, antwoordt, en schrijft zijn uitvoer in zelfgekozen stukken. */
function fakeServer(dir: string): { script: string; log: string } {
  const log = join(dir, "server.jsonl");
  const script = join(dir, "server.mjs");
  writeFileSync(
    script,
    [
      'import { appendFileSync } from "node:fs";',
      'import { createInterface } from "node:readline";',
      `const log = ${JSON.stringify(log)};`,
      'const mode = process.env.FAKE_MODE ?? "";',
      "const out = [];",
      "let flushing = false;",
      // Alles in één stroom, in stukken van 7 bytes, zodat regels en tekens over chunkgrenzen vallen.
      "const flush = async () => {",
      "  if (flushing) return; flushing = true;",
      "  while (out.length > 0) {",
      "    const bytes = Buffer.from(out.shift());",
      "    if (mode.includes('chunks')) { for (let i = 0; i < bytes.length; i += 7) { process.stdout.write(bytes.subarray(i, i + 7)); await new Promise((r) => setTimeout(r, 2)); } }",
      "    else process.stdout.write(bytes);",
      "  }",
      "  flushing = false;",
      "};",
      "createInterface({ input: process.stdin }).on('line', (line) => {",
      '  appendFileSync(log, line + "\\n");',
      "  const message = JSON.parse(line);",
      "  if (message.id === undefined) return;",
      "  const name = message.params?.name;",
      "  if (name === 'browser_take_screenshot') {",
      "    if (mode.includes('shot-silent')) return;",
      "    if (mode.includes('shot-error')) { out.push(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: 'geen screenshot' } }) + '\\n'); flush(); return; }",
      "  }",
      '  const text = "antwoord op " + name + " \\u00e9\\u{1F600}\\u4e2d " + (message.params?._meta?.["claudecode/toolUseId"] ?? "");',
      "  out.push(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { content: [{ type: 'text', text }] } }) + '\\n');",
      "  flush();",
      "});",
    ].join("\n"),
  );
  return { script, log };
}

interface Running {
  child: ChildProcess;
  received: Message[];
  send(data: string | Buffer): void;
  waitFor(count: number, ms?: number): Promise<void>;
  exit: Promise<number | null>;
}

function startProxy(t: { after(fn: () => void): void }, dir: string, env: Record<string, string> = {}): Running & { serverLog: () => Message[] } {
  const { script, log } = fakeServer(dir);
  const proxy = fileURLToPath(new URL("./mcp-proxy.js", import.meta.url));
  const child = spawn(process.execPath, [proxy, process.execPath, script], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, ...env } });
  t.after(() => child.kill("SIGKILL"));
  const received: Message[] = [];
  const raw: string[] = [];
  createInterface({ input: child.stdout }).on("line", (line) => {
    raw.push(line);
    received.push(JSON.parse(line) as Message);
  });
  const exit = new Promise<number | null>((resolve) => child.on("close", resolve));
  return {
    child,
    received,
    send: (data) => child.stdin!.write(data),
    waitFor: async (count, ms = 5_000) => {
      const end = Date.now() + ms;
      while (received.length < count && Date.now() < end) await sleep(10);
      assert.ok(received.length >= count, `na ${ms} ms zijn er ${received.length} van de ${count} berichten binnen`);
    },
    exit,
    serverLog: () =>
      readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Message),
  };
}

const line = (message: Message): string => `${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`;
const textOf = (message: Message): string => (message.result as { content: { text: string }[] }).content[0]!.text;

test("V75: berichten die over chunkgrenzen vallen (twee regels in één stuk, een regel in stukken, een teken midden in zijn bytes) komen in beide richtingen heel en in volgorde aan", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "explore-proxy-chunks-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const p = startProxy(t, dir, { FAKE_MODE: "chunks" });
  const first = Buffer.from(line(call(1, "browser_click", "toolu_een")));
  const second = Buffer.from(line(call(2, "browser_snapshot", "toolu_twee")));
  const third = Buffer.from(line(call(3, "browser_navigate", "toolu_drie")));
  // Eerst één regel in drie stukken, met een pauze midden in het bericht en midden in een toolUseId.
  const cut = first.indexOf("toolu_een") + 3;
  p.send(first.subarray(0, 5));
  await sleep(20);
  p.send(first.subarray(5, cut));
  await sleep(20);
  // Dan het eind van de eerste, de hele tweede en het begin van de derde in één stuk.
  p.send(Buffer.concat([first.subarray(cut), second, third.subarray(0, 10)]));
  await sleep(20);
  p.send(third.subarray(10));
  // 3 antwoorden van de agent; de screenshots (2 stuks) gaan nooit naar de agent.
  await p.waitFor(3);
  await sleep(150);
  assert.equal(p.received.length, 3, `er kwam een bericht te veel bij de agent: ${JSON.stringify(p.received.map((m) => m.id))}`);
  assert.deepEqual(p.received.map((message) => message.id).sort(), [1, 2, 3]);
  const byId = new Map(p.received.map((message) => [message.id, textOf(message)]));
  assert.equal(byId.get(1), "antwoord op browser_click é\u{1F600}中 toolu_een");
  assert.equal(byId.get(2), "antwoord op browser_snapshot é\u{1F600}中 toolu_twee");
  assert.equal(byId.get(3), "antwoord op browser_navigate é\u{1F600}中 toolu_drie");
  const names = p.serverLog().map((message) => `${message.params!.name}:${message.params!.arguments.filename ?? ""}`);
  assert.deepEqual(
    names.filter((name) => name.startsWith("browser_take_screenshot")).sort(),
    ["browser_take_screenshot:stappen/toolu_drie.png", "browser_take_screenshot:stappen/toolu_een.png"],
  );
  assert.equal(names.length, 5, names.join());
  p.child.stdin!.end();
  assert.equal(await p.exit, 0);
});

test("V75: gelijktijdige aanroepen via het echte programma: elk antwoord komt één keer aan, geen enkel antwoord op een screenshot", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "explore-proxy-gelijk-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const p = startProxy(t, dir);
  p.send(
    [1, 2, 3, 4, 5, 6].map((id) => line(call(id, id % 2 === 0 ? "browser_click" : "browser_press_key", `toolu_${id}`))).join(""),
  );
  await p.waitFor(6);
  await sleep(150);
  assert.deepEqual(p.received.map((message) => message.id).sort(), [1, 2, 3, 4, 5, 6]);
  for (const message of p.received) assert.match(textOf(message), /^antwoord op browser_(click|press_key) /, "een screenshot-antwoord lekte door");
  const files = p.serverLog().flatMap((message) => (message.params!.name === "browser_take_screenshot" ? [message.params!.arguments.filename] : []));
  assert.deepEqual(files.sort(), [1, 2, 3, 4, 5, 6].map((id) => `stappen/toolu_${id}.png`));
  p.child.stdin!.end();
  assert.equal(await p.exit, 0);
});

test("V75: een fout van de server op de screenshot laat het originele antwoord alsnog door, en geeft de fout niet aan de agent", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "explore-proxy-fout-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const p = startProxy(t, dir, { FAKE_MODE: "shot-error" });
  p.send(line(call(1, "browser_click", "toolu_a")));
  await p.waitFor(1);
  await sleep(100);
  assert.equal(p.received.length, 1);
  assert.equal(p.received[0]!.error, undefined);
  assert.match(textOf(p.received[0]!), /^antwoord op browser_click/);
  p.child.stdin!.end();
  assert.equal(await p.exit, 0);
});

test("V75: stopt de server met een foutcode, dan stopt het tussenstuk met dezelfde code; een programma dat niet start geeft code 1 met een melding", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "explore-proxy-exit-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const proxy = fileURLToPath(new URL("./mcp-proxy.js", import.meta.url));
  const crash = join(dir, "crash.mjs");
  writeFileSync(crash, "process.exit(3);");
  const run = (args: string[]) =>
    new Promise<{ code: number | null; stderr: string }>((resolve) => {
      const child = spawn(process.execPath, [proxy, ...args], { stdio: ["pipe", "pipe", "pipe"] });
      let stderr = "";
      child.stderr!.on("data", (chunk) => (stderr += String(chunk)));
      child.on("close", (code) => resolve({ code, stderr }));
    });
  assert.equal((await run([process.execPath, crash])).code, 3);
  const missing = await run([join(dir, "bestaat-niet")]);
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /kon niet starten/);
  assert.equal((await run([])).code, 2);
});
