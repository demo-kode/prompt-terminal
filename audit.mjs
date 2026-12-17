import { readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
const artifacts = ["main.js", "manifest.json", "styles.css"];
assert.deepEqual(readdirSync("dist").sort(), artifacts);
const files = execFileSync(
  "git",
  ["ls-files", "-co", "--exclude-standard", "-z"],
  { encoding: "utf8" },
)
  .split("\0")
  .filter(Boolean);
const sensitive = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\b(?:sk-|gh[pousr]_|AKIA)[a-zA-Z0-9_-]{16,}/,
  /\/(home|Users)\/[\w.-]+\//,
  /\b[\w.+-]+@[\w.-]+\.(?:ca|com|org|net)\b/i,
];
for (const file of [...files, ...artifacts.map((f) => "dist/" + f)]) {
  const text = readFileSync(file, "utf8").split(
    "/*! Third-party licenses\n",
  )[0];
  if (sensitive.some((re) => re.test(text)))
    throw Error("Inspect possible private data in " + file);
}
for (const file of artifacts)
  assert.deepEqual(readFileSync(file), readFileSync("dist/" + file));
console.log("Checked source and three release files.");
