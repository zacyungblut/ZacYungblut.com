import { notFound } from "next/navigation";
import { getSong, resolveLink } from "@/lib/discovery/service";
import { publicSong } from "@/lib/discovery/model";
import { Funnel } from "@/components/discovery/Funnel";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "A song from Zac Yungblut",
  robots: { index: false, follow: false },
  referrer: "same-origin" as const,
};
export default async function TrackingPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const link = await resolveLink(token);
  if (!link) notFound();
  const song = await getSong(link.songId);
  if (!song?.active || song.status === "draft") notFound();
  return <Funnel song={publicSong(song)} trackingToken={token} />;
}
