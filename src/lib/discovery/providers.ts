import "server-only";
import twilio from "twilio";
import dayjs from "dayjs";
import { read, write, mutate, list } from "./store";
import { decrypt, digest, hash, mockMode, now, later, siteUrl } from "./config";
import { parseAsk } from "./public";
import { context, getSong } from "./service";
import { emit, safeMetaData, settings } from "./events";
import type { SMS } from "./model";

export async function sendSMS(id: string) {
  const row = await read("sms", id);
  if (
    !row ||
    row.data.status !== "queued" ||
    (row.data.retryAt && row.data.retryAt > now())
  )
    return;
  const sms = row.data;
  if (
    !(await write(
      "sms",
      { ...sms, status: "sending", attempts: sms.attempts + 1 },
      row.revision,
    ))
  )
    return;
  const [contact, song, config] = await Promise.all([
    read("contacts", sms.contactId),
    getSong(sms.songId),
    settings(),
  ]);
  if (
    !contact ||
    !song ||
    contact.data.stopped ||
    (!mockMode() && process.env.SMS_SENDING_ENABLED !== "true")
  ) {
    await mutate("sms", id, (s) => ({
      ...s,
      status: "blocked",
      error: "Sending is disabled or recipient has opted out.",
    }));
    return;
  }
  await write("links", {
    id: sms.linkId,
    sessionId: sms.sessionId,
    songId: sms.songId,
    contactId: sms.contactId,
    smsId: sms.id,
    createdAt: sms.createdAt,
  });
  const body = config.smsTemplate
    .replaceAll("{artist}", song.artist)
    .replaceAll("{title}", song.title)
    .replaceAll("{link}", `${siteUrl()}/t/${decrypt(sms.encryptedToken)}`);
  try {
    let providerId: string;
    if (mockMode()) {
      if (process.env.MOCK_SMS_RESULT === "fail")
        throw Object.assign(new Error("Simulated provider rejection"), {
          status: 400,
          code: 21610,
        });
      providerId = `MOCK${hash(id).slice(0, 30)}`;
    } else {
      if (
        !process.env.TWILIO_ACCOUNT_SID ||
        !process.env.TWILIO_AUTH_TOKEN ||
        !process.env.TWILIO_MESSAGING_SERVICE_SID
      )
        throw Object.assign(new Error("Missing Twilio credentials"), {
          status: 400,
        });
      const client = twilio(
        process.env.TWILIO_ACCOUNT_SID,
        process.env.TWILIO_AUTH_TOKEN,
        { autoRetry: false, timeout: 10000 },
      );
      const result = await client.messages.create({
        to: decrypt(contact.data.encryptedPhone),
        messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID,
        body,
        statusCallback: `${siteUrl()}/api/discovery/webhooks/twilio?message=${id}`,
      });
      providerId = result.sid;
    }
    await mutate("sms", id, (s) => ({
      ...s,
      providerId,
      status:
        s.status === "sending"
          ? mockMode()
            ? "delivered"
            : "accepted"
          : s.status,
      error: undefined,
    }));
    const ctx = await context(sms.sessionId, sms.songId);
    await emit(
      ctx.session,
      { ...ctx.acquisition, contactId: sms.contactId },
      "SMSSent",
      { mock: mockMode() },
      `SMSSent:${id}`,
    );
  } catch (error) {
    // A timeout/5xx may have sent the text. Never retry an unknown send outcome.
    const status = Number((error as { status?: number }).status);
    const code = String(
      (error as { code?: number }).code ?? "provider-unavailable",
    );
    const retryable = status === 429 && sms.attempts < 2;
    await mutate("sms", id, (s) => ({
      ...s,
      status:
        s.status !== "sending"
          ? s.status
          : retryable
            ? "queued"
            : status >= 400 && status < 500
              ? "failed"
              : "unknown",
      error: code,
      retryAt: retryable ? later(60 * 2 ** sms.attempts) : undefined,
    }));
  }
}
export async function forwardMeta(id: string) {
  const row = await read("deliveries", id);
  if (
    !row ||
    !["pending", "failed"].includes(row.data.status) ||
    row.data.attempts >= 4 ||
    (row.data.retryAt && row.data.retryAt > now())
  )
    return;
  const event = (await read("events", row.data.eventId))?.data;
  const session = event
    ? (await read("sessions", event.sessionId))?.data
    : null;
  const config = await settings();
  if (
    !event ||
    !session?.consent.meta ||
    !session.consent.analytics ||
    !event.consent.meta ||
    event.internal ||
    !config.forwardEvents.includes(event.name) ||
    (event.name === "QualifiedFan" && config.qualification.mode === "off") ||
    (!mockMode() && process.env.META_FORWARDING_ENABLED !== "true")
  ) {
    await mutate("deliveries", id, (d) => ({ ...d, status: "suppressed" }));
    return;
  }
  if (dayjs().diff(event.at, "day") > 6) {
    await mutate("deliveries", id, (d) => ({
      ...d,
      status: "suppressed",
      error: "Event outside retry window",
    }));
    return;
  }
  if (
    !(await write(
      "deliveries",
      { ...row.data, status: "sending", attempts: row.data.attempts + 1 },
      row.revision,
    ))
  )
    return;
  const song = await getSong(event.songId);
  const ask = parseAsk(event.data.ask);
  const payload = {
    data: [
      {
        event_name: event.name,
        event_id: event.id,
        event_time: dayjs(event.at).unix(),
        action_source: "website",
        event_source_url: `${siteUrl()}/${song?.slug ?? ""}${ask ? `?ask=${ask}` : ""}`,
        user_data: {
          external_id: [hash(event.sessionId)],
          ...(session.userAgent
            ? { client_user_agent: session.userAgent }
            : {}),
          ...(session.fbp ? { fbp: session.fbp } : {}),
          ...(session.fbc ? { fbc: session.fbc } : {}),
        },
        custom_data: safeMetaData(event),
      },
    ],
    ...(process.env.META_TEST_EVENT_CODE
      ? { test_event_code: process.env.META_TEST_EVENT_CODE }
      : {}),
  };
  try {
    if (!mockMode()) {
      const {
        META_PIXEL_ID: pixel,
        META_CAPI_ACCESS_TOKEN: access,
        META_GRAPH_VERSION: version,
      } = process.env;
      if (!pixel || !access || !version || !/^v\d+\.\d+$/.test(version))
        throw new Error("Meta configuration missing");
      const response = await fetch(
        `https://graph.facebook.com/${version}/${pixel}/events`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${access}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10000),
        },
      );
      const result = await response.json();
      if (!response.ok || result.events_received !== 1)
        throw new Error(`Meta response ${response.status}`);
    }
    await mutate("deliveries", id, (d) => ({
      ...d,
      status: mockMode() ? "mock" : "sent",
      at: now(),
      error: undefined,
      payload: mockMode() ? payload : undefined,
    }));
  } catch {
    await mutate("deliveries", id, (d) => ({
      ...d,
      status: "failed",
      error: "Meta request failed; inspect configuration and Events Manager.",
      retryAt: later(60 * 2 ** d.attempts),
    }));
  }
}
export async function flushProviders() {
  const sms = (await list("sms", { status: "queued" }, 100))
    .filter((s) => s.status === "queued" && (!s.retryAt || s.retryAt <= now()))
    .slice(0, 3);
  for (const s of sms) await sendSMS(s.id);
  const deliveries = [
    ...(await list("deliveries", { status: "pending" }, 100)),
    ...(await list("deliveries", { status: "failed" }, 100)),
  ]
    .filter(
      (d) =>
        ["pending", "failed"].includes(d.status) &&
        d.attempts < 4 &&
        (!d.retryAt || d.retryAt <= now()),
    )
    .slice(0, 20);
  await Promise.all(deliveries.map((d) => forwardMeta(d.id)));
  // Recover abandoned claims after process failure. Meta can safely retry the same ID; SMS must be reconciled.
  for (const s of (await list("sms")).filter(
    (s) => s.status === "sending" && dayjs().diff(s.createdAt, "minute") > 15,
  ))
    await mutate("sms", s.id, (v) => ({
      ...v,
      status: "unknown",
      error:
        "Interrupted provider attempt; reconcile in Twilio before any resend.",
    }));
  for (const d of (await list("deliveries")).filter(
    (d) => d.status === "sending" && dayjs().diff(d.at, "minute") > 15,
  ))
    await mutate("deliveries", d.id, (v) => ({
      ...v,
      status: "failed",
      retryAt: now(),
    }));
}
export async function handleTwilio(
  params: Record<string, string>,
  messageId?: string,
) {
  const stop =
    params.OptOutType === "STOP" ||
    /^(stop|stopall|unsubscribe|cancel|end|quit|revoke|optout)$/i.test(
      (params.Body ?? "").trim(),
    );
  if (stop && params.From) {
    const id = digest(`phone:${params.From}`);
    const c = await read("contacts", id);
    if (c) {
      await mutate("contacts", id, (v) => ({
        ...v,
        marketing: false,
        stopped: true,
        unsubscribeAt: now(),
      }));
      await write("consents", {
        id: hash(`stop:${params.MessageSid}`),
        contactId: id,
        kind: "unsubscribe",
        language: params.Body || "STOP",
        version: "twilio-stop-1",
        at: now(),
        granted: false,
      });
    }
  }
  if (!messageId) return;
  const row = await read("sms", messageId);
  if (!row) return;
  if (row.data.providerId && row.data.providerId !== params.MessageSid) return;
  const statuses: Record<string, SMS["status"]> = {
    accepted: "accepted",
    queued: "accepted",
    sending: "accepted",
    sent: "accepted",
    delivered: "delivered",
    undelivered: "failed",
    failed: "failed",
  };
  const status = statuses[params.MessageStatus];
  if (!status) return;
  await mutate("sms", messageId, (s) => ({
    ...s,
    providerId: params.MessageSid,
    status: ["delivered", "failed", "blocked"].includes(s.status)
      ? s.status
      : status,
    error: params.ErrorCode || s.error,
  }));
}
