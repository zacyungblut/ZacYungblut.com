# Music discovery & fan acquisition

Desktop checkout: `ZacYungblut.com`; branch: `zac/music-discovery`.

## Local run

Use Node 24. `npm ci`, copy `.env.example` to `.env.local`, and `npm run dev -- --port 3018`.

- Song page: http://localhost:3018/empty-for-now
- Owner login: http://localhost:3018/admin
- Dashboard, songs, experiments, mocks: http://localhost:3018/admin/discovery
- Default local example uses the existing Hunt Safe artwork and a synthetic 30-second test tone. It is explicitly labeled as a development record and has **no streaming destinations**. Supply your own authorized preview and actual song URLs in the editor.
- The local owner password is `ADMIN_PASSWORD` in `.env.local`. Use a different one for any hosted environment.
- Mock mode writes private records to ignored `.local/discovery.json`, mode 0600. Uploads use ignored `.local/media`. Provider simulations are shown in delivery diagnostics. Mock data is not a production database and supports one local server process.
- `npm test` uses a separate temporary database, fake time and mock providers. It sends no real messages or Meta events.
- `npm run typecheck` and `npm run build` verify TypeScript and production compilation. Mock mode is forcibly disabled in production, including `next start`.

## Architecture and trust boundaries

The existing home, unreleased-song catalog, player, stats, and admin uploads are preserved. Acquisition pages use separate `discovery_*` tables, because the original `songs` schema also serves the artist's mobile app. Create or import acquisition records via the new song editor without changing the existing catalog's release semantics.

- `model.ts`: validated song/question/settings contracts, variant rules and deterministic quality scoring.
- `store.ts`: a narrow persistence adapter. Supabase uses compare-and-swap RPCs and row-level security; mock mode uses a serialized atomic file writer. Inserts are unique and claims are atomic across production instances.
- `service.ts`: server-owned assignment, session context, consent, playback, feedback, phone submission and tracking attribution.
- `events.ts`: stable server-generated event IDs and a Meta delivery outbox. Event custom data is explicitly allowlisted. Freeform feedback is private. Event IDs match browser Pixel `eventID` and server `event_id`; only selected, non-internal events with Meta measurement enabled forward. Native streaming button navigation is server-only tracking to preserve mobile deep links.
- `providers.ts`: Twilio sends and signed callback handling, safe retry rules, Meta CAPI and mock payload capture.
- `report.ts` / `analytics.ts`: acquisition-based reporting and privacy-minimized CSV export. Initial reports explicitly stop at 10,000 records/table and disclose the bound; use warehouse queries before scaling beyond this MVP reporting window.
- `Funnel.tsx`: public client bundle. Heavy admin code and Twilio remain server-only. Audio loads metadata only, starts from a user gesture, pauses in hidden tabs, and doesn't grant listening credit for seeks, muted playback or elapsed page time. Telemetry is first-party evidence, not proof of attention or downstream streaming.

Sessions are HttpOnly signed cookies. Contacts use AES-256-GCM encryption and HMAC lookup IDs derived from `DISCOVERY_SECRET`. Do not change that secret without a reviewed re-encryption/rekey procedure. Phone numbers are never placed in URLs, events or CSV. Personalized links are 256-bit random tokens with hashed lookups; recoverable copies are encrypted solely for queued delivery and authorized mock inspection. These are delivery capabilities, not login credentials. A forwarded link does not prove the recipient's identity.

Visitors can change analytics and Meta ad measurement under **More Options**. Both start enabled in the US, Canadian provinces and territories outside Quebec, and local mock mode. Other or unknown production locations start with both off. Vercel provides the country and region. Saved choices persist. Global Privacy Control and Do Not Track override both settings. Automatic defaults are distinct from a saved decision and never create an explicit consent record. Essential session/experiment/funnel state is retained for operation. Meta has a separate choice; withdrawal stops pending and future forwarding. Prior advertising events cannot be recalled by this application. No raw phone matching is sent to Meta. `fbp`/`fbc` are captured only with Meta measurement enabled. Nothing reads Spotify private listening data.

## Configure Supabase

Review and apply `supabase/migrations/202610300001_music_discovery.sql` explicitly to the intended project using your normal deployment process. The agent does not apply it to a hosted database. It creates isolated relational tables, uniqueness constraints, generated lookup columns, foreign keys, GIN/time indexes, service-role-only RLS, atomic CAS/rate-limit RPCs and a 12 MB media bucket restricted to listed image/audio MIME types. No anonymous database policies or public writes are added.

Set server-only `SUPABASE_URL`, `SUPABASE_ANON_KEY` (existing public catalog), and `SUPABASE_SERVICE_ROLE_KEY`. The service key never enters the browser bundle. The initial production discovery catalog is empty: create real songs in the admin before directing traffic. Existing song media can be reused via URL fields; use an authorized 20–45 second preview rather than scraping a streaming service.

The secured cron calls `discovery_retention()` as part of its run. Default policy: remove inactive sessions after 180 days, with dependent events, feedback, links and messages (contact subscription and suppression evidence is retained independently); remove non-subscribed/non-suppressed inactive contacts after 180 days; retain subscriber and suppression records pending a reviewed operator retention/deletion policy. Browser-history deletion is self-serve. Verified contact unsubscribe/deletion controls are owner-only. Review consent retention with counsel before launch.

## Configure Twilio

1. Use a registered and approved Messaging Service appropriate to your actual sender, countries and traffic. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID`.
2. Configure inbound messages at `https://spotify.zacyungblut.com/api/discovery/webhooks/twilio` (POST). Status callbacks are passed with each send, including the internal message ID query parameter. Signature verification uses the exact configured public origin, path, full query string and all form parameters through the Twilio SDK. Ensure the canonical URL matches `PUBLIC_SITE_URL` exactly.
3. Enable Messaging Service Advanced Opt-Out, including STOP and HELP responses, with the correct artist/support details. The application additionally records STOP suppression. A stopped number cannot be silently resubscribed by a web checkbox; the operator must use a reviewed opt-in process.
4. Review sender identification, support contact, consent text, terms, privacy, CASL and applicable US messaging obligations for the actual program. Generated legal pages are marked drafts.
5. Enable `SMS_SENDING_ENABLED=true` only after completing sandbox checks. A one-time request never grants recurring marketing permission. The app does not provide a bulk campaign sender.

Only explicit HTTP 429 rejections retry automatically, at most three attempts. Timeouts, process crashes and ambiguous provider errors are held as unknown, with **no blind resend**. Reconcile those against Twilio before changing state. Status callbacks are signature/account validated and do not regress a terminal delivered status. Optional-phone users proceed immediately while delivery runs after the response; provider failures leave music accessible.

## Configure Meta

For browser-only tracking, set `META_PIXEL_ID` and `META_PIXEL_ENABLED=true` on production. Keep `META_FORWARDING_ENABLED` off until the Conversions API is ready. Browser events respect measurement preferences and the event allowlist. Server-only events such as streaming redirects stay in the database. The delivery queue in admin covers server events only. To turn off all forwarding, disable both flags.

Use one Pixel/dataset for every song and variant. Set the same `META_PIXEL_ID` for browser Pixel and CAPI, `META_CAPI_ACCESS_TOKEN` server-side and an explicitly supported `META_GRAPH_VERSION` (for example the version selected by your integration in Events Manager). Enter `META_TEST_EVENT_CODE` for Events Manager diagnostics. `META_FORWARDING_ENABLED=true` still requires the visitor's separate Meta choice and the admin event allowlist. Remove the test code only after inspecting diagnostics.

No non-purchase value/currency optimization is enabled. Common qualification defaults to ≥20 actual preview seconds plus a configured streaming destination click, once per visitor/song acquisition. Scored mode is optional, deterministic and unvalidated; it still requires a streaming click. Off mode prevents QualifiedFan forwarding. The same optimization event applies across variants. Future value extensions can be added to the explicit payload allowlist after validation.

Meta delivery retries retain the original ID, timestamp and event name, with a six-day cutoff and a four-attempt cap. Freeform feedback, raw phone data, URL tokens, and arbitrary event parameters are excluded. [Meta's deduplication reference](https://developers.facebook.com/docs/marketing-api/conversions-api/deduplicate-pixel-and-server-events) and [Twilio webhook validation](https://www.twilio.com/docs/usage/webhooks/webhooks-security) document the provider contracts used here.

### Ad links and FanIntent

Use a separate destination for each prompt. Admin → Discovery → Song pages → Ad links by prompt lists the full URLs. Keep the campaign, ad set and ad parameters in the Ads Manager URL parameters field. When adding parameters by hand, append them with `&`. Until the song editor has a service URL for `where-i-want-u`, its two buttons open Zac’s artist pages.

| Destination example | After choosing a streaming service | Positive event |
| --- | --- | --- |
| `/where-i-want-u?ask=fan` | Rate likelihood of becoming a fan from 1 to 5 | HighRating and FanIntent at 4+ by default |
| `/where-i-want-u?ask=rate` | Rate the song from 1 to 5 | HighRating and FanIntent at 4+ by default |
| `/where-i-want-u?ask=more` | Yes or Not yet to more music | WantsMoreMusic and FanIntent on Yes |
| `/where-i-want-u?ask=updates` | Optional release text signup, with a direct skip | PhoneSubmitted, SMSMarketingSubscribed and FanIntent on opt-in |
| `/where-i-want-u?ask=phone` | Valid phone number required, no texts | PhoneSubmitted |
| `/where-i-want-u?ask=email` | Email address required, no mailing list | EmailSubmitted |
| `/where-i-want-u?ask=none` | Direct handoff | StreamingLinkClicked only for the handoff |

Each public preset overrides the default steps for that link. Unrecognized or missing values use the normal assignment. These are public marketing flows, so someone can choose the direct URL. The server validates answers and contact steps against the requested scenario. The streaming URL stays server-side until the redirect. The browser remembers completed steps by question type for that song. A personal text link goes directly to the services.

Use **FanIntent** as the website custom conversion for explicit interest. Confirm the event in Meta Test Events with a consenting non-admin browser before selecting that conversion for ad delivery. It fires once per browser and song across all prompts. High ratings, a positive response about becoming a fan or hearing more music, and explicit release opt-ins qualify. Entering contact details just to unlock a link does not. Keep PhoneSubmitted and EmailSubmitted as separate optimization options. The admin event allowlist still controls delivery. Existing customized lists may require adding FanIntent. SMSMarketingSubscribed is available separately by adding it to the list.

The dashboard groups acquisitions by their first prompt and excludes those overrides from the default experiment comparison. Conversion payloads carry the prompt used at submission in `ask`. Campaign attribution in the acquisition report follows the original acquisition. A public prompt cannot force QA, change the threshold, enable tracking, or pick a redirect URL.

The Meta custom conversion `FanIntent` (ID `29935160856141044`) matches `fan_signal` exactly equal to `FanIntent` on Zac’s Pixel. The “All URL traffic” source is filtered by this event parameter. Never add it to a landing page view or read it from the URL. Only the server-qualified event includes this matching parameter in the browser and server payloads. The browser briefly waits for Pixel dispatch before the streaming redirect, with a 600 ms limit. A queued browser event does not establish receipt by Meta. Check the event and conversion status in Events Manager before optimizing a campaign.

Email unlocks store encrypted addresses on the acquisition and are removed with browser history. Phone unlocks use encrypted contacts. Neither grants marketing permission. Submitting **Sign me up for release texts** records permission for future announcements without sending a song text. Skipping leaves the number unsubmitted, even if the field is filled. No automatic release broadcasts are implemented.

### Rating → HighRating

Set a song's question type to **1–5 song rating**. Visitors can replay the preview on the rating step, and everyone gets the streaming links whatever they score. A rating at or above **High rating threshold** (Admin → Discovery → settings, default 4) emits `HighRating` once per visitor/song through the Pixel and CAPI with the same event ID. The event includes the rating and the threshold in force; written feedback is never sent. Changing this threshold affects only future `HighRating` events. `FanIntent` always uses 4 or 5 for both rating prompts. Previously saved songs use the five-point options on load. Historical scores retain their original scale in CSV exports and are converted proportionally for the dashboard average. `QualifiedFan` stays separate and still ignores ratings in common mode.

As with every event, `HighRating` requires Meta measurement to be enabled when the visitor rates. A rating given first is stored but is not sent retroactively. To optimize ads for it, create a custom conversion on the `HighRating` event in Events Manager once test events arrive. Use the destination URL and URL parameters shown for each song in the admin; measured visits then report by campaign, ad set and ad.

The Pixel loads only on public song pages: never for internal QA, never on personal `/t/` links, and with automatic button/page capture turned off. CAPI sends the browser user agent, which Meta requires for website events. It is stored only while the Meta choice is on.

## Experiments and reporting

Each variant's question (song's own, 1–5 rating, expected listens, wants more music, open to being a fan, none) and contact step (required or optional song text, phone, optional release signup, email or off) are set in the admin. The defaults below match the original brief. A visitor keeps the setup they were first assigned. Written feedback is optional, required or off per song. Email and phone capture work independently of text delivery. One-time song texts are off for new songs and also need `SMS_SENDING_ENABLED`.

Default B: required song question, optional phone. Active experiment defaults to 25% each A/B/C/D. Saving settings creates a version; previous visitor/song assignments persist. The owner can force an internal QA variant through a server action. Public prompts leave the underlying assignment intact. Internal traffic never forwards to Meta and is excluded from reports by default.

Phone and explicit marketing subscription metrics are distinct. Phone form conversion has its own exposure denominator. Streaming buttons mean website clicks, never verified streams. Answer cohorts, preview-completion cohorts, creative intent, returning release engagement, campaign/date/variant/platform filters and CSV export are available. Per-variant spend is visibly estimated by traffic share. Mixed currencies are not combined. Do not interpret allocated spend as Meta's separately invoiced variant spend.

## Vercel deployment: spotify.zacyungblut.com

1. Deploy this branch using the existing Next.js Vercel project (Node 24). Build: `npm run build`; install: `npm ci`. Preview and production must use separate databases/credentials. Do not enable live sending or forwarding on preview deployments.
2. Apply the reviewed additive SQL migration in the correct Supabase project. Configure real server environment variables. Set `DISCOVERY_MODE=live`, a long owner password and a cryptographically random `DISCOVERY_SECRET` and `CRON_SECRET`.
3. Attach `spotify.zacyungblut.com` to the project and apply the DNS records Vercel displays. Set `PUBLIC_SITE_URL=https://spotify.zacyungblut.com`. The root of that host, and any path without a published song, still redirects to the Spotify artist page. The main artist homepage remains intact.
4. Enable the protected `/api/discovery/cron` schedule, set to daily because Vercel's Hobby plan rejects anything more frequent. Deliveries already run after each visitor request; the schedule covers retries and retention. For faster retries, use a paid plan or call it from an external scheduler with `Authorization: Bearer <CRON_SECRET>`. Preserve the existing fan-stats cron. The protected cron also runs the bounded retention policy; review its cadence for your volume.
5. Log in at `/admin`, create real song records, upload authorized previews/artwork and configure genuine destination URLs. Test each internal variant, optional consent and provider diagnostics. Review legal draft pages and confirm monitored support details before launching.
6. Verify a real Twilio sandbox send/status/STOP and Meta Events Manager test event with consent. Those external checks cannot be verified without credentials. Then enable live flags and remove test codes deliberately.
7. Direct ads to the actual song slug with permitted campaign/ad/adset UTM parameters. Disable any ad account URL rule that still redirects straight to Spotify.

No deployment, DNS change, database application, real message or production conversion is performed by the local implementation.
