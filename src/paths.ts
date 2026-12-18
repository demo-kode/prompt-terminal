import { hasControl } from "./validation";
import { lstat, realpath, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

export function visible(path: string) {
  return (
    /\.md$/i.test(path) &&
    !/[\\:]/.test(path) &&
    !hasControl(path) &&
    !isAbsolute(path) &&
    !path.split("/").some((p) => !p || p.startsWith("."))
  );
}

function missing(e: unknown) {
  return (e as NodeJS.ErrnoException).code === "ENOENT";
}

// Walk from the real vault root. Even a missing note may have a linked parent.
export async function checkedNote(
  root: string,
  path: string,
  allowMissing = false,
) {
  if (!visible(path)) throw Error("Select a vault Markdown note.");
  let current = await realpath(root);
  const parts = path.split("/");
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    const entry = await lstat(current).catch((e) => {
      if (allowMissing && missing(e)) return null;
      throw e;
    });
    if (!entry) return;
    const last = index === parts.length - 1;
    if (
      entry.isSymbolicLink() ||
      (last ? !entry.isFile() || entry.nlink !== 1 : !entry.isDirectory())
    )
      throw Error("Linked or non-regular vault files are unavailable.");
  }
}

export async function sameFile(a: string, b: string) {
  if (a === b) return true;
  const identity = (path: string) =>
    stat(path, { bigint: true }).catch((e) => {
      if (missing(e)) return null;
      throw e;
    });
  const [x, y] = await Promise.all([identity(a), identity(b)]);
  return !!x && !!y && x.dev === y.dev && x.ino === y.ino;
}
