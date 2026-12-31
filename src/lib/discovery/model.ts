import { z } from "zod";

import {
  armQuestions,
  defaultArms,
  feedbackModes,
  phoneSteps,
  questionPresets,
  questionTypes,
  ratingOptions,
  variants,
  type Arm,
  type Question,
  type Variant,
} from "./public";
export {
  variants,
  defaultArms,
  questionPresets,
  consentText,
  consentVersion,
  disclosure,
} from "./public";
export type { Variant } from "./public";

const asset = z
  .string()
  .max(2048)
  .refine(
    (v) =>
      !v || (v.startsWith("/") && !v.startsWith("//")) || /^https:\/\//.test(v),
    "Use an HTTPS URL or local asset path.",
  );
const streaming = (host: string) =>
  z
    .string()
    .max(2048)
    .refine((v) => {
      try {
        return (
          !v ||
          (new URL(v).protocol === "https:" && new URL(v).hostname === host)
        );
      } catch {
        return false;
      }
    }, `Use a real https://${host} URL.`);
export const songSchema = z.object({
  id: z.string().min(1).max(100),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(100),
  title: z.string().min(1).max(150),
  artist: z.string().min(1).max(100).default("Zac Yungblut"),
  artwork: asset,
  preview: asset,
  spotify: streaming("open.spotify.com"),
  apple: streaming("music.apple.com"),
  headline: z.string().max(160),
  copy: z.string().max(500),
  releaseDate: z.string().max(30),
  status: z.enum(["draft", "released", "upcoming"]),
  active: z.boolean(),
  experiment: z.boolean(),
  sms: z.boolean(),
  question: z
    .object({
      type: z.enum(questionTypes),
      wording: z.string().min(1).max(180),
      options: z.array(z.string().min(1).max(60)).min(2).max(10),
    })
    .refine(
      (q) =>
        q.type !== "rating" || q.options.join() === ratingOptions.join(),
      "Ratings always use the 1–10 scale.",
    ),
  feedback: z.enum(feedbackModes).optional(),
  demo: z.boolean().default(false),
});
export type Song = z.infer<typeof songSchema>;
const armSchema = z.object({
  question: z.enum(armQuestions),
  phone: z.enum(phoneSteps),
});
export const settingsSchema = z.object({
  id: z.literal("main"),
  version: z.number().int().min(1),
  active: z.boolean(),
  name: z.string().max(100),
  allocation: z
    .object({
      A: z.number().min(0).max(100),
      B: z.number().min(0).max(100),
      C: z.number().min(0).max(100),
      D: z.number().min(0).max(100),
    })
    .refine(
      (a) => Object.values(a).reduce((s, n) => s + n, 0) === 100,
      "Allocations must total 100%.",
    ),
  arms: z.object({
    A: armSchema,
    B: armSchema,
    C: armSchema,
    D: armSchema,
  }),
  // A rating at or above this emits the HighRating event.
  highRating: z.number().int().min(1).max(10),
  qualification: z.object({
    mode: z.enum(["common", "scored", "off"]),
    seconds: z.number().min(5).max(45),
    threshold: z.number().min(1).max(100),
    weights: z.object({
      preview: z.number().min(0).max(100),
      intent: z.number().min(0).max(100),
      more: z.number().min(0).max(100),
      subscriber: z.number().min(0).max(100),
      click: z.number().min(0).max(100),
    }),
  }),
  forwardEvents: z.array(z.string().max(80)).max(30),
  smsTemplate: z
    .string()
    .min(10)
    .max(500)
    .refine((v) => v.includes("{link}"), "Include {link}."),
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaultSettings: Settings = {
  id: "main",
  version: 1,
  active: false,
  name: "The first listen",
  allocation: { A: 25, B: 25, C: 25, D: 25 },
  arms: defaultArms,
  highRating: 8,
  qualification: {
    mode: "common",
    seconds: 20,
    threshold: 65,
    weights: { preview: 20, intent: 25, more: 15, subscriber: 20, click: 20 },
  },
  forwardEvents: [
    "PageView",
    "PreviewEngaged",
    "StreamingLinkClicked",
    "HighRating",
    "QualifiedFan",
  ],
  smsTemplate:
    "{artist} — {title}. Here's the full song: {link} Reply STOP to unsubscribe.",
};
export const demoSong: Song = {
  id: "demo-empty-for-now",
  slug: "empty-for-now",
  title: "Empty for Now",
  artist: "Zac Yungblut",
  artwork: "/images/huntsafe-cover.jpg",
  preview: "/api/discovery/demo-audio",
  spotify: "",
  apple: "",
  headline: "A little room to feel something.",
  copy: "A song for the space between holding on and letting go. Take a breath. Give it a listen.",
  releaseDate: "",
  status: "upcoming",
  active: true,
  experiment: true,
  sms: true,
  question: questionPresets.rating,
  feedback: "optional",
  demo: true,
};
export type Attribution = Record<string, string>;
export type Preferences = {
  analytics: boolean;
  meta: boolean;
  version: string;
  at: string;
};
export type Session = {
  id: string;
  firstSeen: string;
  lastSeen: string;
  firstSong: string;
  firstTouch: Attribution;
  lastTouch: Attribution;
  consent: Preferences;
  internal: boolean;
  contactId?: string;
  fbp?: string;
  fbc?: string;
  userAgent?: string;
};
export type Acquisition = {
  id: string;
  sessionId: string;
  songId: string;
  variant: Variant;
  // Snapshot of the variant's setup, so editing it never changes a visit in progress.
  arm?: Arm;
  experimentVersion: number;
  assignedAt: string;
  attribution: Attribution;
  seconds: number;
  continuous: number;
  maxContinuous?: number;
  duration: number;
  started: boolean;
  completed: boolean;
  answer?: string;
  questionType?: string;
  rating?: number;
  highRating?: boolean;
  phone: boolean;
  subscriber: boolean;
  clicked: boolean;
  more: boolean;
  contactId?: string;
  lastHeartbeat?: string;
  lastPosition?: number;
  playbackEpoch?: string;
  heartbeatSeq?: number;
};
export type Contact = {
  id: string;
  encryptedPhone: string;
  marketing: boolean;
  stopped: boolean;
  createdAt: string;
  lastEngagement: string;
  unsubscribeAt?: string;
};
export type Event = {
  id: string;
  sessionId: string;
  songId: string;
  contactId?: string;
  name: string;
  at: string;
  variant: Variant;
  experimentVersion: number;
  attribution: Attribution;
  data: Record<string, string | number | boolean>;
  consent: Preferences;
  internal: boolean;
  linkAssociated: boolean;
};
export type SMS = {
  id: string;
  sessionId: string;
  songId: string;
  contactId: string;
  linkId: string;
  encryptedToken: string;
  status:
    | "queued"
    | "sending"
    | "accepted"
    | "delivered"
    | "failed"
    | "unknown"
    | "blocked";
  providerId?: string;
  error?: string;
  createdAt: string;
  attempts: number;
  retryAt?: string;
};
export type TrackingLink = {
  id: string;
  sessionId: string;
  songId: string;
  contactId: string;
  smsId: string;
  createdAt: string;
};
export type Delivery = {
  id: string;
  eventId: string;
  status: "pending" | "sending" | "sent" | "mock" | "failed" | "suppressed";
  attempts: number;
  at: string;
  error?: string;
  payload?: unknown;
  retryAt?: string;
};
export type Spend = {
  id: string;
  campaign: string;
  amount: number;
  currency: string;
  date: string;
};
export type Tables = {
  songs: Song;
  settings: Settings;
  sessions: Session;
  acquisitions: Acquisition;
  contacts: Contact;
  events: Event;
  sms: SMS;
  links: TrackingLink;
  deliveries: Delivery;
  feedback: {
    id: string;
    sessionId: string;
    songId: string;
    answer: string;
    text: string;
    at: string;
  };
  consents: {
    id: string;
    sessionId?: string;
    contactId?: string;
    kind: string;
    language: string;
    version: string;
    at: string;
    granted: boolean;
  };
  spend: Spend;
  rates: { id: string; count: number; expires: string };
};
export type Table = keyof Tables;
export function assignVariant(
  allocation: Settings["allocation"],
  random: number,
): Variant {
  let n = random * 100;
  for (const v of variants) {
    n -= allocation[v];
    if (n < 0) return v;
  }
  return "D";
}
export function flow(a: Pick<Acquisition, "variant" | "arm">, song: Song) {
  const arm = a.arm ?? defaultArms[a.variant];
  const question: Question | null =
    arm.question === "none"
      ? null
      : arm.question === "song" || arm.question === song.question.type
        ? song.question
        : questionPresets[arm.question];
  return { question, phoneStep: arm.phone };
}
export function quality(a: Acquisition, q: Settings["qualification"]) {
  const w = q.weights;
  const intent =
    a.questionType === "predicted"
      ? ({
          "0 times": 0,
          "1–2 times": 0.2,
          "3–5 times": 0.5,
          "6–10 times": 0.8,
          "11+ times": 1,
        }[a.answer ?? ""] ?? 0)
      : a.rating
        ? (a.rating - 1) / 9
        : 0;
  const score = Math.min(
    100,
    Math.round(
      Math.min(1, a.seconds / q.seconds) * w.preview +
        intent * w.intent +
        Number(a.more) * w.more +
        Number(a.subscriber) * w.subscriber +
        Number(a.clicked) * w.click,
    ),
  );
  return {
    score,
    qualified:
      q.mode !== "off" &&
      (q.mode === "common"
        ? a.seconds >= q.seconds && a.clicked
        : a.clicked && score >= q.threshold),
  };
}
