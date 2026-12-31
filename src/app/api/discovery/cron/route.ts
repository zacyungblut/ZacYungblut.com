import { equal, mockMode } from "@/lib/discovery/config";
import { flushProviders } from "@/lib/discovery/providers";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { json } from "@/lib/discovery/http";
export const maxDuration = 60;
export async function GET(request: Request) {
  if (
    !process.env.CRON_SECRET ||
    !equal(
      request.headers.get("authorization") ?? "",
      `Bearer ${process.env.CRON_SECRET}`,
    )
  )
    return json({ error: "Unauthorized" }, 401);
  await flushProviders();
  if (!mockMode()) {
    const { error } = await supabaseAdmin.rpc("discovery_retention");
    if (error) return json({ error: "Retention failed" }, 500);
  }
  return json({ ok: true, mock: mockMode() });
}
