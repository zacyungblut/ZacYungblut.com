import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { findSong } from "@/lib/discovery/service";
import { Funnel } from "@/components/discovery/Funnel";
import type { Metadata } from "next";
export const dynamic = "force-dynamic";
const artistPage = "https://open.spotify.com/artist/5VztCvsaEMMESCdZeG9qSk";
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
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const song = await lookup(slug);
  if (!song) {
    if ((await headers()).get("host") === "spotify.zacyungblut.com")
      redirect(artistPage);
    notFound();
  }
  return <Funnel song={song} />;
}
