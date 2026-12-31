import { mockMode } from "@/lib/discovery/config";
// Authorized local synthetic tone, clearly labeled in the UI. Never presented as a real song.
export async function GET() {
  if (!mockMode()) return new Response(null, { status: 404 });
  const rate = 8000;
  const count = rate * 30;
  const b = Buffer.alloc(44 + count * 2);
  b.write("RIFF");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++)
    b.writeInt16LE(
      Math.round(
        Math.sin((i / rate) * 220 * Math.PI * 2) *
          1800 *
          Math.min(1, i / rate, 30 - i / rate),
      ),
      44 + i * 2,
    );
  return new Response(b, {
    headers: {
      "Content-Type": "audio/wav",
      "Content-Length": String(b.length),
      "Cache-Control": "private,max-age=3600",
    },
  });
}
