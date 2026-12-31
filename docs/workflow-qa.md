# Music discovery QA record

## Automated checks

`npm test` uses isolated temporary mock records and an embedded PostgreSQL runtime. The checks cover variant rules and persistence, all four complete server flows, missing song/destinations, audible playback thresholds, seeking/pausing/replay/completion, feedback, phone validation, independent marketing consent, duplicate/concurrent SMS reservations, failure and delivery state handling, tracking tokens and preview bots, both streaming destinations, deterministic and deduplicated QualifiedFan, cross-release engagement, Meta payload IDs/allowlists/withdrawal, signed owner sessions, missing configuration, privacy deletion, CSV formula defense, signed/unsigned Twilio callbacks including future parameters, RLS, foreign keys, uniqueness, rate limits and unknown-send holds.

`npm run typecheck` and `npm run build` pass. Dependency audit after upgrading the existing Next.js version reports zero vulnerabilities.

Rating coverage: threshold boundary and reconfiguration, one HighRating per visitor/song, consent, payload privacy, low raters keeping access, feedback modes, variant setup and upgrade of older settings.

## Helium workflow pass

Checked locally at `http://localhost:3018` using Helium with an iPhone 16 emulation (393 × 852):

- The initial page shows the song identity and a large deliberate-play control; no autoplay.
- Preview plays to the 30-second end; seek/replay controls are available.
- Continue opens the listening-intent question and scrolls/focuses its section.
- Selecting 6–10 listens enables Continue; optional written feedback submits.
- The phone form has international validation, a separate **unchecked** marketing checkbox and the B-variant skip control.
- A fictional local phone submission without marketing consent shows the simulated-send state and the destination step.
- Unconfigured streaming destinations are hidden; development assets are explicitly labeled.
- Authenticated Variant A accepts “0 times,” keeps marketing unchecked, and correctly omits the optional-phone skip control.
- The owner password gate signs in; the protected dashboard, song editor, upload controls and authenticated QA variant controls render.

Direct HTTP checks confirmed: unknown slug 404, anonymous CSV export 401, unsigned Twilio webhook 403, and cross-origin mutation rejection.

## Launch checks still required

No hosted database migration, DNS update, real SMS or production conversion was performed. Review/apply the migration in a non-production Supabase project, then verify actual storage uploads and provider behavior with approved credentials. Use Events Manager test events to inspect browser/server deduplication. Verify Twilio delivery, Advanced Opt-Out and HELP for the actual registered sender. Review draft legal copy and monitored support contact. Verify on a physical iPhone/Android device and in Instagram/Facebook browsers; desktop emulation cannot establish those platform behaviors.

The user additionally requested the previously used design tool. Its name/connection is still pending; no substitute integration is represented as having been used.
