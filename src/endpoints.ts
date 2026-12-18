import { hasControl, isList } from "./validation";

// Keep the original spelling for valid SecretStorage IDs.
export function validBase(value: string) {
  if (
    !/^https?:\/\/[^/]/i.test(value) ||
    /[\s\\?#]/.test(value) ||
    hasControl(value)
  )
    return false;
  try {
    const url = new URL(value);
    return (
      !url.username &&
      !url.password &&
      !value.split("/")[2].includes("@") &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
    );
  } catch {
    return false;
  }
}
export function cleanBase(value: string) {
  return validBase(value) ? value : "";
}
export function recipientId(value: string) {
  try {
    const parts: unknown = JSON.parse(value);
    if (
      isList(parts) &&
      parts.length === 3 &&
      typeof parts[0] === "string" &&
      typeof parts[1] === "string" &&
      typeof parts[2] === "string" &&
      (!parts[2] || validBase(parts[2]))
    )
      return parts[0];
  } catch {
    return undefined;
  }
}

export function validRecipient(value: string) {
  return recipientId(value) !== undefined;
}
