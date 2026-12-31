import twilio from "twilio";
import { json } from "@/lib/discovery/http";
import { siteUrl } from "@/lib/discovery/config";
import { handleTwilio } from "@/lib/discovery/providers";
export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 16000) return json({ error: "Request too large" }, 413);
  const params = Object.fromEntries(new URLSearchParams(raw));
  const url = new URL(request.url);
  const canonical = `${siteUrl()}${url.pathname}${url.search}`;
  if (
    !process.env.TWILIO_AUTH_TOKEN ||
    !twilio.validateRequest(
      process.env.TWILIO_AUTH_TOKEN,
      request.headers.get("x-twilio-signature") ?? "",
      canonical,
      params,
    ) ||
    params.AccountSid !== process.env.TWILIO_ACCOUNT_SID
  )
    return json({ error: "Invalid signature" }, 403);
  try {
    await handleTwilio(params, url.searchParams.get("message") ?? undefined);
    return new Response("<Response/>", {
      headers: { "Content-Type": "text/xml" },
    });
  } catch {
    return json({ error: "Webhook persistence failed" }, 500);
  }
}
