"use client";
import { useState } from "react";
import type { Song } from "@/lib/discovery/model";
import { demoSong, withArtistLinks } from "@/lib/discovery/model";
import {
  feedbackModes,
  isRating,
  questionLabels,
  questionPresets,
  questionTypes,
  type FeedbackMode,
  type QuestionType,
} from "@/lib/discovery/public";
import { saveSong, uploadTarget } from "@/app/admin/discovery/actions";
import { Button, Field } from "./ui";
export function SongEditor({
  song,
  revision = 0,
}: {
  song?: Song;
  revision?: number;
}) {
  const [value, setValue] = useState<Song>(
    song
      ? withArtistLinks(song)
      : {
          ...demoSong,
          id: crypto.randomUUID(),
          slug: "",
          title: "",
          artwork: "",
          preview: "",
          demo: false,
          active: false,
          sms: false,
          feedback: "off",
          headline: "",
          copy: "",
          status: "draft",
        },
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const change = <K extends keyof Song>(key: K, v: Song[K]) =>
    setValue((old) => ({ ...old, [key]: v }));
  const upload = async (
    file: File | undefined,
    kind: "artwork" | "preview",
  ) => {
    if (!file) return;
    setBusy(true);
    setMessage("");
    try {
      const target = await uploadTarget(kind, file.type, file.size);
      const res = await fetch(target.url, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      });
      if (!res.ok) throw new Error("Upload failed.");
      change(kind, target.publicUrl);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMessage("");
        try {
          await saveSong(value, revision);
          setMessage("Saved. Reloading the catalog…");
          location.reload();
        } catch (err) {
          setMessage((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="admin-grid">
        {(
          [
            ["title", "Song title"],
            ["slug", "URL slug"],
            ["artist", "Artist"],
            ["releaseDate", "Release date"],
            ["copy", "Search and sharing description"],
            ["artwork", "Artwork URL"],
            ["preview", "Authorized preview audio URL"],
            ["spotify", "Real Spotify URL"],
            ["apple", "Real Apple Music URL"],
          ] as const
        ).map(([key, label]) => (
          <Field label={label} key={key}>
            <input
              value={value[key]}
              required={key === "title" || key === "slug"}
              onChange={(e) => change(key, e.target.value)}
            />
          </Field>
        ))}
        <Field label="Upload artwork · JPG / PNG / WebP, ≤12 MB">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => void upload(e.target.files?.[0], "artwork")}
          />
        </Field>
        <Field label="Upload preview · authorized audio, ≤12 MB">
          <input
            type="file"
            accept="audio/mpeg,audio/mp4,audio/wav,audio/ogg"
            onChange={(e) => void upload(e.target.files?.[0], "preview")}
          />
        </Field>
      </div>
      <Field label="Release status">
        <select
          value={value.status}
          onChange={(e) => change("status", e.target.value as Song["status"])}
        >
          <option value="draft">Draft</option>
          <option value="upcoming">Upcoming</option>
          <option value="released">Released</option>
        </select>
      </Field>
      {(
        [
          ["active", "Publish song page"],
          ["experiment", "Include in active experiment"],
          ["sms", "Enable SMS options for this song"],
          ["demo", "Development placeholder (must be off for live songs)"],
        ] as const
      ).map(([key, label]) => (
        <label className="consent-check" key={key}>
          <input
            type="checkbox"
            checked={value[key]}
            onChange={(e) => change(key, e.target.checked)}
          />
          <span>{label}</span>
        </label>
      ))}
      <Field label="Question type">
        <select
          value={value.question.type}
          onChange={(e) => {
            change("question", questionPresets[e.target.value as QuestionType]);
          }}
        >
          {questionTypes.map((type) => (
            <option value={type} key={type}>
              {questionLabels[type]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Question wording">
        <input
          value={value.question.wording}
          onChange={(e) =>
            change("question", { ...value.question, wording: e.target.value })
          }
        />
      </Field>
      {!isRating(value.question.type) && (
        <Field label="Answer options · one per line">
          <textarea
            rows={5}
            value={value.question.options.join("\n")}
            onChange={(e) =>
              change("question", {
                ...value.question,
                options: e.target.value.split("\n"),
              })
            }
          />
        </Field>
      )}
      <Field label="Written feedback">
        <select
          value={value.feedback ?? "optional"}
          onChange={(e) => change("feedback", e.target.value as FeedbackMode)}
        >
          {feedbackModes.map((mode) => (
            <option key={mode}>{mode}</option>
          ))}
        </select>
      </Field>
      <Button type="submit" disabled={busy}>
        {busy ? "Saving…" : "Save song page"}
      </Button>
      {message && (
        <p role="status" className="d-note">
          {message}
        </p>
      )}
    </form>
  );
}
