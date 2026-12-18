import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, mkdir, link, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { App } from "obsidian";
import {
  defaults,
  profile,
  recipient,
  destination,
  removeProfile,
} from "../src/types";
import { saveLocal, loadLocal, localKey } from "../src/local";
import { validBase } from "../src/endpoints";
import { checkedNote, sameFile } from "../src/paths";

void test("removing a daily recipient requires new consent even when another profile remains", () => {
  const s = defaults(),
    p = profile("Ollama");
  s.profiles.push(p);
  s.daily = p.id;
  s.dailyRecipient = recipient(p);
  s.fullNoteReaders.push(recipient(p));
  s.vaultReaders.push(recipient(p));
  removeProfile(s, p);
  assert.equal(s.dailyRecipient, "");
  assert.equal(s.daily, "");
  assert.equal(s.fullNoteReaders.length, 0);
  assert.deepEqual(s.vaultReaders, []);
  assert(!s.fullNoteReaders.includes(recipient(s.profiles[0])));
});
void test("full text and lookup permissions are independent and scoped to a recipient", () => {
  const s = defaults(),
    p = profile("Ollama");
  assert.equal(s.fullNoteReaders.length, 0);
  s.fullNoteReaders.push(recipient(p));
  assert(!s.vaultReaders.includes(recipient(p)));
  assert(
    !s.fullNoteReaders.includes(
      recipient({ ...p, endpoint: "https://example.org" }),
    ),
  );
  assert(!s.fullNoteReaders.includes(recipient(profile("Ollama"))));
});
void test("invalid endpoints never reach labels or stored configuration, including legacy grants", async () => {
  const s = defaults();
  const p = {
    ...profile("OpenAI-compatible"),
    endpoint: "https://example.invalid/api?key=marker",
  };
  const invalid = JSON.stringify([p.id, p.service, p.endpoint]);
  s.profiles = [
    {
      ...p,
      shortcuts: [
        { name: "/a", model: "a", endpoint: p.endpoint, template: "x" },
      ],
    },
  ];
  s.chat = p.id;
  s.dailyRecipient = invalid;
  s.vaultReaders = [invalid];
  s.fullNoteReaders = [invalid];
  assert(!destination(p).includes("marker"));
  assert(!recipient(p).includes("marker"));
  let stored: unknown;
  const app = {
    saveLocalStorage: (key: string, v: unknown) => {
      if (key === localKey) stored = v;
    },
    loadLocalStorage: (key: string) => (key === localKey ? stored : undefined),
  } as unknown as App;
  saveLocal(app, s);
  assert(!JSON.stringify(stored).includes("marker"));
  stored = s;
  const clean = await loadLocal(app, "synthetic-vault");
  assert.equal(clean.profiles[0].endpoint, "");
  assert.deepEqual(clean.vaultReaders, []);
  assert.deepEqual(clean.fullNoteReaders, []);
  assert.equal(clean.dailyRecipient, "");
  assert(!JSON.stringify(stored).includes("marker"));
  for (const value of [
    "bad",
    "https:////example.invalid",
    "http://example.org",
    "https://user:pass@example.invalid",
    "https://example.org#something",
    "https://example.org?x",
  ])
    assert(!validBase(value));
  for (const value of [
    "https://example.org/v1",
    "http://localhost:11434",
    "http://[::1]:11434",
  ])
    assert(validBase(value));
});
void test("reject linked folders, missing children under links, hard links and non-note paths", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pt-boundary-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const root = join(dir, "vault"),
    other = join(dir, "other");
  await mkdir(root);
  await mkdir(other);
  await writeFile(join(other, "Day.md"), "sample");
  await symlink(other, join(root, "linked"), "junction");
  await link(join(other, "Day.md"), join(root, "alias.md"));
  for (const path of [
    "linked/Day.md",
    "linked/Missing.md",
    "alias.md",
    "../other/Day.md",
    "x/../Day.md",
    ".hidden/Day.md",
    "/Day.md",
    "a\\b.md",
  ])
    await assert.rejects(checkedNote(root, path, true));
  await checkedNote(root, "Daily/Day.md", true);
  assert(await sameFile(join(other, "Day.md"), join(root, "alias.md")));
  assert(!(await sameFile(join(root, "absent.md"), join(other, "Day.md"))));
});
