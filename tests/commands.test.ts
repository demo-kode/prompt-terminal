import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addShortcut,
  branch,
  chatStatus,
  commandList,
  commandGroups,
  modelPrompt,
} from "../src/commands";
import {
  profile,
  recipient,
  needsConsent,
  type Conversation,
} from "../src/types";
import { usageText } from "../src/codex";
import { provider } from "../src/providers";
import { createServer } from "node:http";

void test("help and autocomplete expose only applicable commands", () => {
  const codex = commandList(profile("Codex"));
  const ollama = commandList(profile("Ollama"));
  const claude = commandList(profile("Anthropic"));
  assert.ok(codex["/usage"] && !ollama["/usage"] && !claude["/usage"]);
  assert.ok(ollama["/show"] && !codex["/show"]);
  assert.ok(claude["/context"] && claude["/fork"]);
  for (const list of [codex, ollama, claude]) {
    assert.ok(list["/status"] && list["/today"] && list["/commands"]);
    assert.ok(!list["/shell"] && !list["/exec"]);
  }
});
void test("shortcuts stay scoped and cannot shadow reserved names", () => {
  const p = profile("OpenAI-compatible");
  p.model = "demo";
  addShortcut(p, "/Explain-this", "Explain {{args}}");
  assert.ok(commandList(p)["/explain-this"]);
  for (const other of [
    { ...p, model: "second" },
    { ...p, endpoint: "https://example.invalid" },
    profile(p.service),
  ])
    assert.equal(commandList(other)["/explain-this"], undefined);
  for (const name of [
    "/today",
    "/new",
    "/show",
    "/usage",
    "/explain-this",
    "two words",
    "/;ls",
    "../test",
  ])
    assert.throws(() => addShortcut(p, name, "text"));
  assert.throws(() => addShortcut(p, "test", " "));
});
void test("shortcuts pass literal arguments without reinterpreting instructions", () => {
  const p = profile("OpenAI");
  addShortcut(p, "explain", "Explain {{args}}");
  addShortcut(p, "clean", "Polish");
  assert.equal(
    modelPrompt(p, "/explain", "$& /today", ""),
    "Explain $& /today",
  );
  assert.equal(
    modelPrompt(p, "/clean", "two\nlines", ""),
    "Polish\ntwo\nlines",
  );
  assert.equal(modelPrompt(p, "/send", "/today hi", ""), "/today hi");
  assert.throws(() => modelPrompt(p, "/send", "", ""));
  assert.match(modelPrompt(p, "/plan", "test", ""), /plan only/);
  assert.match(modelPrompt(p, "/review", "test", ""), /Review/);
});
void test("fork and compaction preserve the original chat and provider consent", () => {
  const p = profile("Codex");
  const original: Conversation = {
    id: "first",
    recipient: recipient(p),
    updated: 0,
    messages: [{ role: "user", content: "hello" }],
  };
  const copy = branch(original);
  assert.notEqual(copy.id, original.id);
  copy.messages[0].content = "edited";
  assert.equal(original.messages[0].content, "hello");
  const next = profile("Anthropic");
  assert.ok(needsConsent(copy, next));
  const compact = branch(original, "summary", recipient(next));
  assert.equal(compact.messages[1].content, "summary");
  assert.ok(needsConsent(compact, p));
  assert.match(chatStatus(p, original), /5 characters/);
});
void test("Codex usage handles missing limits and two windows", () => {
  assert.match(usageText({}), /unavailable/);
  assert.equal(
    usageText({
      primary: { usedPercent: 0, windowDurationMins: 300 },
      secondary: { usedPercent: 42, windowDurationMins: 10080 },
    }),
    "5 h · 0% used\n168 h · 42% used",
  );
});
void test("Ollama model inspection sends only model ID and displays metadata", async (t) => {
  let body = "",
    path = "";
  const server = createServer((req, res) => {
    path = req.url ?? "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      body += chunk;
    });
    req.once("end", () => {
      res.end(
        JSON.stringify({
          details: { family: "local", parameter_size: "1B" },
          capabilities: ["thinking"],
          system: "not displayed",
        }),
      );
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw Error();
  const client = provider(
    {
      ...profile("Ollama"),
      model: "demo",
      endpoint: "http://127.0.0.1:" + addr.port,
    },
    "",
  );
  assert.equal(
    await client.inspect!(AbortSignal.timeout(5000)),
    "demo · local · 1B · thinking",
  );
  assert.equal(path, "/api/show");
  assert.deepEqual(JSON.parse(body), { model: "demo" });
});

void test("filtered groups separate terminal actions, provider commands and saved prompts without orphan headings", () => {
  const p = profile("Codex");
  addShortcut(p, "explain", "Explain");
  const groups = commandGroups(p);
  assert.deepEqual(
    groups.map((g) => g.label),
    ["Prompt Terminal", "Model commands"],
  );
  const [terminal, model] = groups.map((g) => g.items.map(([name]) => name));
  assert.ok(terminal.includes("/today") && terminal.includes("/commands"));
  for (const name of ["/model", "/plan", "/usage", "/explain"])
    assert.ok(model.includes(name) && !terminal.includes(name));
  assert.deepEqual(
    commandGroups(p, "/us").map((g) => g.label),
    ["Model commands"],
  );
  assert.deepEqual(
    commandGroups(p, "/tod").map((g) => g.label),
    ["Prompt Terminal"],
  );
  assert.deepEqual(commandGroups(p, "/unknown"), []);
  assert.equal(
    new Set([...terminal, ...model]).size,
    terminal.length + model.length,
  );
});
