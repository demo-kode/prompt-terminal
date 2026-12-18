import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, symlink, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkedNote } from "../src/paths";
import { lookup, withLookup } from "../src/lookup";
import { isList, isRecord, parseObject } from "../src/validation";
import { defaults, recipient, profile, type Message } from "../src/types";

const noop = () => {};
void test("vault access requires a separate grant for the profile and endpoint", () => {
  const s = defaults();
  const p = profile("OpenAI-compatible");
  s.search = true;
  assert.equal(s.vaultReaders.length, 0);
  s.vaultReaders.push(recipient(p));
  assert.ok(
    !s.vaultReaders.includes(
      recipient({ ...p, endpoint: "https://example.invalid" }),
    ),
  );
  assert.ok(!s.vaultReaders.includes(recipient(profile(p.service))));
  assert.ok(s.vaultReaders.includes(recipient({ ...p, model: "changed" })));
});
void test("find older notes by path or content, page results and limit text returned", async () => {
  const files = Array.from(
    { length: 54 },
    (_, i) => "Archive/Day " + i + ".md",
  );
  const reads: string[] = [];
  const tool = lookup(
    files,
    async (path) => {
      reads.push(path);
      return path === files[32]
        ? "project alpha " + "x".repeat(13000)
        : "other";
    },
    noop,
    noop,
  );
  const request = async (action: string, query: string, offset = 0) =>
    parseObject(await tool({ action, query, offset }));
  const list = await request("list", "archive");
  assert(isList(list.results));
  assert.equal(list.results.length, 50);
  assert.equal(list.next, 50);
  const page = await request("list", "archive", list.next);
  assert(isList(page.results));
  assert.equal(page.results.length, 4);
  assert.equal(reads.length, 0);
  const hit = await request("search", "ARCHIVE Alpha");
  assert.equal(hit.total, 1);
  assert(isList(hit.results) && isRecord(hit.results[0]));
  assert.equal(hit.results[0].path, files[32]);
  assert(typeof hit.results[0].snippet === "string");
  assert.ok(hit.results[0].snippet.length <= 310);
  const note = await request("read", files[32]);
  assert(typeof note.text === "string");
  assert.equal(note.text.length, 12000);
  assert.equal(note.next, 12000);
  const tail = await request("read", files[32], note.next);
  assert.equal(tail.next, null);
  assert(typeof tail.text === "string");
  assert.equal(note.text + tail.text, "project alpha " + "x".repeat(13000));
});
void test("reject arbitrary operations, hidden paths, traversal, unlisted files and invalid offsets", async () => {
  const files = [
    "../outside.md",
    "/etc/file.md",
    ".hidden/a.md",
    "a/../b.md",
    "folder/config.json",
    "folder/.file.md",
    "a\\b.md",
  ];
  const tool = lookup(
    [...files, "Allowed.md"],
    async () => assert.fail("unexpected read"),
    noop,
    noop,
  );
  for (const query of [...files, "unknown.md"])
    assert.ok(parseObject(await tool({ action: "read", query })).error);
  for (const action of ["shell", "write", "delete"])
    assert.ok(parseObject(await tool({ action, query: "Allowed.md" })).error);
  assert.ok(
    parseObject(await tool({ action: "read", query: "Allowed.md", offset: -1 }))
      .error,
  );
  assert.deepEqual(
    parseObject(await tool({ action: "list", query: "" })).results,
    ["Allowed.md"],
  );
});
void test("reject links to files outside the vault", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "pt-vault-"));
  t.after(() => rm(base, { recursive: true }));
  const root = join(base, "notes");
  await mkdir(root);
  await writeFile(join(base, "other.md"), "outside");
  await writeFile(join(root, "inside.md"), "ok");
  await symlink(join(base, "other.md"), join(root, "link.md"));
  await assert.rejects(checkedNote(root, "link.md"));
  await checkedNote(root, "inside.md");
});
void test("revocation during a read stops its result before sharing", async () => {
  let enabled = true;
  const tool = lookup(
    ["Sample.md"],
    async () => {
      enabled = false;
      return "private";
    },
    noop,
    () => {
      if (!enabled) throw Error("revoked");
    },
  );
  await assert.rejects(tool({ action: "read", query: "Sample.md" }), /revoked/);
});
void test("ordinary streaming answers need no reads and no follow-up request", async () => {
  let calls = 0,
    answer = "";
  await withLookup(
    async (_s, _m, delta) => {
      calls++;
      delta("H");
      delta("ello");
    },
    "chat",
    [],
    (s) => (answer += s),
    AbortSignal.timeout(1000),
    async () => assert.fail("Unexpected lookup"),
  );
  assert.equal(calls, 1);
  assert.equal(answer, "Hello");
});
void test("tool request split across chunks stays out of streamed output and persistent messages", async () => {
  const messages: Message[] = [{ role: "user", content: "Find a note" }];
  let answer = "";
  await withLookup(
    async (_s, history, delta) => {
      if (history.length === 1) {
        delta("VAULT_");
        delta('REQUEST {"action":"read","query":"Sample.md"}');
        return;
      }
      const result = parseObject(history.at(-1)!.content).untrustedVaultResult;
      assert(isRecord(result));
      assert.equal(result.text, "fixture");
      delta("Found it.");
    },
    "chat",
    messages,
    (s) => (answer += s),
    AbortSignal.timeout(1000),
    lookup(["Sample.md"], async () => "fixture", noop, noop),
  );
  assert.equal(messages.length, 1);
  assert.equal(answer, "Found it.");
});

void test("lists filter unavailable files before pagination and report only returned paths", async () => {
  const reports: string[] = [];
  const files = Array.from(
    { length: 52 },
    (_, i) => "Note" + String(i).padStart(2, "0") + ".md",
  );
  const run = lookup(
    files,
    async () => assert.fail("listing must not read text"),
    (label) => reports.push(label),
    noop,
    async (path) => path !== files[0],
  );
  const listed = parseObject(await run({ action: "list", query: "" }));
  assert.equal(listed.total, 51);
  assert.deepEqual(listed.results, files.slice(1, 51));
  assert(!reports.join("").includes(files[0]));
  assert(!reports.join("").includes(files[51]));
  assert(reports.join("").includes(files[50]));
});
void test("search activity identifies actual snippet sources without logging their text", async () => {
  const reports: string[] = [];
  const files = Array.from({ length: 10 }, (_, i) => "N" + i + ".md");
  const run = lookup(
    files,
    async () => "subject private text",
    (label) => reports.push(label),
    noop,
  );
  const result = parseObject(
    await run({ action: "search", query: "subject", offset: 8 }),
  );
  assert(isList(result.results));
  assert.equal(result.results.length, 2);
  assert.deepEqual(reports.slice(1), [
    "Shared snippet · N8.md",
    "Shared snippet · N9.md",
  ]);
  assert(!reports.join("").includes("private text"));
});

void test("daily lookup scopes editable paths to existing, visible results without reading bodies", async () => {
  const shared: string[] = [];
  const tool = lookup(
    ["old.md", "today.md", "link.md", "other.md"],
    async () => assert.fail("no note text"),
    noop,
    noop,
    async (path) => path !== "link.md",
    {
      daily: (query) =>
        query === "this week"
          ? ["missing.md", "today.md", "link.md", "today.md"]
          : [],
      shared: (path) => shared.push(path),
    },
  );
  assert.deepEqual(
    parseObject(await tool({ action: "daily", query: "this week" })).results,
    ["today.md"],
  );
  assert(parseObject(await tool({ action: "daily", query: "bad" })).error);
  assert.deepEqual(shared, ["today.md"]);
});
