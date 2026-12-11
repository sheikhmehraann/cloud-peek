import { Buffer } from "node:buffer";

export function encodeMediaKey(providerId: string, itemId: string): string {
  if (!providerId || !itemId) throw new Error("Provider and item id are required");
  return `${providerId}~${Buffer.from(itemId, "utf8").toString("base64url")}`;
}

export interface DecodedMediaKey {
  providerId: string;
  itemId: string;
}

export function decodeMediaKey(key: string): DecodedMediaKey | null {
  if (!key || key.length > 4096) return null;
  const separator = key.indexOf("~");
  if (separator < 1) return null;
  const providerId = key.slice(0, separator);
  const encoded = key.slice(separator + 1);
  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(providerId)) return null;
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded)) return null;
  try {
    const itemId = Buffer.from(encoded, "base64url").toString("utf8");
    if (!itemId || itemId.length > 3000) return null;
    return { providerId, itemId };
  } catch {
    return null;
  }
}

export function stableId(parts: Array<string | number>): string {
  return Buffer.from(parts.join("|"), "utf8").toString("base64url").slice(0, 40);
}
