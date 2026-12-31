export const variants = ["A", "B", "C", "D"] as const;
export type Variant = (typeof variants)[number];
export const questionTypes = [
  "rating",
  "likelihood",
  "predicted",
  "yesno",
  "fan",
] as const;
export type QuestionType = (typeof questionTypes)[number];
export type Question = {
  type: QuestionType;
  wording: string;
  options: string[];
};
export const questionLabels: Record<QuestionType, string> = {
  rating: "1–5 song rating",
  likelihood: "1–5 fan likelihood",
  predicted: "Expected listens",
  yesno: "Wants more music",
  fan: "Open to being a fan",
};
export const ratingMax = 5;
export const fanIntentRating = 4;
export const ratingOptions = Array.from({ length: ratingMax }, (_, i) =>
  String(i + 1),
);
export const questionPresets: Record<QuestionType, Question> = {
  rating: {
    type: "rating",
    wording: "How would you rate this song?",
    options: ratingOptions,
  },
  likelihood: {
    type: "likelihood",
    wording: "How likely are you to become a fan of Zac Yungblut?",
    options: ratingOptions,
  },
  predicted: {
    type: "predicted",
    wording: "How many times do you think you'll listen to this song?",
    options: ["0 times", "1–2 times", "3–5 times", "6–10 times", "11+ times"],
  },
  yesno: {
    type: "yesno",
    wording: "Would you want to hear more music from Zac Yungblut?",
    options: ["Yes", "Not yet"],
  },
  fan: {
    type: "fan",
    wording: "Could you see yourself becoming a fan?",
    options: ["Already am", "I'm open to it", "Probably not"],
  },
};
// What a variant shows. "song" uses the question configured on the song page.
export const armQuestions = ["song", ...questionTypes, "none"] as const;
export function isRating(type: QuestionType) {
  return type === "rating" || type === "likelihood";
}
export const phoneSteps = [
  "required",
  "optional",
  "updates",
  "capture",
  "off",
] as const;
export const contactLabels = {
  off: "No contact step",
  required: "Require a song text",
  capture: "Require a phone number only",
  optional: "Offer a song text",
  updates: "Offer release texts only",
  email: "Require email",
};
export type ContactStep = keyof typeof contactLabels;
export const contactStep = (arm: Arm): ContactStep =>
  arm.email ? "email" : arm.phone;
export type Arm = {
  question: (typeof armQuestions)[number];
  phone: (typeof phoneSteps)[number];
  email?: boolean;
};
export const defaultArms: Record<Variant, Arm> = {
  A: { question: "song", phone: "required" },
  B: { question: "song", phone: "optional" },
  C: { question: "none", phone: "required" },
  D: { question: "none", phone: "optional" },
};
// Public ad links can select a prompt, never an internal QA variant or a destination.
export const prompts = {
  rate: { label: "Rate the song (1–5)", question: "rating", phone: "off" },
  fan: { label: "Fan likelihood (1–5)", question: "likelihood", phone: "off" },
  more: { label: "More music? Yes / Not yet", question: "yesno", phone: "off" },
  phone: {
    label: "Phone number to unlock",
    question: "none",
    phone: "capture",
  },
  updates: {
    label: "Optional release texts",
    question: "none",
    phone: "updates",
  },
  email: {
    label: "Email to unlock",
    question: "none",
    phone: "off",
    email: true,
  },
  none: { label: "Go straight to streaming", question: "none", phone: "off" },
} as const satisfies Record<string, Arm & { label: string }>;
export type Ask = keyof typeof prompts;
export function parseAsk(value: unknown): Ask | undefined {
  return typeof value === "string" && Object.hasOwn(prompts, value)
    ? (value as Ask)
    : undefined;
}
export const feedbackModes = ["optional", "required", "off"] as const;
export type FeedbackMode = (typeof feedbackModes)[number];
export const updatesConsent = "Sign me up for release texts";
export const updatesVersion = "music-updates-submit-v2";
export const updatesDisclosure =
  "By signing up, you agree to get up to 4 new release texts per month from Zac Yungblut. Message and data rates may apply. Reply STOP to unsubscribe or HELP for help. No purchase required.";
export const consentText = "Also text me when Zac Yungblut releases new music.";
export const consentVersion = "music-sms-2026-10-v1";
export const disclosure =
  "Zac Yungblut: one requested song text. Optional release updates: up to 4 messages/month. Message and data rates may apply. Reply STOP to unsubscribe or HELP for help. Marketing consent is not required for a purchase.";
