import { ratingMax } from "./public";
import { acquisitionId } from "./events";
import { variants, type Acquisition, type Event, type SMS } from "./model";
export const percent = (n: number, d: number) =>
  d ? `${((100 * n) / d).toFixed(1)}%` : "—";
export const unique = <T>(items: T[], key: (t: T) => string) =>
  new Set(items.map(key)).size;
export function summarize(
  acquisitions: Acquisition[],
  events: Event[],
  sms: SMS[],
) {
  const n = acquisitions.length;
  const named = (name: string) => events.filter((e) => e.name === name);
  const starts = acquisitions.filter((a) => a.started).length;
  const engaged = acquisitions.filter((a) => a.seconds >= 20).length;
  const forms = unique(
    named("PhoneFormShown"),
    (e) => `${e.sessionId}:${e.songId}`,
  );
  const clicks = named("StreamingLinkClicked");
  const qualified = named("QualifiedFan");
  const subscribers = acquisitions.filter((a) => a.subscriber).length;
  const phones = acquisitions.filter((a) => a.phone).length;
  const sent = sms.filter((s) =>
    ["accepted", "delivered"].includes(s.status),
  ).length;
  // Preserve historical values in storage and display the average out of five.
  const ratings = acquisitions.flatMap((a) =>
    a.rating ? [(a.rating * ratingMax) / (a.ratingMax ?? 10)] : [],
  );
  const highRatings = acquisitions.filter((a) => a.highRating).length;
  const smsVisits = unique(
    named("SMSLinkVisited"),
    (e) => e.contactId ?? e.sessionId,
  );
  return {
    n,
    visitors: unique(acquisitions, (a) => a.sessionId),
    pageViews: named("PageView").length,
    starts,
    engaged,
    average: starts
      ? acquisitions.reduce((s, a) => s + a.seconds, 0) / starts
      : 0,
    completion: percent(acquisitions.filter((a) => a.completed).length, starts),
    rated: ratings.length,
    highRatings,
    highRatingRate: percent(highRatings, ratings.length),
    averageRating: ratings.length
      ? (ratings.reduce((s, r) => s + r, 0) / ratings.length).toFixed(1)
      : "—",
    fanIntent: named("FanIntent").length,
    emails: acquisitions.filter((a) => a.encryptedEmail).length,
    phones,
    phoneRate: percent(phones, n),
    formRate: percent(phones, forms),
    forms,
    subscribers,
    subscriberRate: percent(subscribers, n),
    spotify: clicks.filter((e) => e.data.platform === "spotify").length,
    apple: clicks.filter((e) => e.data.platform === "apple").length,
    clickPeople: unique(clicks, (e) => `${e.sessionId}:${e.songId}`),
    clickRate: percent(
      unique(clicks, (e) => `${e.sessionId}:${e.songId}`),
      n,
    ),
    qualified: qualified.length,
    qualifiedRate: percent(qualified.length, n),
    delivery: percent(sms.filter((s) => s.status === "delivered").length, sent),
    smsCTR: percent(smsVisits, sent),
    returning: named("ReturningFan").length,
    returnRate: percent(named("ReturningFan").length, n),
    repeat: unique(named("ReturningFan"), (e) => e.contactId ?? e.sessionId),
  };
}
export function variantReport(
  acquisitions: Acquisition[],
  events: Event[],
  sms: SMS[],
) {
  return variants.map((variant) => {
    const a = acquisitions.filter((a) => a.variant === variant);
    const keys = new Set(a.map((a) => a.id));
    const e = events.filter(
      (e) =>
        e.variant === variant && keys.has(acquisitionId(e.sessionId, e.songId)),
    );
    const s = sms.filter((s) => keys.has(acquisitionId(s.sessionId, s.songId)));
    return { variant, ...summarize(a, e, s), keys };
  });
}
export function csv(rows: Record<string, unknown>[]) {
  if (!rows.length) return "No matching analytics\r\n";
  const keys = Object.keys(rows[0]);
  const cell = (value: unknown) => {
    let s = String(value ?? "");
    if (/^[=+@\-\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replaceAll('"', '""')}"`;
  };
  return [keys, ...rows.map((row) => keys.map((k) => row[k]))]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}
