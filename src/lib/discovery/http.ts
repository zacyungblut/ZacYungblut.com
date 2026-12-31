import "server-only";
import { cookies, headers } from "next/headers";
import { digest, signed, unsigned, token, mockMode, siteUrl } from "./config";
import { safeMetaData } from "./events";
import type { Event } from "./model";
import { rateLimit } from "./store";
export const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 60 * 60 * 24 * 180,
});
export async function sessionId(create = false) {
  const c = await cookies();
  const existing = unsigned(c.get("music_session")?.value);
  if (existing) return existing;
  if (!create) throw new Error("Session expired. Reload the page.");
  const id = token();
  c.set("music_session", signed(id), cookieOptions());
  return id;
}
export async function guard(request: Request) {
  const origin = request.headers.get("origin");
  const expected = siteUrl();
  if (
    !origin ||
    (origin !== expected &&
      !(
        mockMode() &&
        ["http://localhost:3018", "http://127.0.0.1:3018"].includes(origin)
      ))
  )
    throw new Error("Request origin not allowed.");
  const h = await headers();
  const ip = process.env.VERCEL
    ? (h.get("x-vercel-forwarded-for")?.split(",")[0] ?? "unknown")
    : "local";
  await rateLimit(`api:${digest(ip)}`, 600, 600);
}
export const json = (value: unknown, status = 200) =>
  Response.json(
    value && typeof value === "object" && "events" in value
      ? {
          ...value,
          events: ((value as { events: Event[] }).events ?? [])
            .filter(Boolean)
            .map((e) => ({ id: e.id, name: e.name, data: safeMetaData(e) })),
        }
      : value,
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    },
  );
