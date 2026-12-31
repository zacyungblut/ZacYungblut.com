"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { isAdminAuthed } from "@/lib/admin-auth";
import { read, write, remove, list, mutate } from "@/lib/discovery/store";
import { songSchema, settingsSchema, variants } from "@/lib/discovery/model";
import { decrypt, digest, mockMode, now, token } from "@/lib/discovery/config";
import { settings, acquisitionId } from "@/lib/discovery/events";
import { sessionId } from "@/lib/discovery/http";
import { deleteSession } from "@/lib/discovery/service";
import { flushProviders, handleTwilio } from "@/lib/discovery/providers";
import { supabaseAdmin } from "@/lib/supabase-admin";
async function admin() {
  if (!(await isAdminAuthed()))
    throw new Error("Admin authorization required.");
}
export async function saveSong(input: unknown, revision: number) {
  await admin();
  const song = songSchema.parse(input);
  const reserved = [
    "admin",
    "api",
    "app",
    "song",
    "stats",
    "privacy",
    "terms",
    "support",
    "t",
    "listen",
  ];
  if (reserved.includes(song.slug)) throw new Error("This slug is reserved.");
  if ((await list("songs", { slug: song.slug })).some((s) => s.id !== song.id))
    throw new Error("That slug already exists.");
  if (!mockMode() && song.demo)
    throw new Error(
      "Replace development placeholders before saving a live song.",
    );
  if (!(await write("songs", song, revision)))
    throw new Error("This song changed. Reload before editing.");
  revalidatePath(`/${song.slug}`);
  revalidatePath("/admin/discovery");
  return { ok: true };
}
export async function saveSettings(form: FormData) {
  await admin();
  const current = await settings();
  const row = await read("settings", "main");
  const result = settingsSchema.safeParse({
    ...current,
    version: current.version + 1,
    active: form.get("active") === "on",
    name: String(form.get("name")),
    allocation: Object.fromEntries(
      variants.map((v) => [v, Number(form.get(v))]),
    ),
    arms: Object.fromEntries(
      variants.map((v) => [
        v,
        {
          question: form.get(`question_${v}`),
          ...(form.get(`contact_${v}`) === "email"
            ? { phone: "off", email: true }
            : { phone: form.get(`contact_${v}`) }),
        },
      ]),
    ),
    highRating: Number(form.get("highRating")),
    qualification: {
      mode: form.get("mode"),
      seconds: Number(form.get("seconds")),
      threshold: Number(form.get("threshold")),
      weights: Object.fromEntries(
        ["preview", "intent", "more", "subscriber", "click"].map((k) => [
          k,
          Number(form.get(`weight_${k}`)),
        ]),
      ),
    },
    forwardEvents: String(form.get("events"))
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
    smsTemplate: String(form.get("smsTemplate")),
  });
  if (!result.success)
    redirect(
      `/admin/discovery?error=${encodeURIComponent(result.error.issues[0]?.message || "Invalid settings.")}`,
    );
  if (!(await write("settings", result.data, row?.revision ?? 0)))
    redirect(
      "/admin/discovery?error=Configuration+changed.+Reload+before+editing.",
    );
  revalidatePath("/admin/discovery");
  redirect("/admin/discovery?saved=1");
}
export async function qaVariant(form: FormData) {
  await admin();
  const variant = String(form.get("variant"));
  const songId = String(form.get("songId"));
  if (!variants.includes(variant as (typeof variants)[number]))
    throw new Error("Invalid variant.");
  const song = await read("songs", songId);
  if (!song) throw new Error("Song not found.");
  const id = await sessionId(true);
  await remove("acquisitions", acquisitionId(id, songId));
  (await cookies()).set("music_qa", variant, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 3600,
  });
  redirect(`/${song.data.slug}`);
}
export async function addSpend(form: FormData) {
  await admin();
  const amount = Number(form.get("amount"));
  const currency = String(form.get("currency")).toUpperCase();
  const date = String(form.get("date"));
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > 1e7 ||
    !/^[A-Z]{3}$/.test(currency) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date)
  )
    throw new Error("Use a valid date, positive amount, and currency.");
  await write("spend", {
    id: token(),
    campaign: String(form.get("campaign")).slice(0, 200),
    amount,
    currency,
    date,
  });
  revalidatePath("/admin/discovery");
}
export async function importSpend(form: FormData) {
  await admin();
  const file = form.get("csv");
  if (!(file instanceof File) || file.size > 100000)
    throw new Error("Upload a CSV under 100 KB.");
  const text = await file.text();
  const lines = text.trim().split(/\r?\n/);
  if (lines.shift()?.trim() !== "date,campaign,amount,currency")
    throw new Error("Expected date,campaign,amount,currency header.");
  if (lines.length > 500) throw new Error("Maximum 500 rows.");
  const values = lines.map((line) => {
    if (line.includes('"'))
      throw new Error(
        "Use plain fields without commas or quotes in campaign names.",
      );
    const [date, campaign, amount, currency] = line
      .split(",")
      .map((x) => x.trim());
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !/^[A-Z]{3}$/.test(currency) ||
      !Number.isFinite(Number(amount)) ||
      Number(amount) <= 0
    )
      throw new Error("Invalid spend row.");
    return {
      id: digest(`spend:${line}`),
      date,
      campaign,
      amount: Number(amount),
      currency,
    };
  });
  for (const v of values) await write("spend", v);
  revalidatePath("/admin/discovery");
}
export async function uploadTarget(
  kind: "artwork" | "preview",
  type: string,
  size: number,
) {
  await admin();
  const allowed =
    kind === "artwork"
      ? ["image/jpeg", "image/png", "image/webp"]
      : ["audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/ogg"];
  if (!allowed.includes(type) || size <= 0 || size > 12 * 1024 * 1024)
    throw new Error("Use a supported image/audio file under 12 MB.");
  const ext: Record<string, string> = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/ogg": "ogg",
  };
  const name = `${kind}/${token()}.${ext[type]}`;
  if (mockMode())
    return {
      url: `/api/discovery/media/${encodeURIComponent(name.replaceAll("/", "_"))}`,
      publicUrl: `/api/discovery/media/${encodeURIComponent(name.replaceAll("/", "_"))}`,
      mock: true,
    };
  const { data, error } = await supabaseAdmin.storage
    .from("discovery-media")
    .createSignedUploadUrl(name);
  if (error || !data) throw new Error("Could not create storage upload.");
  return {
    url: data.signedUrl,
    publicUrl: supabaseAdmin.storage.from("discovery-media").getPublicUrl(name)
      .data.publicUrl,
    mock: false,
  };
}
export async function flushQueue() {
  await admin();
  await flushProviders();
  revalidatePath("/admin/discovery");
}
export async function mockCallback(form: FormData) {
  await admin();
  if (!mockMode()) throw new Error("Mock tooling is disabled.");
  const id = String(form.get("id"));
  const sms = await read("sms", id);
  if (!sms) throw new Error("Message missing.");
  await handleTwilio(
    {
      MessageSid: sms.data.providerId ?? `MOCK${id.slice(0, 30)}`,
      MessageStatus: String(form.get("status")),
    },
    id,
  );
  revalidatePath("/admin/discovery");
}
export async function unsubscribeContact(form: FormData) {
  await admin();
  const id = digest(`phone:${String(form.get("phone")).trim()}`);
  const c = await read("contacts", id);
  if (c) {
    await mutate("contacts", id, (v) => ({
      ...v,
      marketing: false,
      stopped: true,
      unsubscribeAt: now(),
    }));
    await write("consents", {
      id: token(),
      contactId: id,
      kind: "unsubscribe",
      language: "Owner-processed unsubscribe request",
      version: "manual-1",
      at: now(),
      granted: false,
    });
  }
  revalidatePath("/admin/discovery");
}
export async function deleteContact(form: FormData) {
  await admin();
  const id = digest(`phone:${String(form.get("phone")).trim()}`);
  const sessions = await list("sessions", { contactId: id });
  for (const s of sessions) await deleteSession(s.id);
  for (const table of ["links", "sms", "events", "consents"] as const) {
    for (const row of await list(table, { contactId: id } as never))
      await remove(table, row.id);
  }
  await remove("contacts", id);
  revalidatePath("/admin/discovery");
}
export async function getMockMessageLink(id: string) {
  await admin();
  if (!mockMode()) throw new Error("Mock tooling is disabled.");
  const s = await read("sms", id);
  return s ? `/t/${decrypt(s.data.encryptedToken)}` : null;
}
