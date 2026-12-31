import "server-only";
import { hash, mockMode, now } from "./config";
import { read, write, list } from "./store";
import {
  defaultSettings,
  quality,
  type Acquisition,
  type Event,
  type Settings,
  type Session,
} from "./model";
export async function settings(): Promise<Settings> {
  const saved = (await read("settings", "main"))?.data;
  if (!saved) return defaultSettings;
  // Settings saved before ratings existed pick up the new defaults once.
  const forwardEvents =
    saved.highRating === undefined
      ? [...new Set([...saved.forwardEvents, "HighRating"])]
      : saved.forwardEvents;
  // Only upgrade the untouched starter allowlist. Preserve explicit owner selections.
  const starter = [
    "PageView",
    "PreviewEngaged",
    "StreamingLinkClicked",
    "HighRating",
    "QualifiedFan",
  ];
  const useDefaults =
    saved.version === 1 &&
    starter.length === forwardEvents.length &&
    starter.every((name) => forwardEvents.includes(name));
  return {
    ...defaultSettings,
    ...saved,
    // A threshold configured on the old ten-point scale has a different meaning.
    ratingMax: defaultSettings.ratingMax,
    highRating:
      saved.ratingMax === defaultSettings.ratingMax &&
      saved.highRating !== undefined
        ? saved.highRating
        : defaultSettings.highRating,
    forwardEvents: useDefaults ? defaultSettings.forwardEvents : forwardEvents,
  };
}
export const acquisitionId = (sessionId: string, songId: string) =>
  hash(`${sessionId}:${songId}`);
export async function emit(
  session: Session,
  a: Acquisition,
  name: string,
  data: Event["data"] = {},
  unique = name,
  linkAssociated = false,
): Promise<Event | null> {
  if (!session.consent.analytics) return null;
  const event: Event = {
    id: hash(`${a.id}:${unique}`),
    sessionId: session.id,
    songId: a.songId,
    contactId: a.contactId,
    name,
    at: now(),
    variant: a.variant,
    experimentVersion: a.experimentVersion,
    attribution: a.attribution,
    data: a.entryAsk ? { ask: a.entryAsk, ...data } : data,
    consent: { ...session.consent },
    internal: session.internal,
    linkAssociated,
  };
  const created = await write("events", event);
  // Return new events to the Pixel without queuing server delivery in browser-only mode.
  if (!mockMode() && process.env.META_FORWARDING_ENABLED !== "true")
    return created ? event : null;
  const stored = created ? event : (await read("events", event.id))?.data;
  if (!stored) return null;
  const config = await settings();
  if (
    stored.consent.meta &&
    session.consent.meta &&
    !session.internal &&
    config.forwardEvents.includes(name) &&
    !(name === "QualifiedFan" && config.qualification.mode === "off")
  )
    await write("deliveries", {
      id: event.id,
      eventId: event.id,
      status: "pending",
      attempts: 0,
      at: now(),
    });
  return created ? event : null;
}
export async function qualify(
  session: Session,
  a: Acquisition,
): Promise<Event[]> {
  const out: Event[] = [];
  const q = (await settings()).qualification;
  if (quality(a, q).qualified) {
    const e = await emit(session, a, "QualifiedFan", {
      score: quality(a, q).score,
      mode: q.mode,
      playback_seconds: a.seconds,
      streaming_click: a.clicked,
    });
    if (e) out.push(e);
  }
  if (a.seconds >= q.seconds) {
    const others = await list(
      "acquisitions",
      a.contactId ? { contactId: a.contactId } : { sessionId: session.id },
    );
    if (others.some((o) => o.songId !== a.songId && o.seconds >= q.seconds)) {
      const original = [...others].sort((x, y) =>
        x.assignedAt.localeCompare(y.assignedAt),
      )[0];
      const e = await emit(session, a, "ReturningFan", {
        cross_release: true,
        original_variant: original.variant,
        original_song_id: original.songId,
        original_acquisition_id: original.id,
      });
      if (e) out.push(e);
    }
  }
  return out;
}
export function safeMetaData(e: Event) {
  const allowed = [
    "platform",
    "ask",
    "playback_seconds",
    "score",
    "mode",
    "answer",
    "rating",
    "rating_threshold",
    "rating_max",
    "phone_submitted",
    "sms_subscribed",
    "cross_release",
    "streaming_click",
  ];
  return {
    // Match the exact Events Manager rule on both Pixel and Conversions API.
    // Only a server-qualified FanIntent can set this parameter.
    ...(e.name === "FanIntent" ? { fan_signal: "FanIntent" } : {}),
    song_id: e.songId,
    experiment_variant: e.variant,
    experiment_version: e.experimentVersion,
    ...Object.fromEntries(
      Object.entries(e.data).filter(([k]) => allowed.includes(k)),
    ),
    ...Object.fromEntries(
      Object.entries(e.attribution).filter(([k]) =>
        [
          "campaign_id",
          "adset_id",
          "ad_id",
          "utm_source",
          "utm_campaign",
          "utm_content",
        ].includes(k),
      ),
    ),
  };
}
