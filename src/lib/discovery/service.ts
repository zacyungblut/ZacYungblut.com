import "server-only";
import { randomInt } from "node:crypto";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import dayjs from "dayjs";
import { z } from "zod";
import { read, write, mutate, list, rateLimit, remove } from "./store";
import { now, digest, encrypt, hash, token, mockMode } from "./config";
import { settings, emit, qualify, acquisitionId } from "./events";
import {
  assignVariant,
  consentText,
  consentVersion,
  disclosure,
  flow,
  type Song,
  type Session,
  type Acquisition,
  type Variant,
  type Attribution,
  type Event,
} from "./model";

export async function findSong(slug: string) {
  return (
    (await list("songs", { slug, active: true }, 2)).find(
      (s) => s.status !== "draft",
    ) ?? null
  );
}
export const getSong = async (id: string) =>
  (await read("songs", id))?.data ?? null;
const attributionKeys = [
  "fbclid",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "campaign_id",
  "adset_id",
  "ad_id",
];
export function attribution(input: Record<string, unknown>): Attribution {
  return Object.fromEntries(
    attributionKeys
      .filter((k) => typeof input[k] === "string")
      .map((k) => [k, String(input[k]).slice(0, 200)]),
  );
}
export async function openSession(
  id: string,
  song: Song,
  internal: boolean,
  params: Record<string, unknown>,
  force?: Variant,
) {
  const at = now();
  await write("sessions", {
    id,
    firstSeen: at,
    lastSeen: at,
    firstSong: song.id,
    firstTouch: {},
    lastTouch: {},
    consent: { analytics: false, meta: false, version: "tracking-1", at },
    internal,
  });
  const session = await mutate("sessions", id, (s) => {
    const attrs = s.consent.analytics ? attribution(params) : {};
    return {
      ...s,
      internal: s.internal || internal,
      lastSeen: at,
      firstTouch: Object.keys(s.firstTouch).length ? s.firstTouch : attrs,
      lastTouch: Object.keys(attrs).length ? attrs : s.lastTouch,
    };
  });
  const config = await settings();
  const key = acquisitionId(id, song.id);
  const variant =
    force && internal
      ? force
      : song.experiment && config.active
        ? assignVariant(config.allocation, randomInt(1_000_000) / 1_000_000)
        : "B";
  await write("acquisitions", {
    id: key,
    sessionId: id,
    songId: song.id,
    variant,
    arm: config.arms[variant],
    experimentVersion: config.version,
    assignedAt: at,
    attribution: session.lastTouch,
    seconds: 0,
    continuous: 0,
    duration: 0,
    started: false,
    completed: false,
    phone: false,
    subscriber: false,
    clicked: false,
    more: false,
  });
  const a = (await read("acquisitions", key))!.data;
  const events = await Promise.all([
    emit(
      session,
      a,
      "PageView",
      {},
      `PageView:${dayjs().format("YYYY-MM-DD")}`,
    ),
    emit(session, a, "VariantExposed"),
  ]);
  return { session, acquisition: a, events: events.filter(Boolean) };
}
export async function context(sessionId: string, songId: string) {
  const [s, a, song] = await Promise.all([
    read("sessions", sessionId),
    read("acquisitions", acquisitionId(sessionId, songId)),
    getSong(songId),
  ]);
  if (!s || !a || !song?.active || song.status === "draft")
    throw new Error("Session expired. Reload the song to continue.");
  return { session: s.data, acquisition: a.data, song };
}
export async function consent(
  session: Session,
  song: Song,
  input: {
    analytics: boolean;
    meta: boolean;
    params: Record<string, unknown>;
    fbp?: string;
    fbc?: string;
    userAgent?: string;
  },
) {
  const at = now();
  const updated = await mutate("sessions", session.id, (s) => ({
    ...s,
    consent: {
      analytics: input.analytics,
      meta: input.analytics && input.meta,
      version: "tracking-1",
      at,
    },
    firstTouch: input.analytics
      ? Object.keys(s.firstTouch).length
        ? s.firstTouch
        : attribution(input.params)
      : {},
    lastTouch: input.analytics ? attribution(input.params) : {},
    fbp: input.analytics && input.meta ? input.fbp?.slice(0, 200) : undefined,
    fbc: input.analytics && input.meta ? input.fbc?.slice(0, 400) : undefined,
    // Meta requires the browser user agent on website server events.
    userAgent:
      input.analytics && input.meta
        ? input.userAgent?.slice(0, 500)
        : undefined,
  }));
  await write("consents", {
    id: token(),
    sessionId: session.id,
    kind: "tracking",
    language:
      "Optional first-party analytics and separately optional Meta advertising measurement.",
    version: "tracking-1",
    at,
    granted: updated.consent.analytics,
  });
  const a = await mutate(
    "acquisitions",
    acquisitionId(session.id, song.id),
    (a) => ({ ...a, attribution: updated.lastTouch }),
  );
  const events: Event[] = [];
  if (input.analytics)
    for (const name of ["PageView", "VariantExposed"]) {
      const e = await emit(
        updated,
        a,
        name,
        {},
        name === "PageView" ? `PageView:${dayjs().format("YYYY-MM-DD")}` : name,
      );
      if (e) events.push(e);
    }
  return { session: updated, events };
}
export const heartbeatSchema = z.object({
  epoch: z.string().min(8).max(80),
  seq: z.number().int().nonnegative(),
  position: z.number().min(0).max(600),
  duration: z.number().min(0).max(600),
  audible: z.boolean(),
  playing: z.boolean(),
});
export async function playback(
  session: Session,
  a: Acquisition,
  input: z.infer<typeof heartbeatSchema>,
) {
  let delta = 0;
  let completed = false;
  let replay = false;
  const updated = await mutate("acquisitions", a.id, (current) => {
    delta = 0;
    completed = false;
    replay = false;
    if (
      current.playbackEpoch === input.epoch &&
      input.seq <= (current.heartbeatSeq ?? -1)
    )
      return current;
    const elapsed = current.lastHeartbeat
      ? Math.max(0, dayjs().diff(current.lastHeartbeat, "millisecond") / 1000)
      : 0;
    const positionDelta =
      input.position - (current.lastPosition ?? input.position);
    const sameEpoch = current.playbackEpoch === input.epoch;
    if (
      sameEpoch &&
      input.audible &&
      input.playing &&
      elapsed <= 5 &&
      positionDelta > 0 &&
      positionDelta <= elapsed + 0.35
    )
      delta = Math.min(elapsed, positionDelta, 3);
    replay = !sameEpoch && current.started;
    const seconds = current.seconds + delta;
    // Completion requires actual accumulated listening, never merely seeking to the end.
    completed =
      !current.completed &&
      input.duration > 0 &&
      input.position >= input.duration - 0.7 &&
      seconds >= input.duration * 0.9;
    const continuous =
      sameEpoch && delta > 0 ? (current.continuous ?? 0) + delta : 0;
    return {
      ...current,
      seconds,
      continuous,
      maxContinuous: Math.max(current.maxContinuous ?? 0, continuous),
      started: true,
      completed: current.completed || completed,
      lastHeartbeat: now(),
      lastPosition: input.position,
      playbackEpoch: input.epoch,
      heartbeatSeq: input.seq,
      duration: input.duration,
    };
  });
  const events: Event[] = [];
  const add = async (name: string, unique = name) => {
    const e = await emit(
      session,
      updated,
      name,
      { playback_seconds: Math.floor(updated.seconds) },
      unique,
    );
    if (e) events.push(e);
  };
  if (!a.started) await add("PreviewStarted");
  if (replay) await add("PreviewReplayed", `PreviewReplayed:${input.epoch}`);
  for (const threshold of [5, 10, 20, 30])
    if (updated.seconds >= threshold) await add(`Preview${threshold}Seconds`);
  if (updated.seconds >= (await settings()).qualification.seconds)
    await add("PreviewEngaged");
  if (completed) await add("PreviewCompleted");
  events.push(...(await qualify(session, updated)));
  return { seconds: updated.seconds, completed: updated.completed, events };
}
export async function feedback(
  session: Session,
  a: Acquisition,
  song: Song,
  answer: string,
  text: string,
) {
  const { question } = flow(a, song);
  if (!question) throw new Error("This variant does not collect an answer.");
  if (!question.options.includes(answer))
    throw new Error("Choose one of the available answers.");
  if (text.length > 2000)
    throw new Error("Feedback must be under 2,000 characters.");
  if (song.feedback === "required" && !text.trim())
    throw new Error("Add a word or two about the song.");
  const threshold = (await settings()).highRating;
  const rating = question.type === "rating" ? Number(answer) : undefined;
  const high = rating !== undefined && rating >= threshold;
  const savedFeedback = {
    id: a.id,
    sessionId: session.id,
    songId: song.id,
    answer,
    text,
    at: now(),
  };
  if (!(await write("feedback", savedFeedback)))
    await mutate("feedback", a.id, () => savedFeedback);
  const updated = await mutate("acquisitions", a.id, (v) => ({
    ...v,
    answer,
    questionType: question.type,
    rating,
    highRating: v.highRating || high,
    more: question.type === "yesno" && /^yes$/i.test(answer),
  }));
  return {
    events: [
      await emit(session, updated, "ListeningIntentSubmitted", { answer }),
      high
        ? await emit(session, updated, "HighRating", {
            rating,
            rating_threshold: threshold,
          })
        : null,
    ].filter(Boolean),
  };
}
export async function requestSMS(
  session: Session,
  a: Acquisition,
  song: Song,
  phone: string,
  marketing: boolean,
  honeypot: string,
) {
  if (honeypot) throw new Error("Unable to send this request.");
  if (
    !song.sms ||
    flow(a, song).phoneStep === "off" ||
    (!mockMode() && !song.spotify && !song.apple)
  )
    throw new Error(
      "Text delivery is unavailable. Listen using the links below.",
    );
  if (flow(a, song).question && !a.answer)
    throw new Error("Please answer the listening question first.");
  const parsed = parsePhoneNumberFromString(phone);
  if (!parsed?.isValid())
    throw new Error("Enter a valid international phone number.");
  const cid = digest(`phone:${parsed.number}`);
  const mid = hash(
    `song-sms:${cid}:${song.id}:${dayjs().format("YYYY-MM-DD")}`,
  );
  const previous = await read("sms", mid);
  if (previous) {
    const contact = await read("contacts", cid);
    await mutate("sessions", session.id, (s) => ({ ...s, contactId: cid }));
    await mutate("acquisitions", a.id, (v) => ({
      ...v,
      phone: true,
      subscriber: contact?.data.marketing === true,
      contactId: cid,
    }));
    return { status: previous.data.status, events: [], duplicate: true };
  }
  await rateLimit(`phone:${cid}`, 3, 86400);
  await rateLimit(`sms-session:${session.id}`, 3, 86400);
  if (
    !mockMode() &&
    (process.env.SMS_SENDING_ENABLED !== "true" ||
      !process.env.TWILIO_ACCOUNT_SID ||
      !process.env.TWILIO_AUTH_TOKEN ||
      !process.env.TWILIO_MESSAGING_SERVICE_SID)
  )
    throw new Error(
      "Text delivery is unavailable. You can still open the song below.",
    );
  const existing = await read("contacts", cid);
  if (existing?.data.stopped)
    throw new Error(
      "This number has opted out. Use the streaming links instead.",
    );
  await write("contacts", {
    id: cid,
    encryptedPhone: encrypt(parsed.number),
    createdAt: now(),
    lastEngagement: now(),
    marketing: false,
    stopped: false,
  });
  await mutate("contacts", cid, (c) => ({
    ...c,
    marketing: c.stopped ? false : c.marketing || marketing,
    lastEngagement: now(),
  }));
  await write("consents", {
    id: token(),
    sessionId: session.id,
    contactId: cid,
    kind: "one-time-song",
    language: `Text me the song. ${disclosure}`,
    version: consentVersion,
    at: now(),
    granted: true,
  });
  if (marketing)
    await write("consents", {
      id: token(),
      sessionId: session.id,
      contactId: cid,
      kind: "release-marketing",
      language: `${consentText} ${disclosure}`,
      version: consentVersion,
      at: now(),
      granted: true,
    });
  const raw = token();
  const lid = hash(raw);
  const claimed = await write("sms", {
    id: mid,
    sessionId: session.id,
    songId: song.id,
    contactId: cid,
    linkId: lid,
    encryptedToken: encrypt(raw),
    status: "queued",
    createdAt: now(),
    attempts: 0,
  });
  if (!claimed) {
    await remove("links", lid);
    return { status: "queued", events: [], duplicate: true };
  }
  await write("links", {
    id: lid,
    sessionId: session.id,
    songId: song.id,
    contactId: cid,
    smsId: mid,
    createdAt: now(),
  });
  await mutate("sessions", session.id, (s) => ({ ...s, contactId: cid }));
  const updated = await mutate("acquisitions", a.id, (v) => ({
    ...v,
    phone: true,
    subscriber: marketing || existing?.data.marketing === true,
    contactId: cid,
  }));
  const events = [
    await emit(session, updated, "PhoneSubmitted", {
      phone_submitted: true,
      sms_subscribed: marketing,
    }),
    ...(marketing
      ? [
          await emit(session, updated, "SMSMarketingSubscribed", {
            sms_subscribed: true,
          }),
        ]
      : []),
    ...(await qualify(session, updated)),
  ].filter(Boolean);
  return { status: "queued", events, duplicate: false };
}
export async function resolveLink(raw: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) return null;
  return (await read("links", hash(raw)))?.data ?? null;
}
export const isBot = (ua: string) =>
  /bot|crawl|spider|preview|facebookexternalhit|facebot|slack|whatsapp|telegram|headless|scanner|safelinks|proofpoint/i.test(
    ua,
  );
export async function visitLink(
  session: Session,
  a: Acquisition,
  raw: string,
  ua: string,
) {
  const link = await resolveLink(raw);
  if (!link || link.songId !== a.songId || isBot(ua)) return [];
  const original = await context(link.sessionId, link.songId);
  // Recipient association is retained, but forwarding the URL never grants the recipient's consent to the new browser.
  const linked = { ...original.acquisition, contactId: link.contactId };
  const e = await emit(
    {
      ...original.session,
      consent: session.consent,
      internal: session.internal,
    },
    linked,
    "SMSLinkVisited",
    {},
    `SMSLinkVisited:${link.id}:${session.id}:${dayjs().format("YYYY-MM-DD")}`,
    true,
  );
  return e ? [e] : [];
}
export async function streamingClick(
  session: Session,
  a: Acquisition,
  song: Song,
  platform: "spotify" | "apple",
  raw?: string,
) {
  let origin = a;
  let source = session;
  let linked = false;
  if (raw) {
    const link = await resolveLink(raw);
    if (!link || link.songId !== song.id)
      throw new Error("This listening link has expired.");
    const ctx = await context(link.sessionId, song.id);
    origin = { ...ctx.acquisition, contactId: link.contactId };
    source = {
      ...ctx.session,
      consent: session.consent,
      internal: session.internal,
    };
    linked = true;
  }
  // Required phone is a funnel choice, never ongoing marketing consent. Provider outages always offer a music fallback.
  const smsReady =
    mockMode() ||
    (process.env.SMS_SENDING_ENABLED === "true" &&
      Boolean(
        process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_MESSAGING_SERVICE_SID,
      ));
  const step = flow(a, song);
  if (!raw && step.question && !a.answer)
    throw new Error("Answer the listening question first.");
  if (
    !raw &&
    song.sms &&
    smsReady &&
    step.phoneStep === "required" &&
    !a.phone
  )
    throw new Error("Request the song text first.");
  const destination = song[platform];
  if (!destination)
    throw new Error("This streaming destination has not been configured.");
  const updated = await mutate("acquisitions", origin.id, (v) => ({
    ...v,
    clicked: true,
  }));
  const e = await emit(
    source,
    updated,
    "StreamingLinkClicked",
    { platform },
    `StreamingLinkClicked:${platform}:${raw ? hash(raw) : "web"}`,
    linked,
  );
  const events = [e, ...(await qualify(source, updated))].filter(Boolean);
  return { destination, events };
}
export async function deleteSession(sessionId: string) {
  const events = await list("events", { sessionId });
  for (const e of events) await remove("deliveries", e.id);
  for (const table of [
    "links",
    "sms",
    "events",
    "feedback",
    "consents",
    "acquisitions",
  ] as const) {
    for (const row of await list(table, { sessionId } as never)) {
      // A browser-history deletion must not erase proof of an ongoing contact subscription.
      if (table === "consents" && "contactId" in row && row.contactId) continue;
      await remove(table, row.id);
    }
  }
  await remove("sessions", sessionId);
}
