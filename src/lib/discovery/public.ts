export const variants = ["A", "B", "C", "D"] as const;
export type Variant = (typeof variants)[number];
export const questionTypes = ["rating", "predicted", "yesno", "fan"] as const;
export type QuestionType = (typeof questionTypes)[number];
export type Question = {
  type: QuestionType;
  wording: string;
  options: string[];
};
export const questionLabels: Record<QuestionType, string> = {
  rating: "1–10 rating",
  predicted: "Expected listens",
  yesno: "Wants more music",
  fan: "Open to being a fan",
};
export const ratingOptions = Array.from({ length: 10 }, (_, i) =>
  String(i + 1),
);
export const questionPresets: Record<QuestionType, Question> = {
  rating: {
    type: "rating",
    wording: "How would you rate this song?",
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
    options: ["Yes", "No"],
  },
  fan: {
    type: "fan",
    wording: "Could you see yourself becoming a fan?",
    options: ["Already am", "I'm open to it", "Probably not"],
  },
};
// What a variant shows. "song" uses the question configured on the song page.
export const armQuestions = ["song", ...questionTypes, "none"] as const;
export const phoneSteps = ["required", "optional", "off"] as const;
export type Arm = {
  question: (typeof armQuestions)[number];
  phone: (typeof phoneSteps)[number];
};
export const defaultArms: Record<Variant, Arm> = {
  A: { question: "song", phone: "required" },
  B: { question: "song", phone: "optional" },
  C: { question: "none", phone: "required" },
  D: { question: "none", phone: "optional" },
};
export const feedbackModes = ["optional", "required", "off"] as const;
export type FeedbackMode = (typeof feedbackModes)[number];
export const consentText = "Also text me when Zac Yungblut releases new music.";
export const consentVersion = "music-sms-2026-10-v1";
export const disclosure =
  "Zac Yungblut: one requested song text. Optional release updates: up to 4 messages/month. Message and data rates may apply. Reply STOP to unsubscribe or HELP for help. Marketing consent is not required for a purchase.";
