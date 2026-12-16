import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { request } from "node:http";
import { connect, createServer } from "node:net";
import { fileURLToPath } from "node:url";

/*
 * `npm run serve` (src/serve-site.ts) start de lokale server van de E2E-tests als los
 * proces. Playwright wacht erop via `webServer` en stopt hem na afloop. De tests starten
 * het gebouwde bestand zoals `npm run serve` dat doet, op een vrije poort via PORT.
 */
const SERVE = fileURLToPath(new URL("./serve-site.js", import.meta.url));

interface Running {
  child: ChildProcess;
  port: number;
  stderr: () => string;
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
}

async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  assert.ok(address !== null && typeof address === "object");
  return address.port;
}

async function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what}: geen resultaat binnen ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function start(port: number): Running {
  const child = spawn(process.execPath, [SERVE], {
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString("utf8");
  });
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.on("exit", (code, signal) => resolve({ code, signal }));
  });
  return { child, port, stderr: () => stderr, exited };
}

/** Wacht tot het proces zijn eerste regel op stdout schrijft: dan luistert hij. */
function listening(running: Running): Promise<string> {
  return within(
    new Promise<string>((resolve, reject) => {
      running.child.stdout?.once("data", (chunk: Buffer) => resolve(chunk.toString("utf8")));
      void running.exited.then(({ code }) =>
        reject(new Error(`het proces stopte met code ${code} voordat hij luisterde: ${running.stderr()}`)),
      );
    }),
    10000,
    "serve-site meldt niet dat hij luistert",
  );
}

async function stop(running: Running): Promise<void> {
  running.child.kill("SIGKILL");
  await running.exited;
}

function ask(port: number, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.setTimeout(5000, () => req.destroy(new Error(`geen antwoord op ${path} binnen 5 s`)));
    req.end();
  });
}

function canConnect(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    socket.setTimeout(2000, () => {
      socket.destroy();
      resolve(false);
    });
    socket.on("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
  });
}

test("ALG: npm run serve luistert op de poort uit PORT en meldt dat met zijn adres op stdout", async () => {
  const running = start(await freePort());
  try {
    const line = await listening(running);
    assert.match(line, new RegExp(`http://127\\.0\\.0\\.1:${running.port}/`));
    assert.ok(await canConnect("127.0.0.1", running.port));
  } finally {
    await stop(running);
  }
});

test("ALG: npm run serve luistert alleen op het eigen loopback-adres, niet op het netwerk", async () => {
  const running = start(await freePort());
  try {
    await listening(running);
    assert.ok(await canConnect("127.0.0.1", running.port), "127.0.0.1 hoort te antwoorden");
    // Heel 127.0.0.0/8 is loopback op Linux: bindt de server op 0.0.0.0, dan antwoordt dit adres ook.
    assert.equal(await canConnect("127.0.0.2", running.port), false, "de server luistert op meer dan 127.0.0.1");
  } finally {
    await stop(running);
  }
});

test("ALG: npm run serve geeft niets uit de repo buiten public/, ook niet met ruwe traversalpaden", async () => {
  const running = start(await freePort());
  try {
    await listening(running);
    for (const path of [
      "/package.json",
      "/tsconfig.json",
      "/src/serve-site.ts",
      "/dist/serve-site.js",
      "/node_modules/typescript/package.json",
      "/.git/HEAD",
      "/../package.json",
      "/%2e%2e/package.json",
      "/..%2fpackage.json",
      "/../src/serve-site.ts",
    ]) {
      const answer = await ask(running.port, path);
      assert.equal(answer.status, 404, path);
      assert.ok(!answer.body.includes("daily-murdoku"), `${path} lekt inhoud van de repo`);
    }
  } finally {
    await stop(running);
  }
});

test("ALG: npm run serve stopt met een foutmelding en niet-nul exitcode als de poort al bezet is", async () => {
  const first = start(await freePort());
  try {
    await listening(first);
    const second = start(first.port);
    const result = await within(second.exited, 10000, "tweede serve-site op een bezette poort stopt niet");
    assert.notEqual(result.code, 0);
    assert.match(second.stderr(), /EADDRINUSE/);
    assert.ok(await canConnect("127.0.0.1", first.port), "de eerste server draait nog");
  } finally {
    await stop(first);
  }
});

test("ALG: npm run serve stopt op SIGTERM binnen twee seconden, ook met een open verbinding", async () => {
  const running = start(await freePort());
  try {
    await listening(running);
    const open = new Promise<void>((resolve) => {
      const keepAlive = connect({ host: "127.0.0.1", port: running.port }, () => {
        keepAlive.write("GET / HTTP/1.1\r\nHost: x\r\nConnection: keep-alive\r\n\r\n");
        keepAlive.once("data", () => resolve());
        keepAlive.on("error", () => {});
      });
    });
    await within(open, 5000, "open verbinding");
    running.child.kill("SIGTERM");
    await within(running.exited, 2000, "serve-site stopt niet op SIGTERM");
  } finally {
    await stop(running);
  }
});
