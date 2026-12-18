import { test } from "node:test";
import assert from "node:assert/strict";
import type { App } from "obsidian";
import { Readable } from "node:stream";
import type { IncomingMessage } from "node:http";
import { abortError, parseObject } from "../src/validation";
import { codexModels } from "../src/codex";
import { validBase, validRecipient } from "../src/endpoints";
import { history, localKey, loadLocal, remember } from "../src/local";
import { visible } from "../src/paths";
import { readStream } from "../src/providers";
import { notePath } from "../src/workflow";

void test("reject C0 codes in URLs and note paths without excluding Unicode", () => {
  for (let i = 0; i < 32; i++) {
    const part = "foo" + String.fromCharCode(i) + "bar";
    assert(!validBase("https://example.org/" + part));
    assert(!visible(part + ".md"));
    assert.throws(() => notePath("Daily", part));
  }
  assert(visible("Été/日本語.md"));
  assert.equal(notePath("Été", "日本語"), "Été/日本語.md");
  assert(!validRecipient('[1,null,""]'));
});

void test("Codex keeps visible models and valid effort choices", () => {
  assert.throws(() => parseObject("null"));
  assert.throws(() => codexModels({}));
  assert.deepEqual(
    codexModels([
      null,
      { model: 1 },
      { hidden: true, model: "internal" },
      {
        model: "chat",
        isDefault: true,
        supportedReasoningEfforts: [
          { reasoningEffort: "high" },
          null,
          { reasoningEffort: false },
        ],
      },
    ]),
    [{ id: "chat", efforts: ["high"], default: true, tools: false }],
  );
  const reason = Error("stop");
  assert.equal(abortError(AbortSignal.abort(reason)), reason);
  assert(abortError(AbortSignal.abort("stop")) instanceof Error);
});

void test("a malformed stream cannot turn a partial proposal into a completed answer", async () => {
  for (const invalid of [
    "null",
    "[]",
    '{"choices":[{"delta":{"content":1}}]}',
  ]) {
    const res = Readable.from([
      'data: {"choices":[{"delta":{"content":"part"}}]}\n',
      "data: " + invalid + "\ndata: [DONE]\n",
    ]) as IncomingMessage;
    await assert.rejects(
      readStream(res, "openai", () => {}, new AbortController().signal),
      /Invalid stream data/,
    );
    assert(res.destroyed);
  }
});

void test("legacy profiles retain their ID, grants and shortcuts without trusting stored helpers", async () => {
  const grant = JSON.stringify(["existing", "Codex", ""]);
  const local = {
    chat: "existing",
    profiles: [
      {
        id: "existing",
        service: "Codex",
        shortcuts: [{ name: "/demo", model: "", template: "Hi" }],
      },
    ],
    vaultReaders: [grant, null],
    fullNoteReaders: "yes",
    sources: "true",
    helper: { path: "untrusted", sha256: "x" },
  };
  const app = {
    loadLocalStorage: (key: string) => (key === localKey ? local : null),
  } as unknown as App;
  const loaded = await loadLocal(app, "synthetic-vault");
  assert.equal(loaded.profiles[0].id, loaded.chat);
  assert.equal(loaded.profiles[0].shortcuts?.[0].name, "/demo");
  assert.deepEqual(loaded.vaultReaders, [grant]);
  assert.deepEqual(loaded.fullNoteReaders, []);
  assert.equal(loaded.sources, false);
  assert.equal(loaded.helper, undefined);
});

void test("unrecognized history stays on disk without breaking resume or save", () => {
  const old = { id: "old", messages: [null] };
  let saved: unknown = [old];
  const app = {
    loadLocalStorage: () => saved,
    saveLocalStorage: (_key: string, value: unknown) => {
      saved = value;
    },
  } as unknown as App;
  const message = { role: "user" as const, content: "hello" };
  const chat = {
    id: "new",
    recipient: "local",
    updated: 5,
    messages: [message],
  };
  remember(app, chat);
  assert.deepEqual(history(app), [chat]);
  assert.deepEqual(saved, [chat, old]);
});
