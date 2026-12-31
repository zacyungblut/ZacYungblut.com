import "server-only";
import { cookies } from "next/headers";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
const mac = (value: string, password: string) =>
  createHmac("sha256", password).update(`admin-v2:${value}`).digest("hex");
export function adminSession(password: string) {
  const value = `${Math.floor(Date.now() / 1000)}.${randomBytes(16).toString("hex")}`;
  return `${value}.${mac(value, password)}`;
}
export function checkAdminSession(cookie: string, password: string) {
  const parts = cookie.split(".");
  if (parts.length !== 3) return false;
  const value = `${parts[0]}.${parts[1]}`;
  const age = Date.now() / 1000 - Number(parts[0]);
  const expected = Buffer.from(mac(value, password));
  const supplied = Buffer.from(parts[2]);
  return (
    age >= 0 &&
    age < 43200 &&
    supplied.length === expected.length &&
    timingSafeEqual(supplied, expected)
  );
}
export async function isAdminAuthed(): Promise<boolean> {
  const expected = process.env.ADMIN_PASSWORD;
  const cookieStore = await cookies();
  const value = cookieStore.get("admin_auth")?.value;
  return Boolean(expected && value && checkAdminSession(value, expected));
}
