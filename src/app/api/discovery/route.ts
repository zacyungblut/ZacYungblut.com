import { after } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { guard, json, sessionId } from "@/lib/discovery/http";
import {
  context,
  findSong,
  openSession,
  consent,
  playback,
  feedback,
  requestSMS,
  visitLink,
  heartbeatSchema,
  deleteSession,
} from "@/lib/discovery/service";
import { flushProviders } from "@/lib/discovery/providers";
import { isAdminAuthed } from "@/lib/admin-auth";
import { rateLimit } from "@/lib/discovery/store";
import { digest, mockMode, now } from "@/lib/discovery/config";
import { flow, variants } from "@/lib/discovery/model";
import { emit, settings } from "@/lib/discovery/events";
export const runtime = "nodejs";
export const maxDuration = 60;
const base = z.object({
  action: z.enum([
    "open",
    "consent",
    "playback",
    "feedback",
    "phone",
    "visit",
    "delete",
    "phoneShown",
  ]),
  songId: z.string().max(100).optional(),
  slug: z.string().max(100).optional(),
});
export async function POST(request: Request) {
  try {
    await guard(request);
    if (Number(request.headers.get("content-length")) > 12000)
      return json({ error: "Request too large." }, 413);
    const raw = await request.text();
    if (raw.length > 12000) return json({ error: "Request too large." }, 413);
    const input = JSON.parse(raw);
    const body = base.parse(input);
    const id = await sessionId(body.action === "open");
    after(async () => {
      try {
        await flushProviders();
      } catch {
        console.error(
          "Discovery provider flush failed; cron will retry eligible work.",
        );
      }
    });
    if (body.action === "delete") {
      await deleteSession(id);
      (await cookies()).delete("music_session");
      return json({ ok: true });
    }
    if (body.action === "open") {
      const song = await findSong(body.slug ?? "");
      if (!song) return json({ error: "Song not found." }, 404);
      const admin = await isAdminAuthed();
      const qa = (await cookies()).get("music_qa")?.value;
      const force =
        admin && variants.includes(qa as (typeof variants)[number])
          ? (qa as (typeof variants)[number])
          : undefined;
      const result = await openSession(
        id,
        song,
        admin,
        z.record(z.string(), z.unknown()).parse(input.params ?? {}),
        force,
      );
      const cfg = await settings();
      return json({
        ...flow(result.acquisition, song),
        answer: result.acquisition.answer,
        phone: result.acquisition.phone,
        seconds: result.acquisition.seconds,
        consent: result.session.consent,
        events: result.events,
        mock: mockMode(),
        smsAvailable:
          song.sms &&
          (mockMode() || Boolean(song.spotify || song.apple)) &&
          (mockMode() ||
            (process.env.SMS_SENDING_ENABLED === "true" &&
              Boolean(
                process.env.TWILIO_ACCOUNT_SID &&
                process.env.TWILIO_AUTH_TOKEN &&
                process.env.TWILIO_MESSAGING_SERVICE_SID,
              ))),
        pixel:
          process.env.META_FORWARDING_ENABLED === "true" &&
          !mockMode() &&
          !result.session.internal
            ? process.env.META_PIXEL_ID
            : null,
        forwardEvents: cfg.forwardEvents,
        serverTime: now(),
      });
    }
    const ctx = await context(id, body.songId ?? "");
    switch (body.action) {
      case "consent": {
        const data = z
          .object({
            analytics: z.boolean(),
            meta: z.boolean(),
            params: z.record(z.string(), z.unknown()).default({}),
            fbp: z
              .string()
              .regex(/^fb\.\d+\.\d+\.[\w-]+$/)
              .optional(),
            fbc: z
              .string()
              .regex(/^fb\.\d+\.\d+\.[\w-]+$/)
              .optional(),
          })
          .parse(input);
        const result = await consent(ctx.session, ctx.song, {
          ...data,
          userAgent: request.headers.get("user-agent") ?? undefined,
        });
        return json({ consent: result.session.consent, events: result.events });
      }
      case "phoneShown":
        return json({
          events: [
            await emit(ctx.session, ctx.acquisition, "PhoneFormShown"),
          ].filter(Boolean),
        });
      case "playback":
        return json(
          await playback(
            ctx.session,
            ctx.acquisition,
            heartbeatSchema.parse(input),
          ),
        );
      case "feedback": {
        const data = z
          .object({
            answer: z.string().max(100),
            text: z.string().max(2000).default(""),
          })
          .parse(input);
        return json(
          await feedback(
            ctx.session,
            ctx.acquisition,
            ctx.song,
            data.answer,
            data.text,
          ),
        );
      }
      case "phone": {
        const ip = process.env.VERCEL
          ? (request.headers.get("x-vercel-forwarded-for")?.split(",")[0] ??
            "unknown")
          : "local";
        await rateLimit(`sms-ip:${digest(ip)}`, 8, 86400);
        const data = z
          .object({
            phone: z.string().max(40),
            marketing: z.boolean(),
            website: z.string().max(100).default(""),
          })
          .parse(input);
        return json(
          await requestSMS(
            ctx.session,
            ctx.acquisition,
            ctx.song,
            data.phone,
            data.marketing,
            data.website,
          ),
        );
      }
      case "visit":
        return json({
          events: await visitLink(
            ctx.session,
            ctx.acquisition,
            z.string().max(100).parse(input.token),
            request.headers.get("user-agent") ?? "",
          ),
        });
      default:
        return json({ error: "Unknown action." }, 400);
    }
  } catch (error) {
    const message =
      error instanceof z.ZodError
        ? error.issues[0]?.message
        : error instanceof Error
          ? error.message
          : "Unable to complete the request.";
    return json({ error: message }, message?.includes("Too many") ? 429 : 400);
  }
}
