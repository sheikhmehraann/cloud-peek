import "server-only";
import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { ensureProfile } from "@/lib/db/queries";

const PROFILE_COOKIE = "cloudpeek_profile";
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function getProfileIdOptional(): Promise<string | null> {
  const store = await cookies();
  const value = store.get(PROFILE_COOKIE)?.value;
  return value && UUID_REGEX.test(value) ? value : null;
}

export async function getOrCreateProfileId(): Promise<string> {
  const store = await cookies();
  const existing = store.get(PROFILE_COOKIE)?.value;
  if (existing && UUID_REGEX.test(existing)) {
    await ensureProfile(existing);
    return existing;
  }

  const id = randomUUID();
  store.set(PROFILE_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  await ensureProfile(id);
  return id;
}

export async function rotateProfileId(oldId: string | null): Promise<string> {
  const store = await cookies();
  const id = randomUUID();
  store.set(PROFILE_COOKIE, id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  if (oldId) {
    const { resetProfile } = await import("@/lib/db/queries");
    await resetProfile(oldId);
  }
  await ensureProfile(id);
  return id;
}

export { PROFILE_COOKIE };
