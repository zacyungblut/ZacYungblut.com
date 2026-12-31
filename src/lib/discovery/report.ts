import "server-only";
import dayjs from "dayjs";
import { list } from "./store";
import { acquisitionId } from "./events";
export type Filters = Record<string, string | undefined>;
export async function report(filters: Filters) {
  const [all, events, sms, spend, sessions] = await Promise.all([
    list("acquisitions"),
    list("events"),
    list("sms"),
    list("spend"),
    list("sessions"),
  ]);
  const allowed = new Set(
    sessions
      .filter(
        (s) => s.consent.analytics && (!s.internal || filters.internal === "1"),
      )
      .map((s) => s.id),
  );
  const platformKeys = new Set(
    events
      .filter(
        (e) =>
          e.name === "StreamingLinkClicked" &&
          e.data.platform === filters.platform,
      )
      .map((e) => acquisitionId(e.sessionId, e.songId)),
  );
  const rows = all.filter(
    (a) =>
      allowed.has(a.sessionId) &&
      (!filters.song || a.songId === filters.song) &&
      (!filters.ask || (a.entryAsk ?? "default") === filters.ask) &&
      (!filters.variant || a.variant === filters.variant) &&
      (!filters.version || String(a.experimentVersion) === filters.version) &&
      (!filters.from || a.assignedAt >= filters.from) &&
      (!filters.to ||
        a.assignedAt < dayjs(filters.to).add(1, "day").format("YYYY-MM-DD")) &&
      (!filters.campaign ||
        (a.attribution.campaign_id || a.attribution.utm_campaign) ===
          filters.campaign) &&
      (!filters.adset || a.attribution.adset_id === filters.adset) &&
      (!filters.ad || a.attribution.ad_id === filters.ad) &&
      (!filters.creative || a.attribution.utm_content === filters.creative) &&
      (!filters.source || a.attribution.utm_source === filters.source) &&
      (!filters.platform || platformKeys.has(a.id)),
  );
  const keys = new Set(rows.map((a) => a.id));
  const selectedEvents = events.filter((e) =>
    keys.has(acquisitionId(e.sessionId, e.songId)),
  );
  return {
    acquisitions: rows,
    events: selectedEvents,
    sms: sms.filter((s) => keys.has(acquisitionId(s.sessionId, s.songId))),
    spend: spend.filter(
      (s) =>
        (!filters.campaign || s.campaign === filters.campaign) &&
        (!filters.from || s.date >= filters.from) &&
        (!filters.to || s.date <= filters.to),
    ),
    bounded:
      all.length >= 10000 ||
      events.length >= 10000 ||
      sms.length >= 10000 ||
      sessions.length >= 10000,
  };
}
