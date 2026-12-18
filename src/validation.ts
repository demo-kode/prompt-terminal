// Keep data from JSON, storage and network boundaries unknown until checked.
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function record(value: unknown) {
  return isRecord(value) ? value : undefined;
}

export function isList(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

export function strings(value: unknown) {
  return isList(value)
    ? value.filter((item): item is string => typeof item === "string")
    : undefined;
}

export function parseObject(text: string) {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value)) throw Error("Expected a JSON object.");
  return value;
}

export function abortError(signal: AbortSignal) {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : Error("Request cancelled.");
}

export function hasControl(value: string) {
  for (let i = 0; i < value.length; i++)
    if (value.charCodeAt(i) < 32) return true;
  return false;
}
