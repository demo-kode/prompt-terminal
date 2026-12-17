// Keep the original spelling for valid SecretStorage IDs.
export function validBase(value: string) {
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\?#\x00-\x1f]/.test(value))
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
export function validRecipient(value: string) {
  try {
    const parts = JSON.parse(value);
    return (
      Array.isArray(parts) &&
      parts.length === 3 &&
      typeof parts[2] === "string" &&
      (!parts[2] || validBase(parts[2]))
    );
  } catch {
    return false;
  }
}
