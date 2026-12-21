import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { stepScreenshots } from "./step-screenshots.js";

/*
 * Het tussenstuk tussen Claude Code en Playwright-MCP (story F9, besluit V75):
 * `node mcp-proxy.js [--te-laat <bestand>] [--tijdgrens-ms <ms>] <programma> [argumenten…]`. Het
 * start het programma (Playwright-MCP) en zet de berichten per regel door, met een screenshot na
 * elke stap die de pagina kan veranderen (step-screenshots.ts). Met `--te-laat` schrijft het de
 * naam van elke screenshot die niet binnen de tijdgrens kwam als regel in dat bestand; de runner
 * markeert die in het rapport als "mogelijk te laat". `--tijdgrens-ms` is er voor de tests. De
 * foutuitvoer van het programma gaat ongewijzigd naar die van het tussenstuk. Sluit Claude Code
 * de invoer, dan sluit het tussenstuk die van het programma; stopt het programma, dan stopt het
 * tussenstuk met dezelfde code.
 */

const argv = process.argv.slice(2);
const options: { lateLog?: string; timeoutMs?: number } = {};
while (argv[0] === "--te-laat" || argv[0] === "--tijdgrens-ms") {
  const [flag, value] = argv.splice(0, 2);
  if (flag === "--te-laat") options.lateLog = value;
  else options.timeoutMs = Number(value);
}
const [command, ...args] = argv;
if (command === undefined || options.lateLog === "" || (options.timeoutMs !== undefined && !(options.timeoutMs > 0))) {
  process.stderr.write("Gebruik: node mcp-proxy.js [--te-laat <bestand>] [--tijdgrens-ms <ms>] <programma> [argumenten…]\n");
  process.exit(2);
}
const lateLog = options.lateLog;

const server = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"] });
server.stdin.on("error", () => undefined);
process.stdout.on("error", () => undefined);

const proxy = stepScreenshots(
  {
    toServer: (line) => server.stdin.write(`${line}\n`),
    toClient: (line) => process.stdout.write(`${line}\n`),
  },
  {
    timeoutMs: options.timeoutMs,
    onLate: (file) => {
      if (lateLog === undefined) return;
      try {
        appendFileSync(lateLog, `${file}\n`);
      } catch {
        process.stderr.write(`mcp-proxy: kon niet in ${lateLog} schrijven\n`);
      }
    },
  },
);

createInterface({ input: process.stdin }).on("line", proxy.fromClient).on("close", () => server.stdin.end());
createInterface({ input: server.stdout }).on("line", proxy.fromServer);

server.on("error", (error: NodeJS.ErrnoException) => {
  process.stderr.write(`mcp-proxy: ${command} kon niet starten (${error.code ?? "onbekende fout"})\n`);
  process.exit(1);
});
server.on("close", (code, signal) => process.exit(code ?? (signal === null ? 1 : 128)));
