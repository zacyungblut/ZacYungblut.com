import { after } from "next/server";
import { z } from "zod";
import { parseAsk } from "@/lib/discovery/public";
import { guard, json, sessionId } from "@/lib/discovery/http";
import { context, streamingClick, isBot } from "@/lib/discovery/service";
import { flushProviders } from "@/lib/discovery/providers";
export async function POST(request: Request) {
  try {
    await guard(request);
    if (isBot(request.headers.get("user-agent") ?? ""))
      return json({ error: "Open this song in your browser." }, 400);
    const form = await request.formData();
    const songId = z.string().max(100).parse(form.get("songId"));
    const platform = z.enum(["spotify", "apple"]).parse(form.get("platform"));
    const token = z
      .string()
      .max(100)
      .optional()
      .parse(form.get("token") || undefined);
    const c = await context(await sessionId(), songId);
    const result = await streamingClick(
      c.session,
      c.acquisition,
      c.song,
      platform,
      token,
      parseAsk(form.get("ask")),
    );
    after(async () => {
      await flushProviders();
    });
    // Native form navigation preserves mobile app handoff. GET/prefetch never counts as a click.
    return new Response(null, {
      status: 303,
      headers: {
        Location: result.destination,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (error) {
    return json(
      {
        error:
          error instanceof Error ? error.message : "Unable to open the song.",
      },
      400,
    );
  }
}
