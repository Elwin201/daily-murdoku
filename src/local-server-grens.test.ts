import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { Agent, request, type IncomingHttpHeaders, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLocalServer } from "./local-server.js";

/*
 * Aanvulling op local-server.test.ts: de randen van de lokale server voor de E2E-tests.
 * Verzoeken gaan ruw de deur uit (`http.request` met een eigen pad, of een `net`-socket),
 * want `fetch` en `new URL` halen `..` en `%2e%2e` al weg voordat de server iets ziet.
 * De tijdelijke map heeft naast `public/` een package.json, een map `public-geheim/`
 * (zelfde beginletters als de root) en een geheim bestand, die nooit naar buiten mogen.
 */
const SECRET = "geheim-buiten-public";

const dir = mkdtempSync(join(tmpdir(), "local-server-grens-"));
let server: Server;
let port: number;

const BLOB = Buffer.from(Array.from({ length: 512 }, (_, i) => i % 256));
const GROOT = Buffer.from(Array.from({ length: 2 * 1024 * 1024 }, (_, i) => (i * 31) & 0xff));
const INDEX = "<title>Start</title><p>é — ü</p>";

before(async () => {
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: SECRET }));
  await writeFile(join(dir, "geheim.txt"), SECRET);
  await mkdir(join(dir, "public-geheim"));
  await writeFile(join(dir, "public-geheim", "geheim.txt"), SECRET);
  const pub = join(dir, "public");
  await mkdir(join(pub, "sub"), { recursive: true });
  await mkdir(join(pub, "leeg-map"));
  await writeFile(join(pub, "index.html"), INDEX);
  await writeFile(join(pub, "sub", "index.html"), "<title>Sub</title>");
  await writeFile(join(pub, "sub", "pagina.html"), "<title>Pagina</title>");
  await writeFile(join(pub, "a b.txt"), "spatie");
  await writeFile(join(pub, "café.txt"), "accent");
  await writeFile(join(pub, "blob.bin"), BLOB);
  await writeFile(join(pub, "groot.bin"), GROOT);
  await writeFile(join(pub, "leeg.txt"), "");
  await writeFile(join(pub, "app.js"), "export const x = 1;");
  await writeFile(join(pub, "lettertype.woff2"), BLOB);
  await writeFile(join(pub, "zonder-extensie"), "x");
  await writeFile(join(pub, "wijzig.txt"), "eerste");

  server = createLocalServer(pub);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
});

interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

/** Vraagt `path` ongewijzigd op. Antwoordt de server niet binnen 5 s, dan faalt de test. */
function ask(path: string, method = "GET", agent?: Agent): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method, agent }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }),
      );
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error(`geen antwoord op ${method} ${path} binnen 5 s`)));
    req.end();
  });
}

/** Stuurt `text` letterlijk over een socket en geeft alles terug wat de server antwoordt. */
function rawExchange(text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: "127.0.0.1", port });
    const chunks: Buffer[] = [];
    socket.setTimeout(5000, () => socket.destroy(new Error("geen antwoord binnen 5 s")));
    socket.on("data", (chunk: Buffer) => chunks.push(chunk));
    socket.on("error", reject);
    socket.on("close", () => resolve(Buffer.concat(chunks).toString("latin1")));
    socket.write(text);
  });
}

/** De server leeft nog en geeft de startpagina. */
async function assertAlive(): Promise<void> {
  const answer = await ask("/");
  assert.equal(answer.status, 200);
  assert.equal(answer.body.toString("utf8"), INDEX);
}

function assertNoLeak(answer: Answer, label: string): void {
  const text = answer.body.toString("latin1");
  assert.ok(!text.includes(SECRET), `${label}: het antwoord bevat een geheim van buiten public/`);
  assert.ok(!text.includes(dir), `${label}: het antwoord noemt een pad op schijf`);
}

// Elk van deze paden komt, naïef samengevoegd met de root, in een bestand buiten public/
// uit of laat het proces struikelen. Het antwoord is 404 en de server leeft daarna nog.
const ESCAPES = [
  "/../package.json",
  "/%2e%2e/package.json",
  "/%2E%2E/package.json",
  "/.%2e/package.json",
  "/%2e./package.json",
  "/..%2Fpackage.json",
  "/%2e%2e%2f%2e%2e%2fpackage.json",
  "/..\\package.json",
  "/..%5cpackage.json",
  "/%5c..%5cpackage.json",
  "/sub/../../package.json",
  "/sub/%2e%2e/%2e%2e/package.json",
  "/./../package.json",
  "/sub/..%2f..%2fgeheim.txt",
  // Zelfde beginletters als de root: een startsWith zonder scheidingsteken laat dit door.
  "/../public-geheim/geheim.txt",
  "/..%2fpublic-geheim%2fgeheim.txt",
  "/%2e%2e/public-geheim/geheim.txt",
  // Absolute paden.
  `//${join(dir, "geheim.txt")}`,
  `/${join(dir, "geheim.txt")}`,
  `/%2f${join(dir, "geheim.txt")}`,
  `/..${join(dir, "geheim.txt")}`,
  // Twee keer gecodeerd: de server decodeert precies één keer.
  "/%252e%252e/package.json",
  "/%252e%252e%252fpackage.json",
  "/a%2520b.txt",
];

for (const path of ESCAPES) {
  for (const method of ["GET", "HEAD"]) {
    test(`ALG: de lokale server komt niet buiten public/ uit: ${method} ${path.slice(0, 60)} is 404`, async () => {
      const answer = await ask(path, method);
      assert.equal(answer.status, 404);
      assertNoLeak(answer, path);
      await assertAlive();
    });
  }
}

test("ALG: de lokale server decodeert een pad precies één keer: %20 is een spatie, %2520 niet", async () => {
  const once = await ask("/a%20b.txt");
  assert.equal(once.status, 200);
  assert.equal(once.body.toString("utf8"), "spatie");
  assert.equal((await ask("/a%2520b.txt")).status, 404);
});

// Ongeldige of gevaarlijke codering: 400 of 404, nooit een serverfout, nooit een lek, en de
// server draait daarna door (een ongevangen uitzondering zou het proces stoppen).
const MALFORMED = [
  "/%",
  "/%zz",
  "/%ff",
  "/%c0%af",
  "/%e0%80%af",
  "/%00",
  "/index.html%00.png",
  "/index.html%00/../../package.json",
  "/sub/%00/",
  `/${"a".repeat(10000)}`,
  `/${"a/".repeat(300)}`,
  "/index.html/",
  "/index.html/x",
];

for (const path of MALFORMED) {
  test(`ALG: de lokale server verwerkt een ongeldig pad netjes: ${path.slice(0, 40)} geeft 400, 404 of 414`, async () => {
    const answer = await ask(path);
    assert.ok([400, 404, 414].includes(answer.status), `status ${answer.status}`);
    assertNoLeak(answer, path);
    await assertAlive();
  });
}

test("ALG: de lokale server rekent query en fragment niet tot het pad", async () => {
  for (const path of ["/index.html?x=../../package.json", "/?/../package.json", "/?%2e%2e/package.json"]) {
    const answer = await ask(path);
    assert.equal(answer.status, 200, path);
    assert.equal(answer.body.toString("utf8"), INDEX, path);
  }
  // Een gecodeerd vraagteken of hekje hoort bij de bestandsnaam, en zo'n bestand bestaat niet.
  assert.equal((await ask("/index.html%3f")).status, 404);
  assert.equal((await ask("/index.html%23")).status, 404);
});

test("ALG: de lokale server geeft een map met een slash haar index.html en een map zonder index 404", async () => {
  const sub = await ask("/sub/");
  assert.equal(sub.status, 200);
  assert.equal(sub.body.toString("utf8"), "<title>Sub</title>");
  assert.equal((await ask("/sub/pagina.html")).body.toString("utf8"), "<title>Pagina</title>");

  for (const path of ["/leeg-map/", "/leeg-map"]) {
    const answer = await ask(path);
    assert.equal(answer.status, 404, path);
    assert.ok(!/Index of/.test(answer.body.toString("utf8")), `${path} toont een mapoverzicht`);
  }
  // Een map zonder slash toont nooit een mapoverzicht met de bestanden erin.
  const bare = await ask("/sub");
  assert.ok(!bare.body.toString("utf8").includes("pagina.html"), "/sub toont een mapoverzicht");
});

test("ALG: de lokale server valt bij een onbekend pad niet terug op de startpagina en lekt geen pad", async () => {
  for (const path of ["/bestaat-niet", "/bestaat-niet/", "/bestaat-niet.js", "/sub/bestaat-niet"]) {
    const answer = await ask(path);
    assert.equal(answer.status, 404, path);
    assert.ok(!answer.body.toString("utf8").includes("<title>"), `${path} geeft een pagina`);
    assert.ok(!String(answer.headers["content-type"]).startsWith("text/html"), `${path} is html`);
    assertNoLeak(answer, path);
  }
});

test("ALG: de lokale server decodeert bestandsnamen: spatie en een niet-ASCII-teken", async () => {
  assert.equal((await ask("/caf%C3%A9.txt")).body.toString("utf8"), "accent");
  assert.equal((await ask("/a%20b.txt")).body.toString("utf8"), "spatie");
});

test("ALG: de lokale server geeft binaire bestanden bytegelijk, ook een groot bestand en een leeg bestand", async () => {
  const blob = await ask("/blob.bin");
  assert.equal(blob.status, 200);
  assert.deepEqual(blob.body, BLOB);

  const groot = await ask("/groot.bin");
  assert.equal(groot.status, 200);
  assert.equal(groot.body.length, GROOT.length);
  assert.ok(groot.body.equals(GROOT), "de bytes van het grote bestand wijken af");

  const leeg = await ask("/leeg.txt");
  assert.equal(leeg.status, 200);
  assert.equal(leeg.body.length, 0);
});

test("ALG: de lokale server geeft de startpagina als UTF-8, ook met tekens van meer dan één byte", async () => {
  const answer = await ask("/");
  assert.equal(answer.headers["content-type"], "text/html; charset=utf-8");
  assert.equal(answer.body.toString("utf8"), INDEX);
  assert.ok(answer.body.length > INDEX.length, "de body is niet als bytes verstuurd");
});

test("ALG: de lokale server geeft javascript en fonts een eigen inhoudstype en onbekende bestanden een neutraal type", async () => {
  const js = await ask("/app.js");
  assert.match(String(js.headers["content-type"]), /^text\/javascript(;|$)/);
  assert.equal((await ask("/lettertype.woff2")).headers["content-type"], "font/woff2");
  assert.equal((await ask("/zonder-extensie")).headers["content-type"], "application/octet-stream");
  assert.equal((await ask("/blob.bin")).headers["content-type"], "application/octet-stream");
});

test("ALG: de lokale server geeft bij HEAD dezelfde status en inhoudstype als bij GET, en geen body", async () => {
  for (const path of ["/", "/blob.bin", "/leeg.txt", "/sub/", "/app.js"]) {
    const get = await ask(path);
    const head = await ask(path, "HEAD");
    assert.equal(head.status, get.status, path);
    assert.equal(head.headers["content-type"], get.headers["content-type"], path);
    assert.equal(head.body.length, 0, path);
  }
  const missing = await ask("/bestaat-niet", "HEAD");
  assert.equal(missing.status, 404);
  assert.equal(missing.body.length, 0);
});

test("ALG: de lokale server geeft op een andere methode dan GET of HEAD nooit 200 en nooit bestandsinhoud", async () => {
  const targets = ["/index.html", "/", "/blob.bin", "/bestaat-niet", "/../package.json", "/%2e%2e/package.json"];
  for (const method of ["POST", "PUT", "DELETE", "PATCH", "OPTIONS", "TRACE"]) {
    for (const path of targets) {
      const answer = await ask(path, method);
      assert.ok(answer.status >= 400 && answer.status < 500, `${method} ${path}: status ${answer.status}`);
      assert.ok(answer.body.length < 100, `${method} ${path}: de body lijkt bestandsinhoud`);
      assertNoLeak(answer, `${method} ${path}`);
    }
  }
  const post = await ask("/index.html", "POST");
  assert.equal(post.status, 405);
  assert.equal(post.headers.allow, "GET, HEAD");
  assert.equal(await readFile(join(dir, "public", "index.html"), "utf8"), INDEX);
  await assertAlive();
});

test("ALG: de lokale server leest een bestand bij elk verzoek opnieuw", async () => {
  assert.equal((await ask("/wijzig.txt")).body.toString("utf8"), "eerste");
  await writeFile(join(dir, "public", "wijzig.txt"), "tweede");
  assert.equal((await ask("/wijzig.txt")).body.toString("utf8"), "tweede");
  await writeFile(join(dir, "public", "nieuw.txt"), "nieuw");
  assert.equal((await ask("/nieuw.txt")).body.toString("utf8"), "nieuw");
});

test("ALG: de lokale server handelt veel gelijktijdige verzoeken goed af", async () => {
  const paths = ["/", "/blob.bin", "/sub/", "/bestaat-niet", "/a%20b.txt"];
  const answers = await Promise.all(Array.from({ length: 50 }, (_, i) => ask(paths[i % paths.length]!)));
  answers.forEach((answer, i) => {
    const path = paths[i % paths.length]!;
    assert.equal(answer.status, path === "/bestaat-niet" ? 404 : 200, path);
    if (path === "/blob.bin") assert.deepEqual(answer.body, BLOB);
    if (path === "/a%20b.txt") assert.equal(answer.body.toString("utf8"), "spatie");
  });
});

test("ALG: de lokale server beantwoordt na een 404 over dezelfde verbinding nog een verzoek", async () => {
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  try {
    assert.equal((await ask("/bestaat-niet", "GET", agent)).status, 404);
    assert.equal((await ask("/%2e%2e/package.json", "GET", agent)).status, 404);
    const ok = await ask("/", "GET", agent);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.toString("utf8"), INDEX);
  } finally {
    agent.destroy();
  }
});

test("ALG: de lokale server geeft op ruwe en vreemde verzoeken geen lek en geen serverfout", async () => {
  const head = "Host: x\r\nConnection: close\r\n\r\n";
  const requests = [
    `GET http://x/../package.json HTTP/1.1\r\n${head}`,
    `GET http://x/%2e%2e/package.json HTTP/1.1\r\n${head}`,
    `GET package.json HTTP/1.1\r\n${head}`,
    `GET * HTTP/1.1\r\n${head}`,
    `OPTIONS * HTTP/1.1\r\n${head}`,
    `FOO /index.html HTTP/1.1\r\n${head}`,
    "GET /../package.json HTTP/1.0\r\n\r\n",
    "GET /%2e%2e/package.json HTTP/1.0\r\n\r\n",
  ];
  for (const text of requests) {
    const answer = await rawExchange(text);
    const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(answer)?.[1] ?? 0);
    const label = JSON.stringify(text.split("\r\n")[0]);
    assert.ok(!answer.includes(SECRET), `${label} lekt een geheim`);
    assert.ok(!answer.includes(dir), `${label} noemt een pad op schijf`);
    assert.ok(status === 0 || (status >= 400 && status < 500), `${label}: status ${status}`);
  }
  await assertAlive();
});
