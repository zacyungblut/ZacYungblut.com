import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
test("migration enforces RLS, foreign keys, atomic claims, uniqueness and rate limits", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls; create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);",
    );
    await db.exec(
      await readFile(
        new URL(
          "../supabase/migrations/202610300001_music_discovery.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const write = async (
      table: string,
      id: string,
      data: Record<string, unknown>,
      expected = 0,
    ) =>
      (
        await db.query<{ discovery_write: boolean }>(
          "select public.discovery_write($1,$2,$3::jsonb,$4)",
          [table, id, JSON.stringify({ id, ...data }), expected],
        )
      ).rows[0].discovery_write;
    assert(await write("songs", "song", { slug: "test-song" }));
    assert(!(await write("songs", "song", { slug: "overwrite" })));
    assert(await write("songs", "song", { slug: "renamed" }, 1));
    await assert.rejects(
      write("songs", "other", { slug: "renamed" }),
      /unique/,
    );
    await assert.rejects(
      write("acquisitions", "orphan", { sessionId: "unknown", songId: "song" }),
      /foreign key/,
    );
    assert(await write("contacts", "contact", {}));
    assert(
      await write("sessions", "session", {
        contactId: "contact",
        lastSeen: new Date().toISOString(),
      }),
    );
    assert(
      await write("acquisitions", "acq", {
        sessionId: "session",
        songId: "song",
        contactId: "contact",
      }),
    );
    assert(
      await write("sms", "sms", {
        sessionId: "session",
        songId: "song",
        contactId: "contact",
      }),
    );
    assert(
      await write("links", "link", {
        sessionId: "session",
        songId: "song",
        contactId: "contact",
        smsId: "sms",
      }),
    );
    assert(
      await write("events", "event", {
        sessionId: "session",
        songId: "song",
        contactId: "contact",
        name: "QualifiedFan",
      }),
    );
    assert(await write("deliveries", "event", { eventId: "event" }));
    const claims = await Promise.all(
      Array.from({ length: 5 }, () =>
        write("events", "same-event", {
          sessionId: "session",
          songId: "song",
          name: "QualifiedFan",
        }),
      ),
    );
    assert.equal(claims.filter(Boolean).length, 1);
    const rate = async () =>
      (
        await db.query<{ discovery_rate_limit: boolean }>(
          "select public.discovery_rate_limit('ip',2,60)",
        )
      ).rows[0].discovery_rate_limit;
    assert(await rate());
    assert(await rate());
    assert(!(await rate()));
    await db.exec("set role anon");
    await assert.rejects(
      db.query("select * from public.discovery_contacts"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("select public.discovery_write('songs','x','{}',0)"),
      /permission denied/,
    );
    await db.exec("reset role");
    await db.exec("delete from discovery_contacts where id='contact'");
    for (const table of [
      "sessions",
      "acquisitions",
      "sms",
      "links",
      "events",
      "deliveries",
    ]) {
      const result = await db.query<{ n: number }>(
        `select count(*)::int n from discovery_${table}`,
      );
      assert.equal(result.rows[0].n, 0, table);
    }
  } finally {
    await db.close();
  }
});
