import { SPOTIFY_URL } from "@/lib/links";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { findSong } from "@/lib/discovery/service";
import { parseAsk } from "@/lib/discovery/public";
import { publicSong } from "@/lib/discovery/model";
import { Funnel } from "@/components/discovery/Funnel";
import type { Metadata } from "next";
export const dynamic = "force-dynamic";

// Any single-segment URL lands here, so a missing or unconfigured database must not break the site.
async function lookup(slug: string) {
  try {
    return await findSong(slug);
  } catch (error) {
    console.error("Song page lookup failed", error);
    return null;
  }
}
export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  try {
    const song = await findSong(slug);
    return {
      // Keep the Origin header for same-site POSTs, without sending referrers off-site.
      referrer: "same-origin",
      title: song ? `${song.title} — Zac Yungblut` : "Song not found",
      description: song?.copy,
      robots: song?.demo ? { index: false, follow: false } : undefined,
    };
  } catch {
    return { title: "Zac Yungblut — First Listen" };
  }
}
export default async function SongLanding({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ask?: string | string[] }>;
}) {
  const ask = parseAsk((await searchParams).ask);
  const { slug } = await params;
  const song = await lookup(slug);
  if (!song) {
    if ((await headers()).get("host") === "spotify.zacyungblut.com")
      redirect(SPOTIFY_URL);
    notFound();
  }
  return <Funnel key={`${song.id}:${ask}`} song={publicSong(song)} ask={ask} />;
}
