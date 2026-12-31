import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  demoSong,
  defaultSettings,
  questionPresets,
  songSchema,
  settingsSchema,
  flow,
  assignVariant,
  quality,
  type Song,
  type Acquisition,
} from "../src/lib/discovery/model";
import { read, list, write, mutate } from "../src/lib/discovery/store";
import {
  openSession,
  context,
  consent,
  playback,
  feedback,
  requestSMS,
  findSong,
  resolveLink,
  visitLink,
  streamingClick,
  isBot,
  deleteSession,
} from "../src/lib/discovery/service";
import { emit, qualify, safeMetaData, settings } from "../src/lib/discovery/events";
import { flushProviders, handleTwilio } from "../src/lib/discovery/providers";
import {
  now,
  token,
  decrypt,
  digest,
  encrypt,
  signed,
  unsigned,
  mockMode,
} from "../src/lib/discovery/config";
import { adminSession, checkAdminSession } from "../src/lib/admin-auth";
import { csv } from "../src/lib/discovery/analytics";
let directory: string;
Object.assign(process.env, {
  NODE_ENV: "test",
  DISCOVERY_MODE: "mock",
  DISCOVERY_SECRET: "test-only-discovery-secret-32-characters-long",
  PUBLIC_SITE_URL: "http://localhost:3018",
  SMS_SENDING_ENABLED: "false",
  META_FORWARDING_ENABLED: "false",
});
before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), "music-discovery-test-"));
  process.env.DISCOVERY_MOCK_FILE = path.join(directory, "state.json");
});
after(async () => {
  await rm(directory, { recursive: true, force: true });
});
async function fixture(
  variant: "A" | "B" | "C" | "D" = "B",
  analytics = true,
  meta = false,
) {
  const id = token();
  const song: Song = {
    ...demoSong,
    id: `song-${token()}`,
    slug: `song-${token().toLowerCase().replaceAll("_", "-")}`,
    spotify: "https://open.spotify.com/artist/5VztCvsaEMMESCdZeG9qSk",
    apple: "https://music.apple.com/",
    question: questionPresets.predicted,
    demo: true,
  };
  await write("songs", song);
  const opened = await openSession(id, song, true, {}, variant);
  if (analytics)
    await consent(opened.session, song, {
      analytics,
      meta,
      params: { utm_campaign: "test-campaign", utm_content: "creative-a" },
    });
  return context(id, song.id);
}
test("four variants and weighted assignment match the product definition", () => {
  const steps = (variant: "A" | "B" | "C" | "D") => {
    const { question, phoneStep } = flow({ variant }, demoSong);
    return [question?.type ?? null, phoneStep];
  };
  assert.deepEqual(steps("A"), ["rating", "required"]);
  assert.deepEqual(steps("B"), ["rating", "optional"]);
  assert.deepEqual(steps("C"), [null, "required"]);
  assert.deepEqual(steps("D"), [null, "optional"]);
  assert.deepEqual(
    [0.01, 0.26, 0.51, 0.99].map((n) =>
      assignVariant(defaultSettings.allocation, n),
    ),
    ["A", "B", "C", "D"],
  );
});
test("unknown slug, single-platform configuration, persistent assignment and public force rejection", async () => {
  assert.equal(await findSong("unknown-song"), null);
  const c = await fixture("D");
  const again = await openSession(c.session.id, c.song, true, {}, "A");
  assert.equal(again.acquisition.variant, "D");
  const publicOpen = await openSession(token(), c.song, false, {}, "A");
  assert.equal(publicOpen.acquisition.variant, "B");
  await mutate("songs", c.song.id, (s) => ({ ...s, apple: "" }));
  assert.equal((await findSong(c.song.slug))?.apple, "");
});
test("playback thresholds use audible wall-clock progress and reject seeking and duplicate sequence", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const c = await fixture("D");
  const epoch = token();
  let seq = 0;
  const beat = async (position: number, audible = true) => {
    const result = await playback(c.session, c.acquisition, {
      epoch,
      seq: seq++,
      position,
      duration: 30,
      audible,
      playing: true,
    });
    return result;
  };
  await beat(0);
  t.mock.timers.tick(1000);
  await beat(20);
  assert.equal((await context(c.session.id, c.song.id)).acquisition.seconds, 0);
  t.mock.timers.tick(1000);
  await beat(21, false);
  assert.equal((await context(c.session.id, c.song.id)).acquisition.seconds, 0);
  for (let i = 0; i < 21; i++) {
    t.mock.timers.tick(1000);
    await beat(i);
  }
  const a = (await context(c.session.id, c.song.id)).acquisition;
  assert.equal(a.seconds, 20);
  await playback(c.session, a, {
    epoch,
    seq: 0,
    position: 29,
    duration: 30,
    audible: true,
    playing: true,
  });
  assert.equal(
    (await context(c.session.id, c.song.id)).acquisition.seconds,
    20,
  );
  const events = await list("events", { sessionId: c.session.id });
  assert.equal(events.filter((e) => e.name === "Preview20Seconds").length, 1);
  assert.equal(events.filter((e) => e.name === "PreviewCompleted").length, 0);
  t.mock.timers.reset();
});
test("completion, pause and replay retain honest progress", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const c = await fixture("D");
  let seq = 0;
  const epoch = token();
  await playback(c.session, c.acquisition, {
    epoch,
    seq: seq++,
    position: 0,
    duration: 30,
    audible: true,
    playing: true,
  });
  for (let position = 1; position <= 30; position++) {
    t.mock.timers.tick(1000);
    await playback(c.session, c.acquisition, {
      epoch,
      seq: seq++,
      position,
      duration: 30,
      audible: true,
      playing: true,
    });
  }
  let ctx = await context(c.session.id, c.song.id);
  assert.equal(ctx.acquisition.completed, true);
  t.mock.timers.tick(60000);
  await playback(ctx.session, ctx.acquisition, {
    epoch,
    seq: seq++,
    position: 30,
    duration: 30,
    audible: true,
    playing: false,
  });
  await playback(ctx.session, ctx.acquisition, {
    epoch: token(),
    seq: 0,
    position: 0,
    duration: 30,
    audible: true,
    playing: true,
  });
  ctx = await context(c.session.id, c.song.id);
  assert.equal(ctx.acquisition.seconds, 30);
  assert.equal(
    (await list("events", { sessionId: c.session.id })).filter(
      (e) => e.name === "PreviewReplayed",
    ).length,
    1,
  );
  t.mock.timers.reset();
});
test("answers and optional feedback persist privately; no answer accepted in C/D", async () => {
  const c = await fixture("B");
  await feedback(
    c.session,
    c.acquisition,
    c.song,
    "0 times",
    "Private words +14165550111",
  );
  assert.equal(
    (await context(c.session.id, c.song.id)).acquisition.answer,
    "0 times",
  );
  assert.equal(
    (await read("feedback", c.acquisition.id))?.data.text,
    "Private words +14165550111",
  );
  const e = (await list("events", { sessionId: c.session.id })).find(
    (e) => e.name === "ListeningIntentSubmitted",
  )!;
  assert(!JSON.stringify(safeMetaData(e)).includes("Private words"));
  const d = await fixture("D");
  await assert.rejects(
    feedback(d.session, d.acquisition, d.song, "11+ times", ""),
  );
});
test("phone validation, no implicit marketing, SMS deduplication and opaque links", async () => {
  const c = await fixture("D");
  await assert.rejects(
    requestSMS(c.session, c.acquisition, c.song, "123", false, ""),
  );
  const result = await requestSMS(
    c.session,
    c.acquisition,
    c.song,
    "+14165550111",
    false,
    "",
  );
  assert.equal(result.status, "queued");
  const a = (await context(c.session.id, c.song.id)).acquisition;
  assert(a.contactId);
  const contact = (await read("contacts", a.contactId))!.data;
  assert.equal(contact.marketing, false);
  assert(!contact.encryptedPhone.includes("4165550111"));
  assert.equal(decrypt(contact.encryptedPhone), "+14165550111");
  await Promise.all(
    Array.from({ length: 5 }, () =>
      requestSMS(c.session, a, c.song, "+14165550111", false, ""),
    ),
  );
  const messages = await list("sms", { songId: c.song.id });
  assert.equal(messages.length, 1);
  await flushProviders();
  assert.equal((await read("sms", messages[0].id))?.data.status, "delivered");
  const raw = decrypt(messages[0].encryptedToken);
  assert.equal(raw.length, 43);
  assert.equal((await resolveLink(raw))?.sessionId, c.session.id);
  assert.equal(await resolveLink("invalid"), null);
});
test("explicit opt-in stores language, STOP suppresses future song texts", async () => {
  const c = await fixture("D");
  await requestSMS(c.session, c.acquisition, c.song, "+14165550112", true, "");
  const cid = digest("phone:+14165550112");
  assert.equal((await read("contacts", cid))?.data.marketing, true);
  assert(
    (await list("consents", { contactId: cid })).some(
      (c) => c.kind === "release-marketing" && c.granted,
    ),
  );
  await handleTwilio({
    From: "+14165550112",
    Body: "STOP",
    MessageSid: token(),
  });
  assert.equal((await read("contacts", cid))?.data.stopped, true);
  const other = await fixture("D");
  await assert.rejects(
    requestSMS(
      other.session,
      other.acquisition,
      other.song,
      "+14165550112",
      true,
      "",
    ),
    /opted out/,
  );
});
test("SMS failure and delivery callbacks never regress delivered state", async () => {
  const c = await fixture("D");
  process.env.MOCK_SMS_RESULT = "fail";
  await requestSMS(c.session, c.acquisition, c.song, "+14165550113", false, "");
  await flushProviders();
  delete process.env.MOCK_SMS_RESULT;
  const sms = (await list("sms", { songId: c.song.id }))[0];
  assert.equal(sms.status, "failed");
  const good = await fixture("D");
  await requestSMS(
    good.session,
    good.acquisition,
    good.song,
    "+14165550114",
    false,
    "",
  );
  await flushProviders();
  const message = (await list("sms", { songId: good.song.id }))[0];
  await handleTwilio(
    { MessageSid: message.providerId!, MessageStatus: "sent" },
    message.id,
  );
  assert.equal((await read("sms", message.id))?.data.status, "delivered");
});
test("tracking scanners don't register human visits, genuine clicks preserve original attribution", async () => {
  const c = await fixture("D");
  await requestSMS(c.session, c.acquisition, c.song, "+14165550115", false, "");
  await flushProviders();
  const message = (await list("sms", { songId: c.song.id }))[0];
  const raw = decrypt(message.encryptedToken);
  assert(isBot("facebookexternalhit/1.1"));
  assert.equal(
    (await visitLink(c.session, c.acquisition, raw, "WhatsApp preview")).length,
    0,
  );
  const a = await visitLink(c.session, c.acquisition, raw, "Mozilla/5.0");
  assert.equal(a.length, 1);
  assert(a[0].linkAssociated);
  const clicked = await streamingClick(
    c.session,
    c.acquisition,
    c.song,
    "spotify",
    raw,
  );
  assert.equal(clicked.destination, c.song.spotify);
  assert.equal(clicked.events[0]?.attribution.utm_campaign, "test-campaign");
  assert.equal(clicked.events[0]?.data.platform, "spotify");
});
test("QualifiedFan requires actual listening and configured streaming click; deduplicates concurrent claims", async () => {
  const c = await fixture("D");
  assert.equal(
    quality(c.acquisition, defaultSettings.qualification).qualified,
    false,
  );
  await streamingClick(c.session, c.acquisition, c.song, "apple");
  let a = (await context(c.session.id, c.song.id)).acquisition;
  assert.equal((await qualify(c.session, a)).length, 0);
  a = await mutate("acquisitions", a.id, (v) => ({ ...v, seconds: 20 }));
  await Promise.all(Array.from({ length: 8 }, () => qualify(c.session, a)));
  assert.equal(
    (await list("events", { sessionId: c.session.id })).filter(
      (e) => e.name === "QualifiedFan",
    ).length,
    1,
  );
  assert.equal(
    quality(
      { ...a, phone: true, subscriber: true, clicked: false },
      defaultSettings.qualification,
    ).qualified,
    false,
  );
  assert.equal(
    quality(a, { ...defaultSettings.qualification, mode: "off" }).qualified,
    false,
  );
});
test("returning fan is cross-release engagement, not a mere return page view", async () => {
  const c = await fixture("D");
  await mutate("acquisitions", c.acquisition.id, (a) => ({
    ...a,
    seconds: 20,
  }));
  const second = {
    ...c.song,
    id: token(),
    slug: `return-${token().toLowerCase()}`,
  };
  await write("songs", second);
  const opened = await openSession(c.session.id, second, true, {}, "D");
  await qualify(opened.session, opened.acquisition);
  assert.equal(
    (await list("events", { songId: second.id })).filter(
      (e) => e.name === "ReturningFan",
    ).length,
    0,
  );
  const a = await mutate("acquisitions", opened.acquisition.id, (v) => ({
    ...v,
    seconds: 20,
  }));
  await qualify(opened.session, a);
  assert.equal(
    (await list("events", { songId: second.id })).filter(
      (e) => e.name === "ReturningFan",
    ).length,
    1,
  );
});
test("Meta uses shared stable IDs, no private feedback, and consent withdrawal suppresses pending deliveries", async () => {
  const c = await fixture("D", true, true);
  await mutate("sessions", c.session.id, (s) => ({ ...s, internal: false }));
  const ctx = await context(c.session.id, c.song.id);
  const e = await emit(
    ctx.session,
    ctx.acquisition,
    "StreamingLinkClicked",
    { platform: "spotify", feedback: "do not share", phone: "+14165550111" },
    token(),
  );
  assert(e);
  assert(await read("deliveries", e.id));
  await flushProviders();
  const d = (await read("deliveries", e.id))!.data;
  assert.equal(d.status, "mock");
  const payload = JSON.stringify(d.payload);
  assert(payload.includes(e.id));
  assert(!payload.includes("do not share"));
  assert(!payload.includes("4165550111"));
  const next = await emit(
    ctx.session,
    ctx.acquisition,
    "StreamingLinkClicked",
    { platform: "apple" },
    token(),
  );
  assert(next);
  await consent(ctx.session, ctx.song, {
    analytics: true,
    meta: false,
    params: {},
  });
  await flushProviders();
  assert.equal((await read("deliveries", next.id))?.data.status, "suppressed");
});
test("admin tokens expire, reject tampering, and never contain the password; anonymous signatures are bounded", () => {
  const password = "owner-password";
  const value = adminSession(password);
  assert(!value.includes(password));
  assert(checkAdminSession(value, password));
  assert(!checkAdminSession(`${value}x`, password));
  assert(!checkAdminSession(value, "other"));
  assert(!checkAdminSession(password, password));
  assert.equal(unsigned(signed("abc")), "abc");
  assert.equal(unsigned("abc.invalid"), null);
  assert.equal(decrypt(encrypt("phone")), "phone");
});
test("production cannot activate mock mode and missing credentials fail closed", async () => {
  const c = await fixture("D");
  Object.assign(process.env, {
    NODE_ENV: "production",
    DISCOVERY_MODE: "mock",
  });
  assert.equal(mockMode(), false);
  await assert.rejects(
    requestSMS(c.session, c.acquisition, c.song, "+14165550119", false, ""),
  );
  Object.assign(process.env, { NODE_ENV: "test", DISCOVERY_MODE: "mock" });
});
test("CSV export guards formula injection and browser deletion removes operational attribution", async () => {
  assert(
    csv([{ creative: "=HYPERLINK(1)", phone_submitted: false }]).includes(
      "'=HYPERLINK",
    ),
  );
  const c = await fixture("D");
  await requestSMS(c.session, c.acquisition, c.song, "+14165550118", false, "");
  await flushProviders();
  await deleteSession(c.session.id);
  assert.equal(await read("sessions", c.session.id), null);
  assert.equal((await list("events", { sessionId: c.session.id })).length, 0);
  assert.equal((await list("links", { sessionId: c.session.id })).length, 0);
});

test("all four complete funnels enforce their own question/phone rules without requiring marketing", async () => {
  for (const [index, variant] of (["A", "B", "C", "D"] as const).entries()) {
    let c = await fixture(variant);
    if (flow(c.acquisition, c.song).question) {
      await assert.rejects(
        streamingClick(c.session, c.acquisition, c.song, "spotify"),
        /question/,
      );
      await feedback(c.session, c.acquisition, c.song, "0 times", "");
      c = await context(c.session.id, c.song.id);
    }
    if (flow(c.acquisition, c.song).phoneStep === "required") {
      await assert.rejects(
        streamingClick(c.session, c.acquisition, c.song, "spotify"),
        /text first/,
      );
      await requestSMS(
        c.session,
        c.acquisition,
        c.song,
        `+141655501${70 + index}`,
        false,
        "",
      );
      c = await context(c.session.id, c.song.id);
      assert.equal(c.acquisition.subscriber, false);
    }
    assert.equal(
      (await streamingClick(c.session, c.acquisition, c.song, "spotify"))
        .destination,
      c.song.spotify,
    );
    assert.equal(
      (await streamingClick(c.session, c.acquisition, c.song, "apple"))
        .destination,
      c.song.apple,
    );
  }
});

test("signed Twilio webhook accepts all original parameters and rejects unsigned callbacks", async () => {
  const twilio = (await import("twilio")).default;
  const webhook =
    await import("../src/app/api/discovery/webhooks/twilio/route");
  const c = await fixture("D");
  await requestSMS(c.session, c.acquisition, c.song, "+14165550179", false, "");
  const sms = (await list("sms", { songId: c.song.id }))[0];
  const url = `http://localhost:3018/api/discovery/webhooks/twilio?message=${sms.id}`;
  const params = {
    AccountSid: "AC_LOCAL_TEST",
    MessageSid: "SM_LOCAL_TEST",
    MessageStatus: "delivered",
    ExtraFutureParameter: "must also be signed",
  };
  process.env.TWILIO_ACCOUNT_SID = "AC_LOCAL_TEST";
  process.env.TWILIO_AUTH_TOKEN = "local-test-twilio-token";
  const makeRequest = (signature: string) =>
    new Request(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "x-twilio-signature": signature,
      },
      body: new URLSearchParams(params),
    });
  assert.equal((await webhook.POST(makeRequest("invalid"))).status, 403);
  const signature = twilio.getExpectedTwilioSignature(
    process.env.TWILIO_AUTH_TOKEN,
    url,
    params,
  );
  assert.equal((await webhook.POST(makeRequest(signature))).status, 200);
  assert.equal((await read("sms", sms.id))?.data.status, "delivered");
  const unknown = await fixture("D");
  await requestSMS(
    unknown.session,
    unknown.acquisition,
    unknown.song,
    "+14165550180",
    false,
    "",
  );
  const held = (await list("sms", { songId: unknown.song.id }))[0];
  await mutate("sms", held.id, (s) => ({ ...s, status: "unknown" }));
  await flushProviders();
  assert.equal((await read("sms", held.id))?.data.status, "unknown");
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.TWILIO_AUTH_TOKEN;
});

async function ratingFixture(feedbackMode: Song["feedback"] = "optional") {
  const c = await fixture("B", true, true);
  await mutate("sessions", c.session.id, (s) => ({ ...s, internal: false }));
  await mutate("songs", c.song.id, (s) => ({
    ...s,
    question: questionPresets.rating,
    feedback: feedbackMode,
  }));
  return context(c.session.id, c.song.id);
}
const highRatings = async (sessionId: string) =>
  (await list("events", { sessionId })).filter((e) => e.name === "HighRating");
async function useSettings(change: Partial<typeof defaultSettings>) {
  const row = await read("settings", "main");
  await write(
    "settings",
    { ...defaultSettings, ...change },
    row?.revision ?? 0,
  );
}
test("HighRating follows the configurable threshold, reaches Meta once and never blocks low raters", async () => {
  await useSettings({ highRating: 7 });
  try {
    const low = await ratingFixture();
    await feedback(low.session, low.acquisition, low.song, "6", "");
    assert.equal((await highRatings(low.session.id)).length, 0);
    const after = await context(low.session.id, low.song.id);
    assert.equal(after.acquisition.rating, 6);
    assert.equal(
      (
        await streamingClick(
          after.session,
          after.acquisition,
          after.song,
          "spotify",
        )
      ).destination,
      low.song.spotify,
    );
    const high = await ratingFixture();
    await feedback(high.session, high.acquisition, high.song, "7", "secret");
    await feedback(high.session, high.acquisition, high.song, "10", "secret");
    const events = await highRatings(high.session.id);
    assert.equal(events.length, 1);
    await flushProviders();
    const delivery = (await read("deliveries", events[0].id))!.data;
    assert.equal(delivery.status, "mock");
    const sent = (
      delivery.payload as {
        data: { event_name: string; custom_data: Record<string, unknown> }[];
      }
    ).data[0];
    assert.equal(sent.event_name, "HighRating");
    assert.equal(sent.custom_data.rating, 7);
    assert.equal(sent.custom_data.rating_threshold, 7);
    assert(!JSON.stringify(sent).includes("secret"));
    await assert.rejects(
      feedback(high.session, high.acquisition, high.song, "11", ""),
    );
  } finally {
    await useSettings({});
  }
});
test("HighRating stays out of Meta without the visitor's Meta choice", async () => {
  const c = await ratingFixture();
  await consent(c.session, c.song, {
    analytics: true,
    meta: false,
    params: {},
  });
  const ctx = await context(c.session.id, c.song.id);
  await feedback(ctx.session, ctx.acquisition, ctx.song, "10", "");
  const [event] = await highRatings(c.session.id);
  assert(event);
  assert.equal(await read("deliveries", event.id), null);
});
test("Meta server events carry the user agent only while the Meta choice is on", async () => {
  const c = await ratingFixture();
  const choose = (meta: boolean) =>
    consent(c.session, c.song, {
      analytics: true,
      meta,
      params: {},
      userAgent: "Test Browser",
    });
  await choose(true);
  const ctx = await context(c.session.id, c.song.id);
  await feedback(ctx.session, ctx.acquisition, ctx.song, "9", "");
  await flushProviders();
  const [event] = await highRatings(c.session.id);
  assert(
    JSON.stringify((await read("deliveries", event.id))!.data.payload).includes(
      '"client_user_agent":"Test Browser"',
    ),
  );
  assert.equal((await choose(false)).session.userAgent, undefined);
});
test("required feedback needs a word; other modes do not", async () => {
  const c = await ratingFixture("required");
  await assert.rejects(
    feedback(c.session, c.acquisition, c.song, "9", "  "),
    /word/,
  );
  await feedback(c.session, c.acquisition, c.song, "9", "warm");
  const off = await ratingFixture("off");
  await feedback(off.session, off.acquisition, off.song, "9", "");
});
test("variant setup is configurable and frozen for visitors already assigned", async () => {
  await useSettings({
    arms: { ...defaultSettings.arms, B: { question: "fan", phone: "off" } },
  });
  try {
    const c = await fixture("B");
    const step = flow(c.acquisition, c.song);
    assert.equal(step.question?.type, "fan");
    assert.equal(step.phoneStep, "off");
    await assert.rejects(
      requestSMS(c.session, c.acquisition, c.song, "+14165550181", false, ""),
      /unavailable/,
    );
    await useSettings({});
    const again = await openSession(c.session.id, c.song, true, {});
    assert.equal(flow(again.acquisition, c.song).question?.type, "fan");
    await feedback(c.session, again.acquisition, c.song, "Already am", "");
  } finally {
    await useSettings({});
  }
});
test("older saved settings gain rating defaults; invalid thresholds and scales are rejected", async () => {
  const row = await read("settings", "main");
  const old: Partial<typeof defaultSettings> = {
    ...defaultSettings,
    forwardEvents: ["PageView"],
  };
  delete old.arms;
  delete old.highRating;
  await write("settings", old as typeof defaultSettings, row?.revision ?? 0);
  const upgraded = await settings();
  assert.equal(upgraded.highRating, 8);
  assert.deepEqual(upgraded.forwardEvents, ["PageView", "HighRating"]);
  await useSettings({ forwardEvents: ["PageView"] });
  assert.deepEqual((await settings()).forwardEvents, ["PageView"]);
  await useSettings({});
  for (const highRating of [0, 11, 7.5])
    assert(!settingsSchema.safeParse({ ...defaultSettings, highRating }).success);
  assert(
    !songSchema.safeParse({
      ...demoSong,
      question: { ...questionPresets.rating, options: ["1", "5"] },
    }).success,
  );
});
