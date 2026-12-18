import { proposedEdits } from "../src/edits";
import { parseObject } from "../src/validation";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dateParts,
  notePath,
  section,
  apply,
  applyGroup,
  safeToApply,
  prepare,
  type Store,
} from "../src/workflow";
import {
  defaults,
  example,
  profile,
  recipient,
  needsConsent,
  type Conversation,
} from "../src/types";
import { appearance, saveLocal, remember } from "../src/local";
import { externalLog, helperContext } from "../src/files";
import { writeFile, mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { App } from "obsidian";

function memory(files: Record<string, string> = {}): Store {
  return {
    async checkTarget() {},
    async checkSource() {},
    async checkNote() {},
    async read(path) {
      return files[path] ?? null;
    },
    async create(path, value) {
      if (path in files) throw Error("exists");
      files[path] = value;
    },
    async replace(path, fn) {
      files[path] = fn(files[path]);
    },
    async trash(path, expected) {
      assert.equal(files[path], expected);
      delete files[path];
    },
  };
}
void test("zoned day and safe target", () => {
  assert.equal(
    dateParts("America/New_York", new Date("2026-01-02T03:00Z")),
    "2026-01-01",
  );
  for (const path of ["/private", "../foo", ".config", "path/../path", "a\\b"])
    assert.throws(() => notePath(path, "now"));
});
void test("exact dated section handles fences, subheadings, CRLF and adjacent dates", () => {
  assert.equal(
    section(
      "## 2025-01-10\nother\n## 2025-01-1\r\n### Title\r\n~~~\n## Example\n~~~\n## Next\nsecret",
      "2025-01-1",
    ),
    "### Title\n~~~\n## Example\n~~~",
  );
});
void test("daily permission precedes reads and missing context stays null", async () => {
  const s = defaults();
  const files = { "t.md": "# {{date}}" };
  const warnings: string[] = [];
  const run = () =>
    prepare(
      s,
      memory(files),
      "day",
      "day",
      "",
      new AbortController().signal,
      (label, w) => {
        if (w) warnings.push(label);
      },
    );
  await assert.rejects(run(), /grant/);
  s.sources = true;
  s.log = "missing.md";
  s.extra = ["missing.md"];
  s.template = "t.md";
  const data = await run();
  assert.equal(warnings.length, 2);
  assert.deepEqual(parseObject(data.prompt), {
    date: "day",
    current: "# day",
    workflow: example,
    log: null,
    context: [null],
    instructions: "",
  });
  s.log = data.path;
  await assert.rejects(run(), /overlaps/);
});
void test("repeat run reads previous content, refuses conflicting writes and undo", async () => {
  const s = defaults();
  s.sources = true;
  s.log = "log.md";
  const files: Record<string, string> = { "log.md": "## day\nDone" };
  const store = memory(files);
  const run = () =>
    prepare(s, store, "day", "day", "", new AbortController().signal, () => {});
  const first = { ...(await run()), after: "# day\nDone\n" };
  await apply(store, first);
  await assert.rejects(apply(store, first), /exists/);
  const next = await run();
  assert.equal(next.before, first.after);
  assert.equal(parseObject(next.prompt).log, "Done");
  await apply(store, first, true);
  assert.equal(await store.read(first.path), null);
  files[first.path] = "manual\n";
  const change = {
    path: first.path,
    before: "manual\n",
    after: "manual\nDone\n",
  };
  assert.equal(safeToApply(change), true);
  for (const after of ["Done", "manual\n<% code %>", "manual\n![[private]]"])
    assert.equal(safeToApply({ ...change, after }), false);
  await apply(store, change);
  await apply(store, change, true);
  assert.equal(files[first.path], change.before);
  files[first.path] = "concurrent";
  for (const undo of [false, true])
    await assert.rejects(apply(store, change, undo), /changed/);
  await assert.rejects(apply(store, { ...change, after: "" }), /Invalid/);
});
void test("profile switch and endpoint changes require consent, model changes preserve context", () => {
  const p = profile("OpenAI-compatible");
  const c: Conversation = {
    recipient: recipient(p),
    messages: [{ role: "user", content: "note" }],
    updated: 0,
    id: "test",
  };
  assert.equal(needsConsent(c, { ...p, model: "other" }), false);
  assert.ok(needsConsent(c, { ...p, endpoint: "https://example.org" }));
  assert.ok(needsConsent(c, profile(p.service)));
});
void test("private preferences and history never enter synced appearance", () => {
  const settings = defaults();
  settings.external = "private.md";
  const local = new Map<string, unknown>();
  const app = {
    saveLocalStorage: (k: string, v: unknown) => local.set(k, v),
    loadLocalStorage: (k: string) => local.get(k),
  } as unknown as App;
  saveLocal(app, settings);
  remember(app, {
    id: "demo",
    updated: 0,
    messages: [{ role: "user", content: "private" }],
    recipient: "demo",
  });
  assert.equal(local.size, 2);
  assert.deepEqual(appearance({ ...settings, accent: "url(private)" }), {
    size: 13,
    compact: false,
    welcome: true,
    accent: "",
  });
});
void test("external log read-only, reject untrusted helper", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pt-"));
  t.after(() => rm(dir, { recursive: true }));
  const path = join(dir, "sample.md");
  await writeFile(path, "hello");
  assert.equal(await externalLog(path), "hello");
  await assert.rejects(
    helperContext({ path, sha256: "wrong" }, new AbortController().signal),
    /Trust/,
  );
  assert.equal(await readFile(path, "utf8"), "hello");
});

void test("welcome defaults on for existing settings and respects explicit opt-out", () => {
  assert.equal(appearance(null).welcome, true);
  assert.deepEqual(appearance({ size: 14, compact: true, accent: "#1144ff" }), {
    size: 14,
    compact: true,
    accent: "#1144ff",
    welcome: true,
  });
  assert.equal(appearance(appearance({ welcome: false })).welcome, false);
});

void test("reject overlapping daily target before reading or exposing external log content", async () => {
  const s = { ...defaults(), sources: true, external: "outside.md" };
  const store = memory();
  store.read = async () => assert.fail("overlap must precede all reads");
  store.checkTarget = async () => {
    throw Error("Read-only work log.");
  };
  await assert.rejects(
    prepare(s, store, "day", "day", "", AbortSignal.timeout(1000), () => {}),
    /Read-only work log/,
  );
});
void test("exclude incomplete fences and duplicate work logs from daily context", async () => {
  const s = {
    ...defaults(),
    sources: true,
    log: "dates.md",
    extra: ["dates.md"],
  };
  const text = "## Day\nwork\n~~~\nexample\n## Next\nother day";
  assert.throws(() => section(text, "Day"), /Unclosed/);
  const warnings: string[] = [];
  const data = await prepare(
    s,
    memory({ "dates.md": text }),
    "Day",
    "Day",
    "",
    AbortSignal.timeout(1000),
    (label, warn) => {
      if (warn) warnings.push(label);
    },
  );
  const prompt = parseObject(data.prompt);
  assert.equal(prompt.log, null);
  assert.deepEqual(prompt.context, [null]);
  assert.equal(warnings.length, 2);
  assert(!data.prompt.includes("other day"));
});
void test("only plain additions in simple daily notes can be automatic", () => {
  const before = "# Day\n## Tasks\n- Existing\n";
  const eligible = (text: string) =>
    safeToApply({ path: "Day.md", before, after: before + text });
  assert(eligible("- [x] Completed task\n"));
  for (const text of [
    "~~~text\nSample\n~~~\n",
    "~~~\n",
    "---\ntags: [example]\n---\n",
    "## Changed\n",
    "  indented\n",
    "[[Target]]\n",
    "<p>example</p>\n",
    "![[media]]",
    "[a](https://example.org)",
    "1. List",
    "\n",
  ])
    assert(!eligible(text), text);
  const structured = "~~~text\nsample\n~~~\n";
  assert(
    !safeToApply({
      path: "Day.md",
      before: structured,
      after: structured + "Plain\n",
    }),
  );
  assert(
    safeToApply(
      { path: "Day.md", before: null, after: before + "- New\n" },
      before,
    ),
  );
  assert(
    !safeToApply(
      { path: "Day.md", before: null, after: "# Other\n- New\n" },
      before,
    ),
  );
});

void test("plain chat edits preserve line endings and support a single group undo", async () => {
  const files: Record<string, string> = {
    "A.md": "First\r\n\r\n",
    "B.md": "Second\n",
    "C.md": "Third",
    "D.md": "Last\n\n",
  };
  const original = { ...files };
  const store = memory(files),
    sources = new Map(Object.entries(files));
  const group = await proposedEdits(
    "NOTE_EDITS " +
      JSON.stringify(Object.keys(files).map((path) => ({ path, append: "." }))),
    sources,
    store,
  );
  assert(group);
  assert.deepEqual(files, original);
  assert.deepEqual(
    group.map((c) => c.after),
    ["First.\r\n\r\n", "Second.\n", "Third.", "Last.\n\n"],
  );
  await applyGroup(store, group);
  assert.equal(files["A.md"], "First.\r\n\r\n");
  await applyGroup(store, group, true);
  assert.deepEqual(files, original);
});
void test("questions remain text, exact replacements treat replacement syntax literally", async () => {
  const store = memory({ "A.md": "Name $1\nName" });
  const sources = new Map([["A.md", undefined]]);
  assert.equal(
    await proposedEdits("Example NOTE_EDITS []", sources, store),
    undefined,
  );
  const proposal = (find: string) =>
    proposedEdits(
      "NOTE_EDITS " + JSON.stringify([{ path: "A.md", find, replace: "$&" }]),
      sources,
      store,
    );
  assert.equal((await proposal("Name $1"))?.[0].after, "$&\nName");
  await assert.rejects(proposal("Name"), /unique/);
  await assert.rejects(proposal("missing"), /unique/);
});
void test("reject unsafe, incomplete, duplicate, unavailable and out-of-scope proposals", async () => {
  const store = memory({ "A.md": "A", "Protected.md": "P" });
  store.checkTarget = async (path) => {
    if (path === "Protected.md") throw Error("Read-only source.");
  };
  const sources = new Map(
    ["A.md", "Missing.md", "Protected.md", "../A.md"].map((path) => [
      path,
      undefined,
    ]),
  );
  const patch = { path: "A.md", append: "." };
  for (const items of [
    [],
    [patch, patch],
    [{ ...patch, extra: 1 }],
    [{ ...patch, path: "Missing.md" }],
    [{ ...patch, path: "Protected.md" }],
    [{ ...patch, path: "../A.md" }],
    [{ ...patch, path: "Private.md" }],
    Array(21).fill(patch),
  ]) {
    await assert.rejects(
      proposedEdits("NOTE_EDITS " + JSON.stringify(items), sources, store),
    );
  }
  await assert.rejects(proposedEdits("NOTE_EDITS [", sources, store));
});
void test("a stale group stops before any writes, and a later failure restores earlier notes", async () => {
  const files: Record<string, string> = { "A.md": "one", "B.md": "two" };
  const store = memory(files),
    replace = store.replace.bind(store);
  const group = Object.entries(files).map(([path, before]) => ({
    path,
    before,
    after: before + ".",
  }));
  let writes = 0;
  store.replace = async (path, fn) => {
    writes++;
    if (path === "B.md") throw Error("write failed");
    await replace(path, fn);
  };
  files["B.md"] = "manual";
  await assert.rejects(applyGroup(store, group), /changed/);
  assert.equal(writes, 0);
  files["B.md"] = "two";
  await assert.rejects(applyGroup(store, group), /write failed/);
  assert.deepEqual(files, { "A.md": "one", "B.md": "two" });
});

void test("failed verification includes the last write in group recovery", async () => {
  const files: Record<string, string> = { "A.md": "one", "B.md": "two" };
  const store = memory(files),
    read = store.read.bind(store);
  const group = Object.entries(files).map(([path, before]) => ({
    path,
    before,
    after: before + ".",
  }));
  store.read = async (path) => {
    if (path === "B.md" && files[path] === "two.")
      throw Error("read interrupted");
    return read(path);
  };
  await assert.rejects(applyGroup(store, group), /read interrupted/);
  assert.deepEqual(files, { "A.md": "one", "B.md": "two" });
});
