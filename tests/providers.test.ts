import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import { Readable } from "node:stream";
import { provider, endpoint, readStream } from "../src/providers";
import { profile } from "../src/types";
const signal = AbortSignal.timeout(10000);
void test("reject unsafe transport and missing credentials", () => {
  for (const url of [
    "http://example.org",
    "https://test@example.invalid",
    "https://example.org?key=test",
  ])
    assert.throws(() =>
      endpoint({ ...profile("OpenAI-compatible"), endpoint: url }),
    );
  for (const kind of ["OpenAI", "Anthropic"] as const)
    assert.throws(() => provider(profile(kind), ""), /key/);
});
void test("all streaming protocols require completion and reject truncation", async () => {
  const data = [
    [
      "anthropic",
      'data: {"type":"content_block_delta","delta":{"text":"ok"}}',
      'data: {"type":"message_stop"}',
    ],
    [
      "openai",
      'data: {"choices":[{"delta":{"content":"ok"}}]}',
      "data: [DONE]",
    ],
    ["ollama", '{"message":{"content":"ok"}}', '{"done":true}'],
  ] as const;
  for (const [kind, chunk, end] of data) {
    let result = "";
    const run = (body: string) =>
      readStream(
        Readable.from([body.slice(0, 7), body.slice(7)]) as IncomingMessage,
        kind,
        (s) => (result += s),
        signal,
      );
    await run(chunk + "\r\n" + end + "\n");
    assert.equal(result, "ok");
    await assert.rejects(run(chunk), /interrupted/);
  }
});
void test("HTTP discovery, unauthorized key, cancellation and unavailable provider", async (t) => {
  let requests = 0;
  const server = createServer((req, res) => {
    requests++;
    if (req.headers.authorization !== "Bearer fixture") {
      res.writeHead(401);
      res.end("sensitive");
      return;
    }
    if (req.url === "/models") {
      res.end(
        JSON.stringify({ data: [{ id: "demo", reasoning_efforts: ["high"] }] }),
      );
      return;
    }
    res.write('data: {"choices":[{"delta":{"content":"part"}}]}\n');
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
  const p = {
    ...profile("OpenAI-compatible"),
    model: "demo",
    endpoint: "http://127.0.0.1:" + addr.port,
  };
  await assert.rejects(
    provider(p, "invalid").models(signal),
    /Authentication failed/,
  );
  const client = provider(p, "fixture");
  assert.deepEqual((await client.models(signal))[0].efforts, ["high"]);
  const c = new AbortController();
  await assert.rejects(
    client.stream(
      "test",
      [],
      () => c.abort(),
      AbortSignal.any([signal, c.signal]),
    ),
  );
  assert.ok(c.signal.aborted);
  assert.equal(requests, 3);
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  await assert.rejects(client.models(signal), /unavailable/);
});

void test("raw event limits apply before parsing even for ignored or unfinished lines", async () => {
  for (const chunks of [
    ["x".repeat(1_048_577)],
    ["data: ", "x".repeat(700000), "x".repeat(400000)],
  ]) {
    const res = Readable.from(chunks) as IncomingMessage;
    await assert.rejects(
      readStream(res, "openai", () => assert.fail(), AbortSignal.timeout(1000)),
      /event too large/,
    );
    assert(res.destroyed);
  }
});
void test("stream limits count raw bytes, handle split Unicode and close idle input", async () => {
  const { boundedLines } = await import("../src/stream");
  async function collect(input: Readable) {
    const result: string[] = [];
    for await (const line of boundedLines(input, {
      lineBytes: 10,
      totalBytes: 16,
      timeout: 50,
    }))
      result.push(line);
    return result;
  }
  const bytes = Buffer.from("é\r\nx\n");
  assert.deepEqual(
    await collect(Readable.from([bytes.subarray(0, 1), bytes.subarray(1)])),
    ["é", "x"],
  );
  await assert.rejects(
    collect(Readable.from(["é".repeat(6)])),
    /event too large/,
  );
  await assert.rejects(
    collect(Readable.from(["12345678\n", "12345678\n"])),
    /response too large/,
  );
  const stall = new Readable({ read() {} });
  await assert.rejects(collect(stall), /stalled/);
  assert(stall.destroyed);
});
