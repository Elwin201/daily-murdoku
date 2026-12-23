import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/*
 * Een nagemaakte `gh` voor de tests van de issue-scripts van de pipeline (spec §7, rij "Geplande
 * run"; besluit V80). Een testfixture, geen productiecode: ze draait alleen in tests, als
 * `node dist/fake-gh.js <argumenten van gh>` achter een `gh` op het PATH.
 *
 * Ze bootst een kleine issue-database na (een JSON-bestand uit `FAKE_GH_DB`) en is bewust
 * onnauwkeurig zoals de echte zoekopdracht van GitHub:
 * - `--search` vindt een issue als alle woorden uit de zoektekst in de titel staan, zonder
 *   hoofdletters en in elke volgorde; `in:title` en aanhalingstekens tellen niet mee;
 * - `gh issue list` toont standaard alleen open issues en hoogstens 30, nieuwste eerst, tenzij
 *   `--state` of `--limit` anders zegt;
 * - `--jq` wordt echt uitgevoerd, door een kleine jq-uitvoerder (`evalJq`) die alleen de vormen
 *   kent die de scripts gebruiken en bij elke andere vorm een fout geeft.
 * `FAKE_GH_FAIL` is een kommalijst van opdrachten die falen: `list`, `create`, `comment`, `api`.
 * Elke aanroep komt als JSON-regel in `FAKE_GH_LOG`.
 */

export interface FakeIssue {
  number: number;
  title: string;
  state: "open" | "closed";
  labels: string[];
  comments: string[];
  body: string;
}

export interface FakeDb {
  issues: FakeIssue[];
  /** Wat `gh api .../actions/runs/<id>` als `run_started_at` teruggeeft. */
  runStartedAt: string;
}

// --- Een kleine jq ---------------------------------------------------------------------------

type Node =
  | { kind: "identity" }
  | { kind: "field"; name: string }
  | { kind: "iterate" }
  | { kind: "literal"; value: unknown }
  | { kind: "collect"; inner: Node }
  | { kind: "select"; inner: Node }
  | { kind: "builtin"; name: "length" | "min" }
  | { kind: "pipe"; left: Node; right: Node }
  | { kind: "alt"; left: Node; right: Node }
  | { kind: "equals"; left: Node; right: Node };

function tokenize(source: string): string[] {
  const tokens: string[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index] as string;
    if (/\s/.test(char)) {
      index += 1;
    } else if (char === '"') {
      let end = index + 1;
      while (source[end] !== '"') {
        if (end >= source.length) throw new Error(`jq: tekst niet afgesloten in ${source}`);
        end += source[end] === "\\" ? 2 : 1;
      }
      tokens.push(source.slice(index, end + 1));
      index = end + 1;
    } else if (source.startsWith("//", index) || source.startsWith("==", index)) {
      tokens.push(source.slice(index, index + 2));
      index += 2;
    } else if ("[]()|".includes(char)) {
      tokens.push(char);
      index += 1;
    } else {
      const word = /^(\.[A-Za-z_][A-Za-z0-9_]*|\.|[A-Za-z_][A-Za-z0-9_]*|-?[0-9]+)/.exec(source.slice(index))?.[0];
      if (word === undefined) throw new Error(`jq: onbekend teken ${JSON.stringify(char)} in ${source}`);
      tokens.push(word);
      index += word.length;
    }
  }
  return tokens;
}

function parse(source: string): Node {
  const tokens = tokenize(source);
  let position = 0;
  const peek = (): string | undefined => tokens[position];
  const next = (): string => {
    const token = tokens[position];
    if (token === undefined) throw new Error(`jq: onverwacht einde in ${source}`);
    position += 1;
    return token;
  };
  const expect = (token: string): void => {
    const found = next();
    if (found !== token) throw new Error(`jq: ${token} verwacht, ${found} gevonden in ${source}`);
  };
  function pipe(): Node {
    let left = alternative();
    while (peek() === "|") {
      next();
      left = { kind: "pipe", left, right: alternative() };
    }
    return left;
  }
  function alternative(): Node {
    const left = comparison();
    if (peek() === "//") {
      next();
      return { kind: "alt", left, right: alternative() };
    }
    return left;
  }
  function comparison(): Node {
    const left = postfix();
    if (peek() === "==") {
      next();
      return { kind: "equals", left, right: postfix() };
    }
    return left;
  }
  function postfix(): Node {
    let node = primary();
    while (peek() === "[" && tokens[position + 1] === "]") {
      next();
      next();
      node = { kind: "pipe", left: node, right: { kind: "iterate" } };
    }
    return node;
  }
  function primary(): Node {
    const token = next();
    if (token === ".") {
      // `.[]` is `.` gevolgd door `[]`; dat handelt postfix af.
      return { kind: "identity" };
    }
    if (token.startsWith(".")) return { kind: "field", name: token.slice(1) };
    if (token === "[") {
      const inner = pipe();
      expect("]");
      return { kind: "collect", inner };
    }
    if (token === "(") {
      const inner = pipe();
      expect(")");
      return inner;
    }
    if (token === "select") {
      expect("(");
      const inner = pipe();
      expect(")");
      return { kind: "select", inner };
    }
    if (token === "length" || token === "min") return { kind: "builtin", name: token };
    if (token.startsWith('"')) return { kind: "literal", value: JSON.parse(token) as unknown };
    if (/^-?[0-9]+$/.test(token)) return { kind: "literal", value: Number(token) };
    throw new Error(`jq: niet ondersteunde vorm ${JSON.stringify(token)} in ${source}`);
  }
  const root = pipe();
  if (position !== tokens.length) throw new Error(`jq: niet ondersteunde vorm ${JSON.stringify(tokens[position])} in ${source}`);
  return root;
}

function run(node: Node, input: unknown): unknown[] {
  switch (node.kind) {
    case "identity":
      return [input];
    case "field":
      if (input === null) return [null];
      if (typeof input !== "object" || Array.isArray(input)) throw new Error(`jq: ${node.name} van een niet-object`);
      return [(input as Record<string, unknown>)[node.name] ?? null];
    case "iterate":
      if (!Array.isArray(input)) throw new Error("jq: [] van een niet-lijst");
      return [...input];
    case "literal":
      return [node.value];
    case "collect":
      return [run(node.inner, input)];
    case "select":
      return run(node.inner, input).some((result) => result !== null && result !== false) ? [input] : [];
    case "builtin": {
      if (node.name === "length") {
        if (Array.isArray(input) || typeof input === "string") return [input.length];
        throw new Error("jq: length van iets anders dan een lijst of tekst");
      }
      if (!Array.isArray(input)) throw new Error("jq: min van een niet-lijst");
      return [input.length === 0 ? null : input.reduce((smallest: number, value: number) => Math.min(smallest, value))];
    }
    case "pipe":
      return run(node.left, input).flatMap((middle) => run(node.right, middle));
    case "alt": {
      const truthy = run(node.left, input).filter((result) => result !== null && result !== false);
      return truthy.length > 0 ? truthy : run(node.right, input);
    }
    case "equals":
      return run(node.left, input).flatMap((left) => run(node.right, input).map((right) => JSON.stringify(left) === JSON.stringify(right)));
  }
}

/** Voert een jq-filter uit en geeft zijn uitvoerwaarden. Een niet ondersteunde vorm is een fout. */
export function evalJq(filter: string, input: unknown): unknown[] {
  return run(parse(filter), input);
}

/** Zoals `gh --jq`: een tekst staat er kaal, al het andere als JSON; één regel per waarde. */
function printJq(values: unknown[]): string {
  return values.map((value) => (typeof value === "string" ? value : JSON.stringify(value))).join("\n") + (values.length > 0 ? "\n" : "");
}

// --- De opdrachten ---------------------------------------------------------------------------

function flagValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index === -1 ? undefined : args[index + 1];
}

/** Zoals de zoekopdracht van GitHub, maar slordiger: alle woorden, zonder hoofdletters, in elke volgorde. */
function matchesSearch(title: string, search: string): boolean {
  const words = search
    .replace(/\bin:title\b/g, " ")
    .replace(/"/g, " ")
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word !== "");
  const lower = title.toLowerCase();
  return words.every((word) => lower.includes(word));
}

/** Voert één aanroep van `gh` uit; geeft wat naar stdout moet en de exitcode. */
export function fakeGh(args: string[], env: NodeJS.ProcessEnv): { stdout: string; stderr: string; status: number } {
  const dbPath = env.FAKE_GH_DB;
  if (dbPath === undefined) throw new Error("FAKE_GH_DB ontbreekt");
  if (env.FAKE_GH_LOG !== undefined) appendFileSync(env.FAKE_GH_LOG, `${JSON.stringify(args)}\n`);
  const db = JSON.parse(existsSync(dbPath) ? readFileSync(dbPath, "utf8") : '{"issues":[],"runStartedAt":""}') as FakeDb;
  const failing = (env.FAKE_GH_FAIL ?? "").split(",");
  const save = (): void => writeFileSync(dbPath, JSON.stringify(db));
  const fail = (what: string): { stdout: string; stderr: string; status: number } => ({ stdout: "", stderr: `gh: ${what} mislukt\n`, status: 1 });

  if (args[0] === "api") {
    if (failing.includes("api")) return fail("api");
    const filter = flagValue(args, "--jq");
    const data = { run_started_at: db.runStartedAt };
    return { stdout: filter === undefined ? `${JSON.stringify(data)}\n` : printJq(evalJq(filter, data)), stderr: "", status: 0 };
  }
  if (args[0] === "issue" && args[1] === "list") {
    if (failing.includes("list")) return fail("issue list");
    const state = flagValue(args, "--state") ?? "open";
    const search = flagValue(args, "--search");
    const limit = Number(flagValue(args, "--limit") ?? "30");
    const found = db.issues
      .filter((issue) => state === "all" || issue.state === state)
      .filter((issue) => search === undefined || matchesSearch(issue.title, search))
      .sort((a, b) => b.number - a.number)
      .slice(0, limit)
      .map((issue) => ({ number: issue.number, title: issue.title, state: issue.state }));
    const fields = (flagValue(args, "--json") ?? "number,title").split(",");
    const shown = found.map((issue) => Object.fromEntries(fields.map((field) => [field, (issue as Record<string, unknown>)[field]])));
    const filter = flagValue(args, "--jq");
    return { stdout: filter === undefined ? `${JSON.stringify(shown)}\n` : printJq(evalJq(filter, shown)), stderr: "", status: 0 };
  }
  if (args[0] === "issue" && args[1] === "create") {
    if (failing.includes("create")) return fail("issue create");
    const number = Math.max(0, ...db.issues.map((issue) => issue.number)) + 1;
    db.issues.push({
      number,
      title: flagValue(args, "--title") ?? "",
      state: "open",
      labels: [flagValue(args, "--label") ?? ""].filter((label) => label !== ""),
      comments: [],
      body: flagValue(args, "--body") ?? "",
    });
    save();
    return { stdout: `https://github.example/issues/${number}\n`, stderr: "", status: 0 };
  }
  if (args[0] === "issue" && args[1] === "comment") {
    if (failing.includes("comment")) return fail("issue comment");
    const issue = db.issues.find((candidate) => String(candidate.number) === args[2]);
    if (issue === undefined) return { stdout: "", stderr: `gh: issue ${args[2]} bestaat niet\n`, status: 1 };
    issue.comments.push(flagValue(args, "--body") ?? "");
    save();
    return { stdout: `https://github.example/issues/${issue.number}#comment\n`, stderr: "", status: 0 };
  }
  return { stdout: "", stderr: `fake-gh: onbekende opdracht ${JSON.stringify(args)}\n`, status: 2 };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = fakeGh(process.argv.slice(2), process.env);
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.status;
}
