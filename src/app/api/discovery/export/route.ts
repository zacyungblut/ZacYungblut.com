import { isAdminAuthed } from "@/lib/admin-auth";
import { report } from "@/lib/discovery/report";
import { csv } from "@/lib/discovery/analytics";
export async function GET(request: Request) {
  if (!(await isAdminAuthed())) return new Response(null, { status: 401 });
  const data = await report(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  return new Response(
    csv(
      data.acquisitions.map((a) => ({
        song_id: a.songId,
        variant: a.variant,
        first_prompt: a.entryAsk ?? "default",
        experiment_version: a.experimentVersion,
        acquired_at: a.assignedAt,
        preview_seconds: Math.round(a.seconds),
        completed: a.completed,
        question_type: a.questionType,
        answer: a.answer,
        rating: a.rating,
        rating_max: a.rating ? (a.ratingMax ?? 10) : undefined,
        high_rating: a.highRating ?? false,
        email_submitted: !!a.encryptedEmail,
        phone_submitted: a.phone,
        marketing_subscribed: a.subscriber,
        streaming_clicked: a.clicked,
        campaign: a.attribution.campaign_id || a.attribution.utm_campaign,
        adset: a.attribution.adset_id,
        ad: a.attribution.ad_id,
        creative: a.attribution.utm_content,
        source: a.attribution.utm_source,
      })),
    ),
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=fan-acquisition.csv",
        "Cache-Control": "no-store",
      },
    },
  );
}
