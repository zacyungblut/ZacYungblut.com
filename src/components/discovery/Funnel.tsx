"use client";
import Image from "next/image";
import { usePlayer } from "@/lib/player-context";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Song, Preferences } from "@/lib/discovery/model";
import {
  consentText,
  disclosure,
  type Arm,
  type Question,
} from "@/lib/discovery/public";
import { CamoPlayPauseIcon } from "@/components/icons";
import { Button, Field, Note, PlatformMark } from "./ui";
import "./discovery.css";

type PublicEvent = { id: string; name: string; data: Record<string, unknown> };
type Boot = {
  question: Question | null;
  phoneStep: Arm["phone"];
  answer?: string;
  seconds: number;
  consent: Preferences;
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
const stamp = (value: number) => {
  const n = Number.isFinite(value) ? value : 0;
  return `${Math.floor(n / 60)}:${Math.floor(n % 60)
    .toString()
    .padStart(2, "0")}`;
};
export function Funnel({
  song,
  trackingToken,
}: {
  song: Song;
  trackingToken?: string;
}) {
  const existingPlayer = usePlayer();
  const [boot, setBoot] = useState<Boot | null>(null);
  const [step, setStep] = useState<"listen" | "question" | "phone" | "links">(
    trackingToken ? "links" : "listen",
  );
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
  const [notice, setNotice] = useState("");
  const [privacy, setPrivacy] = useState(false);
  const [analyticsChoice, setAnalyticsChoice] = useState(false);
  const [metaChoice, setMetaChoice] = useState(false);
  const ready = Boolean(boot);
  const story = useRef<HTMLElement>(null);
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
        document.head.appendChild(script);
        fbq("consent", "grant");
        // Send only the events chosen here, not automatic button and page capture.
        fbq("set", "autoConfig", false, state.pixel);
        fbq("init", state.pixel);
      }
      window.fbq("consent", "grant");
      for (const e of events)
        if (!seen.current.has(e.id) && state.forwardEvents.includes(e.name)) {
          seen.current.add(e.id);
          window.fbq(
            e.name === "PageView" ? "track" : "trackCustom",
            e.name,
            e.data,
            { eventID: e.id },
          );
        }
    },
    [trackingToken],
  );
  const api = useCallback(
    async (action: string, data: Record<string, unknown> = {}) => {
      const res = await fetch("/api/discovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, songId: song.id, ...data }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error ?? "Please try again.");
      if (action !== "consent") sendPixel(result.events ?? []);
      return result;
    },
    [song.id, sendPixel],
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
        setAnswer(
          result.question?.options.includes(result.answer) ? result.answer : "",
        );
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
    if (step !== "listen" && !trackingToken) {
      const heading = story.current?.querySelector("h2");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus({ preventScroll: true });
      story.current?.scrollIntoView({
        block: "start",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    }
  }, [step, trackingToken]);
  useEffect(() => {
    if (!privacy) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPrivacy(false);
      if (e.key !== "Tab") return;
      const nodes = [
        ...document.querySelectorAll<HTMLElement>(
          ".privacy-dialog button:not(:disabled), .privacy-dialog input:not(:disabled), .privacy-dialog a",
        ),
      ];
      const first = nodes[0],
        last = nodes[nodes.length - 1];
      if (
        e.shiftKey &&
        (document.activeElement === first ||
          document.activeElement?.id === "privacy-title")
      ) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [privacy]);
  useEffect(() => {
    if (ready && step === "phone") api("phoneShown").catch(() => {});
  }, [step, ready, boot?.consent.analytics, api]);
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
    setError("");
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
      setError(
        "The preview couldn't start. Try again, or continue to the song links.",
      );
    }
  };
  const restart = () => {
    const el = audio.current;
    if (!el) return;
    el.pause();
    el.currentTime = 0;
    epoch.current = "";
    setPosition(0);
    void play();
  };
  const showPhone = boot?.smsAvailable && boot.phoneStep !== "off";
  const continueFromListen = () => {
    audio.current?.pause();
    setError("");
    setStep(boot?.question ? "question" : showPhone ? "phone" : "links");
  };
  const submitAnswer = async () => {
    setBusy(true);
    setError("");
    try {
      await api("feedback", { answer, text: feedback });
      setStep(showPhone ? "phone" : "links");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submitPhone = async (form: React.FormEvent<HTMLFormElement>) => {
    form.preventDefault();
    setBusy(true);
    setError("");
    const website = new FormData(form.currentTarget).get("website");
    try {
      const result = await api("phone", {
        phone: phone.startsWith("+") ? phone : `${country}${phone}`,
        marketing,
        website,
      });
      setNotice(
        result.status === "failed" || result.status === "blocked"
          ? "The text couldn't be sent. You can listen below."
          : boot?.mock
            ? "Development mode · text simulated. No message was sent."
            : "Your text is queued. You can also listen right here.",
      );
      setStep("links");
    } catch (e) {
      setError((e as Error).message);
      setNotice("Text not sent. The music is still here for you.");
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
      const fbc =
        cookie("_fbc") ||
        (typeof params.fbclid === "string" && /^[\w-]+$/.test(params.fbclid)
          ? `fb.1.${Date.now()}.${params.fbclid}`
          : undefined);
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
  const question = boot?.question;
  const stepNumber =
    step === "listen"
      ? "01"
      : step === "question"
        ? "02"
        : step === "phone"
          ? boot?.question
            ? "03"
            : "02"
          : "∞";
  return (
    <main className="discovery-shell">
      <header className="discovery-mast">
        <a href="https://zacyungblut.com" aria-label="Zac Yungblut home">
          ZAC YUNGBLUT<span>INDEPENDENT MUSIC · CANADA</span>
        </a>
        <span className="field-note">
          <i /> A SONG, JUST FOR A MOMENT.
        </span>
      </header>
      <div className="discovery-grid">
        <section
          className="record-side"
          aria-label={`${song.title} artwork and preview`}
        >
          <div className="mobile-release-title">
            <p className="eyebrow">A SONG BY ZAC YUNGBLUT</p>
            <h1>
              {song.title}
              <span>.</span>
            </h1>
          </div>
          <div className="record-art">
            {/* Existing first-party album art; no third-party image request. */}
            <Image
              src={song.artwork || "/images/huntsafe-cover.jpg"}
              alt={`${song.title} — ${song.demo ? "development placeholder artwork" : "cover artwork"}`}
              fill
              sizes="(max-width: 760px) 270px, (max-width: 1200px) 45vw, 530px"
              unoptimized={Boolean(
                song.artwork && !song.artwork.startsWith("/"),
              )}
              priority
            />
            <span className="record-tag">Z.Y. / FIELD RECORDINGS</span>
            <span className="record-corner">
              {song.releaseDate || "SIDE A"}
            </span>
          </div>
          <div className="player-strip">
            <button
              className="play-toggle"
              onClick={play}
              disabled={!song.preview || !boot}
              aria-label={playing ? "Pause preview" : "Play preview"}
            >
              <CamoPlayPauseIcon playing={playing} size={28} />
            </button>
            <div className="player-track">
              <div className="player-caption">
                <span>{playing ? "YOU'RE LISTENING" : "A LITTLE PREVIEW"}</span>
                <span>
                  {stamp(position)} / {stamp(duration)}
                </span>
              </div>
              <label className="sr-only" htmlFor="preview-seek">
                Preview position
              </label>
              <input
                id="preview-seek"
                className="preview-seek"
                type="range"
                min="0"
                max={duration || 30}
                step="0.1"
                value={position}
                onChange={(e) => {
                  if (audio.current)
                    audio.current.currentTime = Number(e.target.value);
                  setPosition(Number(e.target.value));
                }}
              />
            </div>
            <button
              className="replay"
              aria-label="Replay preview"
              onClick={restart}
            >
              ↺
            </button>
          </div>
          {song.preview && (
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
              onLoadedMetadata={() => {
                const n = audio.current?.duration;
                if (n && Number.isFinite(n)) setDuration(n);
              }}
              onDurationChange={() => {
                const n = audio.current?.duration;
                if (n && Number.isFinite(n)) setDuration(n);
              }}
              onError={() =>
                setError(
                  "Preview unavailable. You can still continue to the song.",
                )
              }
            />
          )}
          <div className="art-caption">
            <span>HEADPHONES RECOMMENDED</span>
            <span>NO AUTOPLAY. TAKE YOUR TIME.</span>
          </div>
          {song.demo && (
            <Note>
              Development song · existing artwork and a synthetic audio test
              tone. Replace both in the song editor. Streaming links are
              intentionally unset.
            </Note>
          )}
        </section>
        <section
          ref={story}
          data-step={step}
          className="story-side"
          aria-live="polite"
        >
          <div className="step-label">
            <span>THE FIRST LISTEN</span>
            <span>{stepNumber} / YOUR OWN PACE</span>
          </div>
          <div className="story-content" key={step}>
            {step === "listen" && (
              <>
                <p className="eyebrow">
                  {song.status === "released"
                    ? "OUT IN THE WORLD"
                    : "FROM ME TO YOU"}
                </p>
                <h1>
                  {song.title}
                  <span>.</span>
                </h1>
                <p className="song-by">A SONG BY ZAC YUNGBLUT</p>
                <div className="small-rule" />
                <h2 className="song-headline">{song.headline}</h2>
                <p className="story-copy">{song.copy}</p>
                <Button onClick={continueFromListen} disabled={!boot}>
                  I&apos;ve had a listen <span>↗</span>
                </Button>
                <p className="quiet">
                  Give it a moment. Then tell me what you think.
                </p>
              </>
            )}
            {step === "question" && question && (
              <>
                <p className="eyebrow">NO RIGHT ANSWER HERE</p>
                <h2 className="question-heading">{question.wording}</h2>
                <p className="story-copy">
                  {question.type === "predicted"
                    ? "Be honest. Think about the full song over the next week."
                    : "Be honest. You get the song either way."}
                </p>
                {song.preview && (
                  <button
                    className="text-button"
                    onClick={playing ? play : restart}
                  >
                    {playing
                      ? `Pause · ${stamp(position)} / ${stamp(duration)}`
                      : "↺ Hear it again before you answer"}
                  </button>
                )}
                {question.type === "rating" ? (
                  <>
                    <div
                      className="rating-grid"
                      role="group"
                      aria-label={`${question.wording} 1 is not for me, 10 is love it.`}
                    >
                      {question.options.map((option) => (
                        <button
                          key={option}
                          className={`answer-option ${answer === option ? "selected" : ""}`}
                          aria-pressed={answer === option}
                          onClick={() => setAnswer(option)}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                    <p className="rating-scale" aria-hidden="true">
                      <span>Not for me</span>
                      <span>Love it</span>
                    </p>
                  </>
                ) : (
                  <div
                    className="answer-grid"
                    role="group"
                    aria-label={question.wording}
                  >
                    {question.options.map((option, i) => (
                      <button
                        key={option}
                        className={`answer-option ${answer === option ? "selected" : ""}`}
                        aria-pressed={answer === option}
                        onClick={() => setAnswer(option)}
                      >
                        <span className="answer-index">0{i + 1}</span>
                        {option}
                        <span>{answer === option ? "●" : "○"}</span>
                      </button>
                    ))}
                  </div>
                )}
                {song.feedback !== "off" && (
                  <Field
                    label={
                      song.feedback === "required"
                        ? "Describe the song in a word or more"
                        : "Any thoughts on the song? (optional)"
                    }
                  >
                    <textarea
                      value={feedback}
                      onChange={(e) => setFeedback(e.target.value)}
                      maxLength={2000}
                      required={song.feedback === "required"}
                      placeholder="Favorite lyric, what it reminds you of, anything…"
                      rows={2}
                    />
                  </Field>
                )}
                <Button
                  disabled={
                    !answer ||
                    busy ||
                    (song.feedback === "required" && !feedback.trim())
                  }
                  onClick={submitAnswer}
                >
                  {busy ? "Saving…" : "Keep going"}
                  <span>↗</span>
                </Button>
              </>
            )}
            {step === "phone" && (
              <>
                <p className="eyebrow">KEEP THE SONG CLOSE</p>
                <h2 className="question-heading">
                  Want the full song sent to your phone?
                </h2>
                <p className="story-copy">
                  We&apos;ll text you{" "}
                  {song.spotify && !song.apple
                    ? "the Spotify link"
                    : song.apple && !song.spotify
                      ? "the Apple Music link"
                      : "the Spotify and Apple Music links"}
                  , along with the artist&apos;s name.
                </p>
                <form onSubmit={submitPhone}>
                  <Field label="Your phone number">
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
                        <option value="+other">Other</option>
                      </select>
                      <input
                        required
                        type="tel"
                        autoComplete="tel"
                        inputMode="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder={
                          country === "+other"
                            ? "+ country code & number"
                            : "Your number"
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
                  <label className="consent-check">
                    <input
                      type="checkbox"
                      checked={marketing}
                      onChange={(e) => setMarketing(e.target.checked)}
                    />
                    <span>{consentText}</span>
                  </label>
                  <p className="disclosure">
                    {disclosure} <a href="/privacy/music">Privacy</a> ·{" "}
                    <a href="/terms">Terms</a>
                  </p>
                  <Button type="submit" disabled={busy}>
                    {busy ? "Requesting your text…" : "Text me the song"}
                    <span>↗</span>
                  </Button>
                </form>
                {(boot?.phoneStep !== "required" ||
                  /unavailable/i.test(error)) && (
                  <button
                    className="text-button skip"
                    onClick={() => {
                      setError("");
                      setStep("links");
                    }}
                  >
                    Skip — listen now ↗
                  </button>
                )}
                <p className="quiet">Release updates are always optional.</p>
              </>
            )}
            {step === "links" && (
              <>
                <p className="eyebrow">TAKE IT WITH YOU</p>
                <h2 className="question-heading">
                  The rest of the song
                  <br />
                  <em>is yours to find.</em>
                </h2>
                <p className="story-copy">
                  {song.title} — {song.artist}
                  <br />
                  Choose where you like to listen.
                </p>
                {notice && <Note>{notice}</Note>}
                <div className="platform-list">
                  {(["spotify", "apple"] as const)
                    .filter((p) => song[p])
                    .map((platform) => (
                      <form
                        action="/api/discovery/stream"
                        method="POST"
                        key={platform}
                      >
                        <input type="hidden" name="songId" value={song.id} />
                        <input type="hidden" name="platform" value={platform} />
                        {trackingToken && (
                          <input
                            type="hidden"
                            name="token"
                            value={trackingToken}
                          />
                        )}
                        <Button
                          variant="platform"
                          type="submit"
                          disabled={!boot}
                        >
                          <PlatformMark platform={platform} />
                          <span>
                            {platform === "spotify"
                              ? "Listen on Spotify"
                              : "Listen on Apple Music"}
                          </span>
                          <span>↗</span>
                        </Button>
                      </form>
                    ))}
                </div>
                {!song.spotify && !song.apple && (
                  <Note>
                    The full song links aren&apos;t available yet. Come back
                    soon.
                    {song.demo
                      ? " Configure real destinations in Admin → Discovery."
                      : ""}
                  </Note>
                )}
                <p className="quiet">
                  Thanks for making a little room for my music.
                </p>
              </>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="story-foot">
            <span>MADE WITH FEELING.</span>
            <span className="hand-note">Thanks for being here, Zac</span>
          </div>
        </section>
      </div>
      <footer className="discovery-footer">
        <span>© {new Date().getFullYear()} ZAC YUNGBLUT</span>
        <div>
          <a href="/privacy/music">Privacy</a>
          <a href="/terms">Terms</a>
          <button
            onClick={() => {
              setAnalyticsChoice(boot?.consent.analytics ?? false);
              setMetaChoice(boot?.consent.meta ?? false);
              setPrivacy(true);
            }}
          >
            Privacy choices
          </button>
        </div>
        <span>LISTEN CLOSE. FEEL SOMETHING.</span>
      </footer>
      {boot &&
        !privacy &&
        !boot.consent.analytics &&
        boot.consent.version === "tracking-1" &&
        !sessionStorage.getItem("musicPrivacyDismissed") && (
          <aside className="privacy-nudge">
            <p>
              A little privacy, by default. Optional measurement helps me learn
              which songs connect.
            </p>
            <button onClick={() => setPrivacy(true)}>Choose preferences</button>
            <button
              onClick={() => {
                sessionStorage.setItem("musicPrivacyDismissed", "1");
                void savePrivacy(false, false);
              }}
            >
              Keep optional tracking off
            </button>
          </aside>
        )}
      {privacy && (
        <div className="privacy-overlay">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="privacy-title"
            className="privacy-dialog"
          >
            <h2 id="privacy-title" tabIndex={-1} ref={(el) => el?.focus()}>
              Your listening. Your choice.
            </h2>
            <p>
              Essential cookies keep the song flow and experiment assignment
              working. These optional choices are off until you enable them.
            </p>
            <label className="consent-check">
              <input
                type="checkbox"
                checked={analyticsChoice}
                onChange={(e) => {
                  setAnalyticsChoice(e.target.checked);
                  if (!e.target.checked) setMetaChoice(false);
                }}
              />
              <span>
                Help Zac understand listening and link engagement with
                first-party analytics.
              </span>
            </label>
            <label className="consent-check">
              <input
                type="checkbox"
                disabled={!analyticsChoice}
                checked={metaChoice}
                onChange={(e) => setMetaChoice(e.target.checked)}
              />
              <span>
                Also share selected website events with Meta for advertising
                measurement, such as a high song rating, including browser
                identifiers. No written feedback or raw phone numbers.
              </span>
            </label>
            <Button
              disabled={busy}
              onClick={() => {
                sessionStorage.setItem("musicPrivacyDismissed", "1");
                void savePrivacy(analyticsChoice, metaChoice);
              }}
            >
              Save my choices
            </Button>
            <button
              className="text-button"
              onClick={() => {
                sessionStorage.setItem("musicPrivacyDismissed", "1");
                void savePrivacy(false, false);
              }}
            >
              Turn optional tracking off
            </button>
            <button className="text-button" onClick={() => setPrivacy(false)}>
              Close
            </button>
            <button
              className="text-button"
              onClick={async () => {
                if (
                  confirm(
                    "Delete this browser's song history? For a contact-data deletion request, use the privacy contact.",
                  )
                ) {
                  await api("delete");
                  location.reload();
                }
              }}
            >
              Delete this browser&apos;s song history
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
