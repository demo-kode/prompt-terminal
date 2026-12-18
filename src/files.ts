import { Buffer } from "node:buffer";
import { open, realpath } from "node:fs/promises";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Local } from "./types";

export async function externalLog(path: string) {
  if (!/\.md$/i.test(path)) throw Error("Choose a Markdown file.");
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > 16000000)
      throw Error("Invalid or oversized work log.");
    return await file.readFile("utf8");
  } finally {
    await file.close();
  }
}
export async function helperContext(
  helper: NonNullable<Local["helper"]>,
  signal: AbortSignal,
) {
  const path = await realpath(helper.path);
  const file = await open(path, "r");
  const digest = createHash("sha256");
  try {
    if (!(await file.stat()).isFile()) throw Error("Invalid helper.");
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      if (!Buffer.isBuffer(chunk)) throw Error("Invalid helper data.");
      digest.update(chunk);
    }
  } finally {
    await file.close();
  }
  if (digest.digest("hex") !== helper.sha256)
    throw Error("Helper changed. Trust required.");
  const { stdout } = await promisify(execFile)(path, [], {
    cwd: homedir(),
    timeout: 25000,
    signal,
    maxBuffer: 256000,
    windowsHide: true,
  });
  if (!stdout.trim()) throw Error("Helper returned no evidence.");
  return stdout;
}
