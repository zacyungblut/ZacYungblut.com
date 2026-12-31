import "server-only";
import { promises as fs } from "node:fs";
import path from "node:path";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { defaultSettings, demoSong, type Table, type Tables } from "./model";
import { later, mockMode } from "./config";

type Row<T> = { id: string; data: T; revision: number };
type Local = { [K in Table]?: Record<string, Row<Tables[K]>> };
const globals = globalThis as typeof globalThis & {
  discoveryQueue?: Promise<unknown>;
};
const localPath = () =>
  path.resolve(
    /*turbopackIgnore: true*/ process.env.DISCOVERY_MOCK_FILE ||
      ".local/discovery.json",
  );
async function local<T>(
  fn: (db: Local) => T | Promise<T>,
  save = false,
): Promise<T> {
  const run = (globals.discoveryQueue ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      let db: Local;
      try {
        db = JSON.parse(
          await fs.readFile(/*turbopackIgnore: true*/ localPath(), "utf8"),
        );
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        db = {
          songs: {
            [demoSong.id]: { id: demoSong.id, data: demoSong, revision: 1 },
          },
          settings: {
            main: { id: "main", data: defaultSettings, revision: 1 },
          },
        };
      }
      const result = await fn(db);
      if (save) {
        await fs.mkdir(path.dirname(localPath()), {
          recursive: true,
          mode: 0o700,
        });
        const temp = `${localPath()}.tmp`;
        await fs.writeFile(temp, JSON.stringify(db), { mode: 0o600 });
        await fs.rename(temp, localPath());
      }
      return result;
    });
  globals.discoveryQueue = run;
  return run;
}
function ready() {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY)
    throw new Error("Configure Supabase or enable local DISCOVERY_MODE=mock.");
}
export async function read<K extends Table>(
  table: K,
  id: string,
): Promise<Row<Tables[K]> | null> {
  if (mockMode())
    return local((db) => db[table]?.[id] ?? null) as Promise<Row<
      Tables[K]
    > | null>;
  ready();
  const { data, error } = await supabaseAdmin
    .from(`discovery_${table}`)
    .select("id,data,revision")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Database read failed: ${error.code}`);
  return data;
}
export async function list<K extends Table>(
  table: K,
  where: Partial<Tables[K]> = {},
  max = 10000,
): Promise<Tables[K][]> {
  if (mockMode())
    return local((db) =>
      (Object.values(db[table] ?? {}) as Row<Tables[K]>[])
        .map((r) => r.data)
        .filter((d) =>
          Object.entries(where).every(
            ([k, v]) => (d as Record<string, unknown>)[k] === v,
          ),
        )
        .slice(0, max),
    ) as Promise<Tables[K][]>;
  ready();
  const result: Tables[K][] = [];
  for (let offset = 0; offset < max; offset += 1000) {
    const { data, error } = await supabaseAdmin
      .from(`discovery_${table}`)
      .select("data")
      .contains("data", where)
      .order("id")
      .range(offset, Math.min(offset + 999, max - 1));
    if (error) throw new Error(`Database list failed: ${error.code}`);
    result.push(...data.map((r) => r.data));
    if (data.length < 1000) break;
  }
  return result;
}
// expected=0 means insert only. Every replacement uses compare-and-swap.
export async function write<K extends Table>(
  table: K,
  value: Tables[K],
  expected = 0,
): Promise<boolean> {
  if (mockMode())
    return local((db) => {
      const bucket = (db[table] ??= {} as never) as Record<
        string,
        Row<Tables[K]>
      >;
      const row = bucket[value.id];
      if ((row?.revision ?? 0) !== expected) return false;
      bucket[value.id] = { id: value.id, data: value, revision: expected + 1 };
      return true;
    }, true);
  ready();
  const { data, error } = await supabaseAdmin.rpc("discovery_write", {
    p_table: table,
    p_id: value.id,
    p_data: value,
    p_expected: expected,
  });
  if (error) throw new Error(`Database write failed: ${error.code}`);
  return data === true;
}
export async function mutate<K extends Table>(
  table: K,
  id: string,
  fn: (value: Tables[K]) => Tables[K],
): Promise<Tables[K]> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await read(table, id);
    if (!row) throw new Error("Record not found.");
    const value = fn(structuredClone(row.data));
    if (await write(table, value, row.revision)) return value;
  }
  throw new Error("Concurrent update; please retry.");
}
export async function remove<K extends Table>(table: K, id: string) {
  if (mockMode())
    return local((db) => {
      delete db[table]?.[id];
    }, true);
  ready();
  const { error } = await supabaseAdmin
    .from(`discovery_${table}`)
    .delete()
    .eq("id", id);
  if (error) throw new Error(`Database deletion failed: ${error.code}`);
}
export async function rateLimit(id: string, limit: number, seconds: number) {
  if (!mockMode()) {
    ready();
    const { data, error } = await supabaseAdmin.rpc("discovery_rate_limit", {
      p_id: id,
      p_limit: limit,
      p_seconds: seconds,
    });
    if (error || data !== true)
      throw new Error("Too many requests. Please try again later.");
    return;
  }
  const key = `${id}:${Math.floor(Date.now() / (seconds * 1000))}`;
  await write("rates", {
    id: key,
    count: 0,
    expires: later(seconds),
  });
  const value = await mutate("rates", key, (r) => ({
    ...r,
    count: r.count + 1,
  }));
  if (value.count > limit)
    throw new Error("Too many requests. Please try again later.");
}
