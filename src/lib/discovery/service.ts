import "server-only";
import { randomInt } from "node:crypto";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import dayjs from "dayjs";
import { z } from "zod";
import { read, write, mutate, list, rateLimit, remove } from "./store";
import { now, digest, encrypt, hash, token, mockMode } from "./config";
import {
  isRating,
  type Ask,
  updatesConsent,
  updatesVersion,
  fanIntentRating,
  ratingMax,
  updatesDisclosure,
} from "./public";
import { settings, emit, qualify, acquisitionId } from "./events";
import {
  assignVariant,
  currentSong,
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
  const song = (await list("songs", { slug, active: true }, 2)).find(
    (s) => s.status !== "draft",
  );
  return song ? currentSong(song) : null;
}
export async function getSong(id: string) {
  const song = (await read("songs", id))?.data;
  return song ? currentSong(song) : null;
}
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
  ask?: Ask,
  measurement?: {
    enabled: boolean;
    blocked: boolean;
    userAgent?: string;
    fbp?: string;
  },
) {
  const at = now();
  await write("sessions", {
    id,
    firstSeen: at,
    lastSeen: at,
    firstSong: song.id,
    firstTouch: {},
    lastTouch: {},
    consent: {
      analytics: false,
      meta: false,
      decided: false,
      version: "tracking-2",
      at,
    },
    internal,
  });
  const session = await mutate("sessions", id, (s) => {
    // An automatic default is not evidence of a visitor actively granting consent.
    // Older sessions predate the decided flag. A later preference timestamp means a saved choice.
    const saved =
      s.consent.decided ??
      (s.consent.analytics || s.consent.at !== s.firstSeen);
    const enabled = measurement?.enabled ?? false;
    const preferences = measurement?.blocked
      ? {
          analytics: false,
          meta: false,
          decided: true,
          version: "browser-opt-out",
          at,
        }
      : saved
        ? s.consent
        : {
            analytics: enabled,
            meta: enabled,
            decided: false,
            version: "tracking-2",
            at,
          };
    const attrs = preferences.analytics ? attribution(params) : {};
    const click =
      preferences.meta &&
      typeof params.fbclid === "string" &&
      /^[\w-]{1,370}$/.test(params.fbclid)
        ? params.fbclid
        : undefined;
    return {
      ...s,
      internal: s.internal || internal,
      lastSeen: at,
      consent: preferences,
      userAgent: preferences.meta
        ? (measurement?.userAgent?.slice(0, 500) ?? s.userAgent)
        : undefined,
      fbp: preferences.meta
        ? (measurement?.fbp?.slice(0, 200) ?? s.fbp)
        : undefined,
      fbc: !preferences.meta
        ? undefined
        : click && !s.fbc?.endsWith(`.${click}`)
          ? `fb.1.${Date.now()}.${click}`
          : s.fbc,
      firstTouch:
        preferences.analytics && Object.keys(s.firstTouch).length
          ? s.firstTouch
          : attrs,
      lastTouch:
        preferences.analytics && !Object.keys(attrs).length
          ? s.lastTouch
          : attrs,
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
    entryAsk: ask,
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
      decided: true,
      analytics: input.analytics,
      meta: input.analytics && input.meta,
      version: "tracking-2",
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
    version: "tracking-2",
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
  ask?: Ask,
) {
  const { question } = flow(a, song, ask);
  if (!question) throw new Error("This variant does not collect an answer.");
  if (!question.options.includes(answer))
    throw new Error("Choose one of the available answers.");
  if (text.length > 2000)
    throw new Error("Feedback must be under 2,000 characters.");
  if (song.feedback === "required" && !text.trim())
    throw new Error("Add a word or two about the song.");
  const threshold = (await settings()).highRating;
  const rating = isRating(question.type) ? Number(answer) : undefined;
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
    answers: { ...v.answers, [question.type]: answer },
    rating,
    ratingMax: rating ? ratingMax : undefined,
    highRating: v.highRating || high,
    more: question.type === "yesno" && /^yes$/i.test(answer),
  }));
  const signal = { ask: ask ?? "default" };
  const positiveFan =
    question.type === "fan" &&
    ["Already am", "I'm open to it"].includes(answer);
  const events = await Promise.all([
    emit(session, updated, "ListeningIntentSubmitted", { ...signal, answer }),
    updated.more ? emit(session, updated, "WantsMoreMusic", signal) : null,
    (rating !== undefined && rating >= fanIntentRating) ||
    updated.more ||
    positiveFan
      ? emit(session, updated, "FanIntent", signal)
      : null,
    high
      ? emit(session, updated, "HighRating", {
          ...signal,
          rating,
          rating_max: ratingMax,
          rating_threshold: threshold,
        })
      : null,
  ]);
  return { events: events.filter(Boolean) };
}
export async function submitEmail(
  session: Session,
  a: Acquisition,
  song: Song,
  email: string,
  ask?: Ask,
) {
  const step = flow(a, song, ask);
  if (!step.emailRequired) throw new Error("This page does not collect email.");
  if (step.question && !step.answer)
    throw new Error("Please answer the listening question first.");
  const address = z.email().max(254).safeParse(email.trim());
  if (!address.success) throw new Error("Enter a valid email address.");
  // This unlocks a link for this browser only. It grants no marketing permission.
  const updated = await mutate("acquisitions", a.id, (v) => ({
    ...v,
    encryptedEmail: v.encryptedEmail ?? encrypt(address.data),
  }));
  return {
    events: [
      await emit(session, updated, "EmailSubmitted", { ask: ask ?? "default" }),
    ].filter(Boolean),
  };
}

export function smsAvailable(song: Song) {
  return (
    song.sms &&
    (mockMode() ||
      Boolean(
        (song.spotify || song.apple) &&
          process.env.SMS_SENDING_ENABLED === "true" &&
          process.env.TWILIO_ACCOUNT_SID &&
          process.env.TWILIO_AUTH_TOKEN &&
          process.env.TWILIO_MESSAGING_SERVICE_SID,
      ))
  );
}

async function recordPhone(
  session: Session,
  a: Acquisition,
  cid: string,
  {
    subscriber,
    marketing,
    requestedText,
    ask,
  }: {
    subscriber: boolean;
    marketing: boolean;
    requestedText: boolean;
    ask?: Ask;
  },
) {
  await mutate("sessions", session.id, (s) => ({ ...s, contactId: cid }));
  const updated = await mutate("acquisitions", a.id, (v) => ({
    ...v,
    phone: true,
    requestedText: requestedText || (v.requestedText ?? v.phone),
    subscriber,
    contactId: cid,
  }));
  return (
    await Promise.all([
      emit(session, updated, "PhoneSubmitted", {
        ask: ask ?? "default",
        phone_submitted: true,
        sms_subscribed: marketing,
      }),
      marketing
        ? emit(session, updated, "SMSMarketingSubscribed", {
            ask: ask ?? "default",
            sms_subscribed: true,
          })
        : null,
      marketing
        ? emit(session, updated, "FanIntent", { ask: ask ?? "default" })
        : null,
      ...(await qualify(session, updated)),
    ])
  ).filter(Boolean);
}

export async function requestSMS(
  session: Session,
  a: Acquisition,
  song: Song,
  phone: string,
  marketing: boolean,
  honeypot: string,
  ask?: Ask,
) {
  if (honeypot) throw new Error("Unable to send this request.");
  const step = flow(a, song, ask);
  const captureOnly = step.phoneStep === "capture";
  const updatesOnly = step.phoneStep === "updates";
  const sendSong =
    step.phoneStep === "required" || step.phoneStep === "optional";
  if (step.phoneStep === "off" || (sendSong && !smsAvailable(song)))
    throw new Error(
      "Text delivery is unavailable. Reload the page to continue.",
    );
  if (captureOnly && marketing)
    throw new Error("Release signup is unavailable here.");
  if (updatesOnly && !marketing)
    throw new Error("Choose release texts or skip this step.");
  if (step.question && !step.answer)
    throw new Error("Please answer the listening question first.");
  const parsed = parsePhoneNumberFromString(phone);
  if (!parsed?.isValid())
    throw new Error("Enter a valid international phone number.");
  const cid = digest(`phone:${parsed.number}`);
  const mid = hash(
    `song-sms:${cid}:${song.id}:${dayjs().format("YYYY-MM-DD")}`,
  );
  const previous = sendSong ? await read("sms", mid) : null;
  if (previous) {
    const contact = await read("contacts", cid);
    const events = await recordPhone(session, a, cid, {
      subscriber: contact?.data.marketing === true,
      marketing: false,
      requestedText: true,
      ask,
    });
    return { status: previous.data.status, events, duplicate: true };
  }
  await rateLimit(`phone:${cid}`, 3, 86400);
  await rateLimit(`sms-session:${session.id}`, 3, 86400);
  const existing = await read("contacts", cid);
  if (!captureOnly && existing?.data.stopped)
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
  const contact = await mutate("contacts", cid, (c) => ({
    ...c,
    marketing: c.stopped ? false : c.marketing || marketing,
    lastEngagement: now(),
  }));
  if (!captureOnly && contact.stopped)
    throw new Error("This number has opted out.");
  if (sendSong)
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
      language: updatesOnly
        ? `${updatesConsent} ${updatesDisclosure}`
        : `${consentText} ${disclosure}`,
      version: updatesOnly ? updatesVersion : consentVersion,
      at: now(),
      granted: true,
    });
  const record = () =>
    recordPhone(session, a, cid, {
      subscriber: contact.marketing,
      marketing,
      requestedText: sendSong,
      ask,
    });
  if (!sendSong) {
    return {
      status: updatesOnly ? "subscribed" : "saved",
      events: await record(),
      duplicate: false,
    };
  }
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
  if (!claimed)
    return { status: "queued", events: await record(), duplicate: true };
  await write("links", {
    id: lid,
    sessionId: session.id,
    songId: song.id,
    contactId: cid,
    smsId: mid,
    createdAt: now(),
  });
  return { status: "queued", events: await record(), duplicate: false };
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
  ask?: Ask,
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
  const step = flow(a, song, ask);
  if (!raw && step.question && !step.answer)
    throw new Error("Answer the listening question first.");
  if (
    !raw &&
    smsAvailable(song) &&
    step.phoneStep === "required" &&
    !step.phone
  )
    throw new Error("Request the song text first.");
  if (!raw && step.phoneStep === "capture" && !step.phone)
    throw new Error("Enter your number first.");
  if (!raw && step.emailRequired && !a.encryptedEmail)
    throw new Error("Enter your email first.");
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
    { platform, ask: raw ? "text-link" : (ask ?? "default") },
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
