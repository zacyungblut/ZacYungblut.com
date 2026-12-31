import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import dayjs from "dayjs";
export const mockMode = () =>
  process.env.DISCOVERY_MODE === "mock" &&
  process.env.NODE_ENV !== "production";
// Full forwarding has historically enabled both the Pixel and server events.
export function browserPixelId() {
  if (mockMode()) return null;
  const enabled =
    process.env.META_PIXEL_ENABLED === "true" ||
    process.env.META_FORWARDING_ENABLED === "true";
  const id = process.env.META_PIXEL_ID;
  return enabled && id && /^\d+$/.test(id) ? id : null;
}
export const now = () => dayjs().toISOString();
export const later = (seconds: number) =>
  dayjs().add(seconds, "second").toISOString();
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const token = () => randomBytes(32).toString("base64url");
export function secret() {
  const v = process.env.DISCOVERY_SECRET;
  if (!v || v.length < 32) {
    if (mockMode()) return "local-mock-only-secret-do-not-use-in-production";
    throw new Error("DISCOVERY_SECRET must have at least 32 characters.");
  }
  return v;
}
export const digest = (s: string) =>
  createHmac("sha256", secret()).update(s).digest("hex");
export const equal = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
export function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    Buffer.from(hash(secret()), "hex"),
    iv,
  );
  return Buffer.concat([
    iv,
    cipher.update(value),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64url");
}
export function decrypt(value: string) {
  const b = Buffer.from(value, "base64url");
  const c = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(hash(secret()), "hex"),
    b.subarray(0, 12),
  );
  c.setAuthTag(b.subarray(-16));
  return Buffer.concat([c.update(b.subarray(12, -16)), c.final()]).toString();
}
export function siteUrl() {
  const value =
    process.env.PUBLIC_SITE_URL || (mockMode() ? "http://localhost:3018" : "");
  if (!value) throw new Error("PUBLIC_SITE_URL is required.");
  return new URL(value).origin;
}
export const signed = (value: string) => `${value}.${digest(value)}`;
export function unsigned(value?: string) {
  if (!value) return null;
  const i = value.lastIndexOf(".");
  if (i < 0 || !equal(value.slice(i + 1), digest(value.slice(0, i))))
    return null;
  return value.slice(0, i);
}
