"use client";
import Link from "next/link";
import Image from "next/image";
import { usePlayer } from "@/lib/player-context";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicSong, Preferences } from "@/lib/discovery/model";
import {
  consentText,
  disclosure,
  isRating,
  updatesConsent,
  updatesDisclosure,
  type Arm,
  type Ask,
  type Question,
} from "@/lib/discovery/public";
import { CamoPlayPauseIcon } from "@/components/icons";
import { Button, Field, Note, PlatformMark } from "./ui";
import "./discovery.css";

type PublicEvent = { id: string; name: string; data: Record<string, unknown> };
type Platform = PublicSong["platforms"][number];
const service = { spotify: "Spotify", apple: "Apple Music" };
type Boot = {
  emailRequired: boolean;
  emailSubmitted: boolean;
  phone: boolean;
  question: Question | null;
  phoneStep: Arm["phone"];
  answer?: string;

  consent: Preferences;
  privacySignal: boolean;
  events: PublicEvent[];
  mock: boolean;
  smsAvailable: boolean;
  pixel: string | null;
  forwardEvents: string[];
};
type Pixel = ((...args: unknown[]) => void) & {
  queue?: unknown[][];
  push?: Pixel;
  loaded?: boolean;
  version?: string;
  callMethod?: (...args: unknown[]) => void;
};
declare global {
  interface Window {
    fbq?: Pixel;
    _fbq?: Pixel;
  }
}
let pixelLoad: Promise<boolean> | undefined;
const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

// The streaming form unloads this document. Give a new FanIntent time to leave
// the Pixel queue, but never make opening the song depend on a third party.
function waitForFanIntent() {
  const ready = pixelLoad ?? Promise.resolve(true);
  return Promise.race([
    ready.then((loaded) => (loaded ? delay(120) : undefined)),
    delay(600),
  ]);
}
const stamp = (value: number) => {
  const n = Number.isFinite(value) ? value : 0;
  return `${Math.floor(n / 60)}:${Math.floor(n % 60)
    .toString()
    .padStart(2, "0")}`;
};
export function Funnel({
  song,
  ask,
  trackingToken,
}: {
  song: PublicSong;
  ask?: Ask;
  trackingToken?: string;
}) {
  const existingPlayer = usePlayer();
  const [boot, setBoot] = useState<Boot | null>(null);
  const [platform, setPlatform] = useState<Platform | null>(null);
  const selected = useRef<HTMLButtonElement | null>(null);
  const [email, setEmail] = useState("");
  const [originalArt, setOriginalArt] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(30);
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState("+1");
  const [marketing, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [privacy, setPrivacy] = useState(false);
  const [analyticsChoice, setAnalyticsChoice] = useState(false);
  const [metaChoice, setMetaChoice] = useState(false);
  const ready = Boolean(boot);
  const question = !trackingToken && !boot?.answer ? boot?.question : null;
  const emailGate =
    !trackingToken && boot?.emailRequired && !boot.emailSubmitted;
  const updatesOnly = boot?.phoneStep === "updates";
  const captureOnly = boot?.phoneStep === "capture";
  const phoneGate =
    !trackingToken &&
    boot &&
    !boot.phone &&
    boot.phoneStep !== "off" &&
    (captureOnly || updatesOnly || boot.smsAvailable);
  const step = question
    ? "question"
    : emailGate
      ? "email"
      : phoneGate
        ? "phone"
        : null;
  const destination = platform && service[platform];
  const audio = useRef<HTMLAudioElement>(null);
  const epoch = useRef("");
  const seq = useRef(0);
  const lastBeat = useRef(0);
  const seen = useRef(new Set<string>());
  const bootRef = useRef<Boot | null>(null);
  const sendPixel = useCallback(
    (events: PublicEvent[], state = bootRef.current) => {
      // Personal /t/ links stay server-side: the Pixel would report their URL to Meta.
      if (!state?.consent.meta || state.mock || !state.pixel || trackingToken)
        return;
      if (!window.fbq) {
        const fbq: Pixel = function (...args: unknown[]) {
          if (fbq.callMethod) fbq.callMethod(...args);
          else fbq.queue?.push(args);
        };
        fbq.queue = [];
        fbq.push = fbq;
        fbq.loaded = true;
        fbq.version = "2.0";
        window.fbq = fbq;
        window._fbq = fbq;
        const script = document.createElement("script");
        script.async = true;
        script.src = "https://connect.facebook.net/en_US/fbevents.js";
        pixelLoad = new Promise((resolve) => {
          script.onload = () => resolve(true);
          script.onerror = () => resolve(false);
        });
        document.head.appendChild(script);
        fbq("consent", "grant");
        // Send only the events chosen here, not automatic button and page capture.
        fbq("set", "autoConfig", false, state.pixel);
        fbq("init", state.pixel);
      }
      window.fbq("consent", "grant");
      let fanIntent = false;
      for (const e of events)
        if (!seen.current.has(e.id) && state.forwardEvents.includes(e.name)) {
          seen.current.add(e.id);
          window.fbq(
            e.name === "PageView" ? "track" : "trackCustom",
            e.name,
            e.data,
            { eventID: e.id },
          );
          if (e.name === "FanIntent") fanIntent = true;
        }
      if (fanIntent) return waitForFanIntent();
    },
    [trackingToken],
  );
  const api = useCallback(
    async (action: string, data: Record<string, unknown> = {}) => {
      const res = await fetch("/api/discovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, songId: song.id, ask, ...data }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error ?? "Please try again.");
      // Open and consent use the preferences returned by that request.
      if (action !== "consent" && action !== "open") {
        try {
          await sendPixel(result.events ?? []);
        } catch {
          // Measurement failures must not block a saved response or redirect.
        }
      }
      return result;
    },
    [song.id, ask, sendPixel],
  );
  useEffect(() => {
    let live = true;
    api("open", {
      slug: song.slug,
      params: Object.fromEntries(new URLSearchParams(location.search)),
    })
      .then((result) => {
        if (!live) return;
        bootRef.current = result;
        setBoot(result);
        sendPixel(result.events, result);
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [song.slug, api, sendPixel]);
  useEffect(() => {
    if (ready && trackingToken)
      api("visit", { token: trackingToken }).catch(() => {});
  }, [ready, boot?.consent.analytics, trackingToken, api]); // visits deduplicate server-side
  useEffect(() => {
    if (platform && step === "phone") api("phoneShown").catch(() => {});
  }, [step, platform, boot?.consent.analytics, api]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) audio.current?.pause();
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  const beat = async (force = false, ending = false) => {
    const el = audio.current;
    if (!el || !boot || !epoch.current) return;
    if (!force && performance.now() - lastBeat.current < 950) return;
    lastBeat.current = performance.now();
    try {
      await api("playback", {
        epoch: epoch.current,
        seq: seq.current++,
        position: el.currentTime,
        duration: Number.isFinite(el.duration) ? el.duration : 0,
        audible: !el.muted && el.volume > 0 && !document.hidden,
        playing: ending || !el.paused,
      });
    } catch {
      /* Playback continues during temporary analytics failures. */
    }
  };
  const play = async () => {
    const el = audio.current;
    if (!el) return;
    setPreviewError("");
    if (!el.paused) {
      el.pause();
      void beat(true);
      return;
    }
    if (!epoch.current || el.ended) {
      epoch.current = crypto.randomUUID();
      seq.current = 0;
      if (el.ended) el.currentTime = 0;
    }
    try {
      if (existingPlayer.isPlaying) existingPlayer.togglePlayPause();
      await el.play();
      void beat(true);
    } catch {
      setPreviewError("Couldn’t play the preview. Try again.");
    }
  };
  const openService = () => {
    audio.current?.pause();
    setError("");
    // Submit the chosen platform through the native 303 redirect, including after a gate.
    selected.current?.form?.requestSubmit(selected.current);
    setPlatform(null);
  };
  const submitGate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!boot || busy) return;
    setBusy(true);
    setError("");
    try {
      if (question) {
        await api("feedback", { answer, text: feedback });
        setBoot({ ...boot, answer });
        if (phoneGate || emailGate) return;
      } else if (emailGate) {
        await api("email", { email });
        setBoot({ ...boot, emailSubmitted: true });
        setEmail("");
      } else if (phoneGate) {
        const website = new FormData(event.currentTarget).get("website");
        await api("phone", {
          phone: phone.trim().startsWith("+")
            ? phone.trim()
            : `${country}${phone}`,
          marketing: updatesOnly || (!captureOnly && marketing),
          website,
        });
        setBoot({ ...boot, phone: true });
        setPhone("");
      }
      if (platform) openService();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const savePrivacy = async (analytics: boolean, meta: boolean) => {
    setBusy(true);
    setError("");
    try {
      const params = Object.fromEntries(new URLSearchParams(location.search));
      const cookie = (name: string) =>
        document.cookie
          .split("; ")
          .find((c) => c.startsWith(`${name}=`))
          ?.slice(name.length + 1);
      const existingClick = meta ? cookie("_fbc") : undefined;
      const fbc =
        meta &&
        /^[\w-]{1,370}$/.test(params.fbclid ?? "") &&
        !existingClick?.endsWith(`.${params.fbclid}`)
          ? `fb.1.${Date.now()}.${params.fbclid}`
          : existingClick;
      const result = await api("consent", {
        analytics,
        meta,
        params,
        ...(meta ? { fbp: cookie("_fbp"), fbc } : {}),
      });
      const updated = { ...boot!, consent: result.consent };
      bootRef.current = updated;
      setBoot(updated);
      setPrivacy(false);
      if (meta) sendPixel(result.events, updated);
      else {
        window.fbq?.("consent", "revoke");
        for (const name of ["_fbp", "_fbc"])
          document.cookie = `${name}=; Max-Age=0; path=/`;
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const source = song.artwork || "/images/huntsafe-cover.jpg";
  // Both images share one cover-sized request, even for multi-megabyte uploads.
  const artwork =
    !originalArt &&
    source.startsWith(
      "https://pwstrmgpjqxypiwzmnzm.supabase.co/storage/v1/object/public/",
    ) &&
    !source.includes("?")
      ? source.replace("/object/public/", "/render/image/public/") +
        "?width=600&quality=85"
      : source;
  const previewLabel = playing ? "Pause preview" : "Play preview";
  const rating = question && isRating(question.type);
  const contactNext = platform && (emailGate || phoneGate);
  const gate = (
    <form onSubmit={submitGate} className="song-gate" key={step}>
      {question ? (
        <>
          <h2 id="gate-title">{question.wording}</h2>
          {song.preview && platform && (
            <Button type="button" variant="quiet" onClick={play}>
              <CamoPlayPauseIcon
                className="song-glyph"
                playing={playing}
                size={20}
              />{" "}
              {previewLabel}
            </Button>
          )}
          <div
            className={rating ? "rating-grid" : "answer-grid"}
            role="group"
            aria-labelledby="gate-title"
          >
            {question.options.map((option) => (
              <Button
                key={option}
                type="button"
                variant="choice"
                data-tone={
                  rating
                    ? option
                    : question.type === "yesno"
                      ? /^yes$/i.test(option)
                        ? "5"
                        : "1"
                      : undefined
                }
                aria-pressed={answer === option}
                disabled={busy}
                onClick={() => setAnswer(option)}
              >
                {option}
              </Button>
            ))}
          </div>
          {rating && (
            <div className="rating-scale">
              <span>
                {question.type === "likelihood" ? "Unlikely" : "Not for me"}
              </span>
              <span>
                {question.type === "likelihood" ? "Very likely" : "Love it"}
              </span>
            </div>
          )}
          {song.feedback === "required" ? (
            <Field label="What stood out to you?">
              <textarea
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                maxLength={2000}
                required
                rows={2}
              />
            </Field>
          ) : (
            song.feedback !== "off" && (
              <details>
                <summary>Add a comment (optional)</summary>
                <textarea
                  aria-label="Comment"
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  maxLength={2000}
                  rows={2}
                />
              </details>
            )
          )}
          <Button
            type="submit"
            disabled={
              busy ||
              !answer ||
              (song.feedback === "required" && !feedback.trim())
            }
          >
            {busy
              ? "Saving…"
              : !platform
                ? "Submit"
                : contactNext
                  ? "Continue"
                  : `Continue to ${destination}`}
          </Button>
        </>
      ) : emailGate ? (
        <>
          <h2 id="gate-title">
            Enter your email to unlock the {destination} link
          </h2>
          <Field label="Email address">
            <input
              required
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              maxLength={254}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <p className="disclosure">
            We’ll save your email for this song. You won’t be added to a mailing
            list. <Link href="/privacy/music">Privacy</Link>
          </p>
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : `Continue to ${destination}`}
          </Button>
        </>
      ) : (
        <>
          <h2 id="gate-title">
            {updatesOnly
              ? "Want a text when Zac releases a new song?"
              : captureOnly || boot?.phoneStep === "required"
                ? `Enter your number to unlock the ${destination} link`
                : "Want a link to this song by text?"}
          </h2>
          <Field label="Mobile number">
            <div className="phone-row">
              <select
                aria-label="Country calling code"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              >
                <option value="+1">CA / US +1</option>
                <option value="+44">UK +44</option>
                <option value="+61">AU +61</option>
                <option value="+64">NZ +64</option>
                <option value="+353">IE +353</option>
                <option value="+49">DE +49</option>
                <option value="+33">FR +33</option>
                <option value="">Other</option>
              </select>
              <input
                required
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                maxLength={40}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={
                  country ? "Phone number" : "+ country code & number"
                }
                aria-label="International phone number"
              />
            </div>
          </Field>
          <input
            className="honey"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
          />
          {!captureOnly && !updatesOnly && (
            <label className="consent-check">
              <input
                type="checkbox"
                checked={marketing}
                onChange={(e) => setMarketing(e.target.checked)}
              />
              <span>{consentText}</span>
            </label>
          )}
          <p className="disclosure">
            {captureOnly
              ? "We’ll save your number for this song. This won’t sign you up for texts."
              : updatesOnly
                ? updatesDisclosure
                : disclosure}{" "}
            <Link href="/privacy/music">Privacy</Link> ·{" "}
            <Link href="/terms">Terms</Link>
          </p>
          {boot?.mock && !captureOnly && (
            <Note>Preview mode. No text will be sent.</Note>
          )}
          <Button type="submit" disabled={busy}>
            {busy
              ? "Saving…"
              : captureOnly
                ? `Continue to ${destination}`
                : updatesOnly
                  ? updatesConsent
                  : "Text me the song"}
          </Button>
          {platform && !captureOnly && boot?.phoneStep !== "required" && (
            <Button
              type="button"
              variant="quiet"
              className="skip"
              disabled={busy}
              onClick={() => openService()}
            >
              Just take me to {destination}
            </Button>
          )}
        </>
      )}
    </form>
  );
  const showGate = platform && step;
  const failure = error && (
    <p className="form-error" role="alert">
      {error}
    </p>
  );
  return (
    <main className="discovery-shell">
      <div className="song-backdrop" aria-hidden="true">
        <Image src={artwork} alt="" fill sizes="250px" unoptimized />
      </div>
      <section className="song-links">
        <div className="song-art">
          <Image
            src={artwork}
            alt={`${song.title} cover`}
            fill
            sizes="250px"
            unoptimized
            onError={() => setOriginalArt(true)}
            preload
          />
          {song.preview && (
            <>
              <Button
                variant="quiet"
                className="preview-toggle"
                onClick={play}
                disabled={!boot}
                aria-label={previewLabel}
              >
                <CamoPlayPauseIcon
                  className="song-glyph"
                  playing={playing}
                  size={68}
                />
              </Button>
              {(playing || position > 0) && (
                <div className="song-progress">
                  <span>{stamp(position)}</span>
                  <input
                    aria-label="Preview position"
                    type="range"
                    min="0"
                    max={duration}
                    step="0.1"
                    value={position}
                    onChange={(e) => {
                      if (audio.current)
                        audio.current.currentTime = Number(e.target.value);
                      setPosition(Number(e.target.value));
                    }}
                  />
                  <span>{stamp(duration)}</span>
                </div>
              )}
              <audio
                ref={audio}
                src={song.preview}
                preload="metadata"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onTimeUpdate={() => {
                  setPosition(audio.current?.currentTime ?? 0);
                  void beat();
                }}
                onEnded={() => {
                  setPlaying(false);
                  void beat(true, true);
                }}
                onDurationChange={(e) => {
                  const n = e.currentTarget.duration;
                  if (n && Number.isFinite(n)) setDuration(n);
                }}
                onError={() => setPreviewError("Preview unavailable.")}
              />
            </>
          )}
        </div>
        <h1>
          {song.artist} - {song.title}
        </h1>
        {song.demo && (
          <Note>Development example · placeholder artwork and audio</Note>
        )}
        {!showGate && previewError && <p role="status">{previewError}</p>}
        {song.platforms.length ? (
          <form
            className="platform-list"
            action="/api/discovery/stream"
            method="POST"
          >
            <input type="hidden" name="songId" value={song.id} />
            {ask && <input type="hidden" name="ask" value={ask} />}
            {trackingToken && (
              <input type="hidden" name="token" value={trackingToken} />
            )}
            {song.platforms.map((key) => (
              <Button
                key={key}
                variant="platform"
                type="submit"
                name="platform"
                value={key}
                disabled={!boot || (busy && !platform)}
                aria-label={`Play on ${service[key]}`}
                onClick={(event) => {
                  setError("");
                  if (step) {
                    event.preventDefault();
                    selected.current = event.currentTarget;
                    setPlatform(key);
                  } else audio.current?.pause();
                }}
              >
                <PlatformMark platform={key} />
                <CamoPlayPauseIcon
                  className="song-glyph"
                  playing={false}
                  size={24}
                />
              </Button>
            ))}
          </form>
        ) : (
          <>
            {question
              ? gate
              : boot?.answer && <p role="status">Thanks for listening.</p>}
            <p className="unreleased">Streaming links aren’t available yet.</p>
          </>
        )}
        {!showGate && !privacy && failure}
        {error && !boot && (
          <Button variant="quiet" onClick={() => location.reload()}>
            Try again
          </Button>
        )}
        <footer className="discovery-footer">
          <Link href="/privacy/music">Privacy</Link> |{" "}
          <Link href="/terms">Terms</Link> |
          <Button
            variant="quiet"
            disabled={!boot || busy}
            onClick={() => {
              setAnalyticsChoice(boot?.consent.analytics ?? false);
              setMetaChoice(boot?.consent.meta ?? false);
              setError("");
              setPrivacy(true);
            }}
          >
            More Options
          </Button>
        </footer>
      </section>
      {showGate && (
        <dialog
          className="song-dialog"
          aria-labelledby="gate-title"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
          onClose={() => {
            setPlatform(null);
            setError("");
          }}
        >
          <div className="destination">
            <PlatformMark platform={platform} />
            <Button
              variant="quiet"
              aria-label="Close"
              disabled={busy}
              onClick={() => {
                setPlatform(null);
                setError("");
              }}
            >
              ×
            </Button>
          </div>
          {gate}
          {previewError && question && <p role="status">{previewError}</p>}
          {failure}
        </dialog>
      )}
      {privacy && (
        <dialog
          className="song-dialog"
          aria-labelledby="privacy-title"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
          onClose={() => setPrivacy(false)}
        >
          <h2 id="privacy-title">Privacy choices</h2>
          <p>
            {boot?.privacySignal
              ? "Your browser has asked us to turn off tracking."
              : "You can change these settings at any time. Essential cookies remember your progress on this song."}
          </p>
          <label className="consent-check">
            <input
              type="checkbox"
              checked={analyticsChoice}
              disabled={boot?.privacySignal}
              onChange={(e) => {
                setAnalyticsChoice(e.target.checked);
                if (!e.target.checked) setMetaChoice(false);
              }}
            />
            <span>
              Allow Zac to measure previews, responses and link clicks on this
              site.
            </span>
          </label>
          <label className="consent-check">
            <input
              type="checkbox"
              checked={metaChoice}
              disabled={boot?.privacySignal || !analyticsChoice}
              onChange={(e) => setMetaChoice(e.target.checked)}
            />
            <span>
              Also share selected activity with Meta for ad measurement,
              including high ratings, signups and browser identifiers. Your
              email, phone number and comments stay private.
            </span>
          </label>
          <Button
            disabled={busy || boot?.privacySignal}
            onClick={() => void savePrivacy(analyticsChoice, metaChoice)}
          >
            Save my choices
          </Button>
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() => void savePrivacy(false, false)}
          >
            Turn optional tracking off
          </Button>
          <Button
            variant="quiet"
            disabled={busy}
            onClick={() => setPrivacy(false)}
          >
            Close
          </Button>
          <Button
            variant="quiet"
            disabled={busy}
            onClick={async () => {
              if (
                confirm(
                  "Delete this browser’s song history? For contact subscription deletion, use the privacy contact.",
                )
              ) {
                try {
                  await api("delete");
                  location.reload();
                } catch (e) {
                  setError((e as Error).message);
                }
              }
            }}
          >
            Delete this browser’s song history
          </Button>
          {failure}
        </dialog>
      )}
    </main>
  );
}
