import { promises as fs } from "node:fs";
import path from "node:path";
import { mockMode } from "@/lib/discovery/config";
import { isAdminAuthed } from "@/lib/admin-auth";
import { guard } from "@/lib/discovery/http";
const root = path.resolve(".local/media");
async function filename(params: Promise<{ name: string }>) {
  const { name } = await params;
  if (
    !/^(artwork|preview)_[A-Za-z0-9_-]{43}\.(jpg|png|webp|mp3|m4a|wav|ogg)$/.test(
      name,
    )
  )
    throw new Error("Invalid filename");
  return name;
}
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  if (!mockMode() || !(await isAdminAuthed()))
    return new Response(null, { status: 403 });
  await guard(request);
  const name = await filename(params);
  if (Number(request.headers.get("content-length")) > 12 * 1024 * 1024)
    return new Response(null, { status: 413 });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > 12 * 1024 * 1024)
    return new Response(null, { status: 413 });
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  await fs.writeFile(path.join(root, name), bytes, { mode: 0o600 });
  return new Response(null, { status: 201 });
}
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  if (!mockMode()) return new Response(null, { status: 404 });
  try {
    const name = await filename(params);
    const type: Record<string, string> = {
      jpg: "image/jpeg",
      png: "image/png",
      webp: "image/webp",
      mp3: "audio/mpeg",
      m4a: "audio/mp4",
      wav: "audio/wav",
      ogg: "audio/ogg",
    };
    return new Response(await fs.readFile(path.join(root, name)), {
      headers: {
        "Content-Type": type[name.split(".").pop()!],
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
