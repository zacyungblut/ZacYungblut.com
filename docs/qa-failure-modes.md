# Verification scope

The supplied build brief explicitly requests tests. The following failure modes require deterministic service-level checks in addition to Helium workflow QA:

- Unauthorized admin access and replayed/expired/tampered authentication cookies.
- Duplicate concurrent event, qualification and SMS claims; unknown send outcomes replaying real messages.
- Seeking, buffering, pausing, muted playback and duplicate telemetry inventing listening time.
- Assignment changing on refresh or untrusted public parameters forcing a variant.
- A phone submission silently granting marketing consent; STOP being ignored.
- Preview scanners being counted as human button clicks or receiving recipient consent.
- Missing credentials causing a live send or Meta payload leaking freeform feedback or raw phone data.
- QualifiedFan firing without listening and an actual configured destination click.
- Broken token resolution, callback regression, consent withdrawal and deletion leaving live attribution.

All automated tests use a separate temporary file store and mock providers. Production credentials are never read by a network send in those tests. Live Twilio/Meta and target Supabase verification require the operator's actual configured environment; no migration is auto-applied.
