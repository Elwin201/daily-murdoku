import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { ALLOWED_TOOLS } from "./command.js";
import { SCREENSHOT_AFTER, stepScreenshotFile, stepScreenshotName, stepScreenshots } from "./step-screenshots.js";

/*
 * De screenshot na elke stap van de exploratieve E2E (besluit V75): een tussenstuk tussen Claude
 * Code en Playwright-MCP laat na elke tool-aanroep die de pagina kan veranderen zelf een
 * screenshot maken, met als bestandsnaam het id van de tool-aanroep. Het antwoord daarop gaat
 * nooit naar het model, en de agent krijgt zijn eigen antwoord pas als de screenshot er is.
 */

type Message = Record<string, unknown> & { id?: unknown; method?: string; params?: Record<string, unknown> };

function harness(timeoutMs = 1_000) {
  const toServer: Message[] = [];
  const toClient: Message[] = [];
  const proxy = stepScreenshots(
    { toServer: (line) => toServer.push(JSON.parse(line)), toClient: (line) => toClient.push(JSON.parse(line)) },
    { timeoutMs },
  );
  const client = (message: Message) => proxy.fromClient(JSON.stringify({ jsonrpc: "2.0", ...message }));
  const server = (message: Message) => proxy.fromServer(JSON.stringify({ jsonrpc: "2.0", ...message }));
  return { toServer, toClient, client, server, proxy };
}

const call = (id: number, name: string, toolUseId?: string): Message => ({
  id,
  method: "tools/call",
  params: { name, arguments: { target: "e1" }, ...(toolUseId === undefined ? {} : { _meta: { "claudecode/toolUseId": toolUseId, progressToken: id } }) },
});
const answer = (id: unknown, text = "ok"): Message => ({ id, result: { content: [{ type: "text", text }] } });

test("V75: na een klik vraagt het tussenstuk een screenshot van de hele pagina, met het id van de tool-aanroep als naam, en pas daarna krijgt de agent zijn antwoord", () => {
  const h = harness();
  h.client(call(7, "browser_click", "toolu_01ABC"));
  assert.deepEqual(h.toServer.map((message) => message.id), [7], "de aanroep zelf gaat ongewijzigd door");
  h.server(answer(7, "klik"));
  assert.equal(h.toClient.length, 0, "het antwoord op de klik wacht op de screenshot");
  const shot = h.toServer[1]!;
  assert.equal(shot.method, "tools/call");
  assert.deepEqual(shot.params, { name: "browser_take_screenshot", arguments: { type: "png", fullPage: true, filename: "stappen/toolu_01ABC.png" } });
  h.server(answer(shot.id, "### Result\n- [Screenshot of full page](stappen/toolu_01ABC.png)"));
  // Alleen het antwoord op de klik gaat naar de agent; dat op de screenshot nooit.
  assert.deepEqual(h.toClient, [{ jsonrpc: "2.0", ...answer(7, "klik") }]);
});

test("V75: na elke tool die de pagina kan veranderen komt een screenshot; na kijken (snapshot, screenshot, wachten) niet", () => {
  for (const name of SCREENSHOT_AFTER) {
    const h = harness();
    h.client(call(1, name, "toolu_x"));
    h.server(answer(1));
    assert.equal(h.toServer.at(-1)?.method, "tools/call", name);
    assert.equal((h.toServer.at(-1)?.params as { name?: string } | undefined)?.name, "browser_take_screenshot", name);
  }
  for (const name of ["browser_snapshot", "browser_take_screenshot", "browser_wait_for"]) {
    const h = harness();
    h.client(call(1, name, "toolu_x"));
    h.server(answer(1));
    assert.equal(h.toServer.length, 1, name);
    assert.equal(h.toClient.length, 1, name);
  }
});

test("V75: de tools met een screenshot zijn de toegestane tools die de pagina kunnen veranderen: klikken, toetsen, typen, navigeren, terug, aanwijzen en een dialoog", () => {
  assert.deepEqual([...SCREENSHOT_AFTER].sort(), [
    "browser_click",
    "browser_handle_dialog",
    "browser_hover",
    "browser_navigate",
    "browser_navigate_back",
    "browser_press_key",
    "browser_type",
  ]);
  for (const name of SCREENSHOT_AFTER) assert.ok(ALLOWED_TOOLS.includes(`mcp__playwright__${name}`), name);
});

test("V75: ook na een mislukte klik komt een screenshot, en een mislukte screenshot houdt het antwoord niet tegen", () => {
  const h = harness();
  h.client(call(3, "browser_click", "toolu_fout"));
  h.server({ id: 3, result: { content: [{ type: "text", text: "### Error\nref niet gevonden" }], isError: true } });
  const shot = h.toServer[1]!;
  assert.equal((shot.params as { name?: string }).name, "browser_take_screenshot");
  h.server({ id: shot.id, error: { code: -32603, message: "modal state" } });
  assert.equal(h.toClient.length, 1);
  assert.equal(h.toClient[0]!.id, 3);
});

test("V75: blijft de screenshot uit, dan krijgt de agent zijn antwoord na de tijdgrens, en een te laat antwoord op de screenshot gaat niet naar de agent", async () => {
  const h = harness(50);
  h.client(call(4, "browser_navigate", "toolu_traag"));
  h.server(answer(4));
  assert.equal(h.toClient.length, 0);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.deepEqual(h.toClient.map((message) => message.id), [4]);
  h.server(answer(h.toServer[1]!.id));
  assert.deepEqual(h.toClient.map((message) => message.id), [4]);
});

test("V75: zonder bruikbaar id van de tool-aanroep krijgt de screenshot een volgnummer, nooit een naam uit de aanroep zelf", () => {
  for (const id of [undefined, "../../geheim", "a/b", "", "x".repeat(200)]) {
    const h = harness();
    h.client(call(1, "browser_click", id));
    h.server(answer(1));
    const filename = (h.toServer[1]!.params as { arguments: { filename: string } }).arguments.filename;
    assert.match(filename, /^stappen\/zonder-id-\d+\.png$/, String(id));
  }
});

test("ALG: alle andere berichten gaan ongewijzigd en in volgorde door, ook regels die geen JSON zijn, meldingen en verzoeken van de server", () => {
  const lines: string[] = [];
  const raw = stepScreenshots({ toServer: (line) => lines.push(`S ${line}`), toClient: (line) => lines.push(`C ${line}`) });
  const initialize = JSON.stringify({ jsonrpc: "2.0", id: 0, method: "initialize", params: {} });
  raw.fromClient(initialize);
  raw.fromClient("geen json");
  raw.fromServer(JSON.stringify({ jsonrpc: "2.0", method: "notifications/tools/list_changed" }));
  raw.fromServer(JSON.stringify({ jsonrpc: "2.0", id: 5, method: "roots/list" }));
  raw.fromClient(JSON.stringify({ jsonrpc: "2.0", id: 5, result: { roots: [] } }));
  raw.fromServer(JSON.stringify({ jsonrpc: "2.0", id: 0, result: {} }));
  assert.deepEqual(lines, [
    `S ${initialize}`,
    "S geen json",
    `C ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/tools/list_changed" })}`,
    `C ${JSON.stringify({ jsonrpc: "2.0", id: 5, method: "roots/list" })}`,
    `S ${JSON.stringify({ jsonrpc: "2.0", id: 5, result: { roots: [] } })}`,
    `C ${JSON.stringify({ jsonrpc: "2.0", id: 0, result: {} })}`,
  ]);
});

test("V75: de naam van een screenshot na een stap volgt uit het id van de tool-aanroep en het stapnummer", () => {
  assert.equal(stepScreenshotFile("toolu_01JNgoT9BwPwBZTUahHnfwK4"), "stappen/toolu_01JNgoT9BwPwBZTUahHnfwK4.png");
  assert.equal(stepScreenshotFile("../x"), undefined);
  assert.equal(stepScreenshotName(7), "stappen/stap-007.png");
  assert.equal(stepScreenshotName(123), "stappen/stap-123.png");
});

test("V75: als los programma zet het tussenstuk de berichten per regel door naar de server en terug, en maakt het de screenshot-aanroep zelf", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "explore-proxy-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const log = join(dir, "server.jsonl");
  const server = join(dir, "server.mjs");
  writeFileSync(
    server,
    [
      'import { appendFileSync } from "node:fs";',
      'import { createInterface } from "node:readline";',
      "createInterface({ input: process.stdin }).on('line', (line) => {",
      `  appendFileSync(${JSON.stringify(log)}, line + "\\n");`,
      "  const message = JSON.parse(line);",
      '  if (message.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "antwoord op " + message.params.name }] } }) + "\\n");',
      "});",
    ].join("\n"),
  );
  const proxy = fileURLToPath(new URL("./mcp-proxy.js", import.meta.url));
  const child = spawn(process.execPath, [proxy, process.execPath, server], { stdio: ["pipe", "pipe", "inherit"] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const send = async (message: Message): Promise<Message> => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
    const next = await lines.next();
    return JSON.parse(String(next.value)) as Message;
  };
  assert.equal((await send(call(1, "browser_click", "toolu_een"))).id, 1);
  assert.equal((await send(call(2, "browser_snapshot", "toolu_twee"))).id, 2);
  child.stdin.end();
  const code = await new Promise((resolve) => child.on("close", resolve));
  assert.equal(code, 0, "het tussenstuk stopt als de server stopt");
  const seen = readFileSync(log, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Message);
  assert.deepEqual(
    seen.map((message) => [(message.params as { name: string }).name, (message.params as { arguments: { filename?: string } }).arguments.filename]),
    [
      ["browser_click", undefined],
      ["browser_take_screenshot", "stappen/toolu_een.png"],
      ["browser_snapshot", undefined],
    ],
  );
});

test("V75: komt de screenshot niet binnen de tijdgrens, dan meldt het tussenstuk hem als mogelijk te laat; een screenshot op tijd niet", async () => {
  const late: string[] = [];
  const sent: Message[] = [];
  const h = stepScreenshots(
    { toServer: (line) => sent.push(JSON.parse(line)), toClient: () => undefined },
    { timeoutMs: 50, onLate: (file) => late.push(file) },
  );
  h.fromClient(JSON.stringify({ jsonrpc: "2.0", ...call(1, "browser_click", "toolu_optijd") }));
  h.fromClient(JSON.stringify({ jsonrpc: "2.0", ...call(2, "browser_click", "toolu_traag") }));
  h.fromServer(JSON.stringify({ jsonrpc: "2.0", ...answer(1) }));
  h.fromServer(JSON.stringify({ jsonrpc: "2.0", ...answer(2) }));
  const shots = sent.filter((message) => (message.params as { name?: string }).name === "browser_take_screenshot");
  h.fromServer(JSON.stringify({ jsonrpc: "2.0", ...answer(shots[0]!.id) }));
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.deepEqual(late, ["stappen/toolu_traag.png"]);
  // Komt het antwoord op de screenshot daarna alsnog, dan verandert er niets.
  h.fromServer(JSON.stringify({ jsonrpc: "2.0", ...answer(shots[1]!.id) }));
  assert.deepEqual(late, ["stappen/toolu_traag.png"]);
});

test("V75: als los programma schrijft het tussenstuk met --te-laat de naam van elke te late screenshot in dat bestand, één per regel", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "explore-proxy-laat-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const server = join(dir, "server.mjs");
  // Deze server antwoordt op alles behalve op een screenshot.
  writeFileSync(
    server,
    [
      'import { createInterface } from "node:readline";',
      "createInterface({ input: process.stdin }).on('line', (line) => {",
      "  const message = JSON.parse(line);",
      '  if (message.id !== undefined && message.params.name !== "browser_take_screenshot") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: "ok" }] } }) + "\\n");',
      "});",
    ].join("\n"),
  );
  const lateLog = join(dir, "te-laat.txt");
  const proxy = fileURLToPath(new URL("./mcp-proxy.js", import.meta.url));
  const child = spawn(process.execPath, [proxy, "--te-laat", lateLog, "--tijdgrens-ms", "50", process.execPath, server], { stdio: ["pipe", "pipe", "inherit"] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...call(1, "browser_click", "toolu_traag") })}\n`);
  assert.equal(JSON.parse(String((await lines.next()).value)).id, 1);
  child.stdin.end();
  await new Promise((resolve) => child.on("close", resolve));
  assert.equal(readFileSync(lateLog, "utf8"), "stappen/toolu_traag.png\n");
});
