import { redirect } from "next/navigation";
import dayjs from "dayjs";
import { isAdminAuthed } from "@/lib/admin-auth";
import { list, read } from "@/lib/discovery/store";
import { settings } from "@/lib/discovery/events";
import { mockMode, decrypt, siteUrl } from "@/lib/discovery/config";
import { report } from "@/lib/discovery/report";
import { percent, summarize, variantReport } from "@/lib/discovery/analytics";
import { variants } from "@/lib/discovery/model";
import {
  armQuestions,
  phoneSteps,
  questionLabels,
  type Arm,
} from "@/lib/discovery/public";
import { SongEditor } from "@/components/discovery/SongEditor";
import { Button, Field, Note } from "@/components/discovery/ui";
import {
  addSpend,
  saveSettings,
  qaVariant,
  importSpend,
  flushQueue,
  unsubscribeContact,
  deleteContact,
  mockCallback,
} from "./actions";
import "@/components/discovery/discovery.css";
export const dynamic = "force-dynamic";
const questionName = (q: Arm["question"]) =>
  q === "song"
    ? "Song's own question"
    : q === "none"
      ? "No question"
      : questionLabels[q];
// Meta fills in the {{…}} values when someone clicks the ad.
const adParameters =
  "utm_source={{site_source_name}}&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_content={{ad.name}}&campaign_id={{campaign.id}}&adset_id={{adset.id}}&ad_id={{ad.id}}";
export default async function DiscoveryAdmin({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  if (!(await isAdminAuthed())) redirect("/admin");
  const params = await searchParams;
  const [songs, config, data, deliveries, feedback, allSMS] = await Promise.all(
    [
      list("songs"),
      settings(),
      report(params),
      list("deliveries"),
      list("feedback"),
      list("sms"),
    ],
  );
  const totals = summarize(data.acquisitions, data.events, data.sms);
  const comparison = variantReport(data.acquisitions, data.events, data.sms);
  const currencies = [...new Set(data.spend.map((s) => s.currency))];
  const spendScopeMatches = ![
    "song",
    "variant",
    "adset",
    "ad",
    "creative",
    "source",
    "platform",
    "version",
  ].some((key) => params[key]);
  const money =
    currencies.length === 1 && spendScopeMatches
      ? data.spend.reduce((s, v) => s + v.amount, 0)
      : null;
  const unit = currencies[0];
  const cost = (n: number) =>
    money !== null && n ? `${unit} ${(money / n).toFixed(2)}` : "—";
  const cohorts = [
    ...new Map(
      data.acquisitions
        .filter((a) => a.answer)
        .map((a) => [
          `${a.questionType}:${a.answer}`,
          { type: a.questionType, answer: a.answer! },
        ]),
    ).values(),
  ];
  const songRows = await Promise.all(
    songs.map(async (s) => ({
      song: s,
      revision: (await read("songs", s.id))!.revision,
    })),
  );
  return (
    <main className="d-admin">
      <header>
        <div>
          <p className="eyebrow">ZAC YUNGBLUT / FIELD NOTES</p>
          <h1>The people behind the plays.</h1>
        </div>
        <a href="/admin">Catalog & sign out ↗</a>
      </header>
      {params.error && (
        <p role="alert" className="form-error">
          {params.error.slice(0, 300)}
        </p>
      )}
      {params.saved && <Note>Experiment settings saved.</Note>}
      <Note>
        {mockMode()
          ? "DEVELOPMENT MOCK MODE · Messages and Meta conversions are simulated locally."
          : "Live integration mode · Provider forwarding follows the server enable flags and each visitor's consent."}{" "}
        Analytics include only visitors who opted in. Internal QA is excluded
        unless selected.
      </Note>
      <p className="quiet">
        Date filters select acquisition cohorts; subsequent engagement is
        measured through today. Costs are shown only for matching campaign/date
        spend scope.
      </p>
      <form method="GET" className="filter-bar">
        {(
          [
            ["from", "Acquired from", "date"],
            ["to", "Acquired through", "date"],
            ["campaign", "Campaign ID / UTM campaign", "text"],
            ["adset", "Ad set ID", "text"],
            ["ad", "Ad ID", "text"],
            ["creative", "Creative / utm_content", "text"],
            ["source", "Acquisition source", "text"],
            ["version", "Experiment version", "number"],
          ] as const
        ).map(([name, label, type]) => (
          <Field label={label} key={name}>
            <input name={name} type={type} defaultValue={params[name]} />
          </Field>
        ))}
        <Field label="Song">
          <select name="song" defaultValue={params.song ?? ""}>
            <option value="">All songs</option>
            {songs.map((s) => (
              <option value={s.id} key={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Variant">
          <select name="variant" defaultValue={params.variant ?? ""}>
            <option value="">All</option>
            {variants.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
        <Field label="Streaming platform">
          <select name="platform" defaultValue={params.platform ?? ""}>
            <option value="">All</option>
            <option value="spotify">Spotify clickers</option>
            <option value="apple">Apple clickers</option>
          </select>
        </Field>
        <label className="consent-check">
          <input
            type="checkbox"
            name="internal"
            value="1"
            defaultChecked={params.internal === "1"}
          />
          Include internal QA
        </label>
        <Button type="submit">Apply filters</Button>
      </form>
      {data.bounded && (
        <Note>
          Reporting reached its 10,000-row read bound. Narrow the reporting
          window or use a warehouse query before drawing conclusions.
        </Note>
      )}
      <div className="kpi-grid">
        {[
          [
            "Landing page views",
            totals.pageViews,
            "Once per opted-in visitor/song/day",
          ],
          [
            "Unique visitors",
            totals.visitors,
            `${totals.n} visitor/song acquisitions`,
          ],
          ["Preview starts", totals.starts, `${totals.engaged} listened ≥20s`],
          [
            "Average meaningful preview",
            `${totals.average.toFixed(1)}s`,
            "Per preview starter",
          ],
          ["Preview completion", totals.completion, "Completed / started"],
          [
            "High ratings",
            totals.highRatings,
            `${totals.highRatingRate} of ${totals.rated} ratings · average ${totals.averageRating}`,
          ],
          [
            "Cost / high rating",
            cost(totals.highRatings),
            "Entered spend / high raters",
          ],
          [
            "Phone submissions",
            totals.phones,
            `${totals.phoneRate} per visitor/song`,
          ],
          [
            "Phone form conversion",
            totals.formRate,
            `${totals.forms} people shown the form`,
          ],
          [
            "Consented SMS subscribers",
            totals.subscribers,
            `${totals.subscriberRate} per visitor/song`,
          ],
          [
            "Cost / SMS subscriber",
            cost(totals.subscribers),
            "Entered spend / explicit subscribers",
          ],
          [
            "Spotify clicks",
            totals.spotify,
            "Website clicks, not verified streams",
          ],
          [
            "Apple Music clicks",
            totals.apple,
            "Website clicks, not verified streams",
          ],
          [
            "Cost / streaming click",
            cost(totals.spotify + totals.apple),
            "Entered spend / unique platform clicks",
          ],
          [
            "QualifiedFans",
            totals.qualified,
            `${totals.qualifiedRate} per visitor/song`,
          ],
          [
            "Cost / QualifiedFan",
            cost(totals.qualified),
            "Entered spend / deterministic event",
          ],
          ["SMS delivery rate", totals.delivery, "Delivered / accepted sends"],
          [
            "SMS link CTR",
            totals.smsCTR,
            "Unique link-associated visits / sends",
          ],
          [
            "Returning fan rate",
            totals.returnRate,
            `${totals.returning} repeat engagement events`,
          ],
          [
            "Cross-release engagement",
            totals.repeat,
            "Contacts or browsers engaging another release",
          ],
        ].map(([label, value, detail]) => (
          <div className="kpi" key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
            <small>{detail}</small>
          </div>
        ))}
      </div>
      <h2>Four ways into a song.</h2>
      <p className="quiet">
        Acquisition denominators are unique visitor/song pairs. Missing answers
        are never treated as zero. Compare each experiment version
        independently. Current qualification: {config.qualification.mode} /{" "}
        {config.qualification.seconds}s. Scoring weights are hypotheses to
        calibrate. Variant labels show the current setup; filter by experiment
        version when comparing older results.
      </p>
      <div className="admin-table">
        <table>
          <thead>
            <tr>
              {[
                "Variant",
                "Visitors / songs",
                "Intent answers (counts)",
                "High ratings / rated",
                "Preview ≥20s",
                "Phone / visitor",
                "Phone / shown form",
                "Subscribed / visitor",
                "Streaming clickers / visitor",
                "QualifiedFans / visitor",
                "ReturningFans",
                "Allocated spend (estimate)",
                "Cost / QF (estimate)",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {comparison.map((r) => (
              <tr key={r.variant}>
                <td>
                  {r.variant} ·{" "}
                  {questionName(config.arms[r.variant].question)}, phone{" "}
                  {config.arms[r.variant].phone}
                </td>
                <td>{r.n}</td>
                <td>
                  {[

                        ...new Set(
                          data.acquisitions
                            .filter((a) => a.variant === r.variant && a.answer)
                            .map((a) => a.answer!),
                        ),
                      ]
                        .map(
                          (answer) =>
                            `${answer}: ${data.acquisitions.filter((a) => a.variant === r.variant && a.answer === answer).length}`,
                        )
                        .join(" · ") || "No responses"}
                </td>
                <td>
                  {r.rated
                    ? `${r.highRatings} / ${r.rated} · ${r.highRatingRate}`
                    : "—"}
                </td>
                <td>
                  {r.engaged} / {r.n}
                </td>
                <td>
                  {r.phones} / {r.n} · {r.phoneRate}
                </td>
                <td>
                  {r.phones} / {r.forms} · {r.formRate}
                </td>
                <td>
                  {r.subscribers} / {r.n} · {r.subscriberRate}
                </td>
                <td>
                  {r.clickPeople} / {r.n} · {r.clickRate}
                </td>
                <td>
                  {r.qualified} / {r.n} · {r.qualifiedRate}
                </td>
                <td>{r.returning}</td>
                <td>
                  {money !== null && totals.n
                    ? `${unit} ${((money * r.n) / totals.n).toFixed(2)}`
                    : "—"}
                </td>
                <td>
                  {money !== null && r.qualified && totals.n
                    ? `${unit} ${((money * r.n) / totals.n / r.qualified).toFixed(2)}`
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Note>
        Per-variant spend is an estimate allocated by observed visitor share,
        not separately billed Meta spend. No authorized Ads API connection is
        assumed. Campaign, ad, creative, song, source or platform sub-filters
        may not have independently measured spend; costs require matching spend
        scope. Mixed currencies are never summed.
      </Note>
      <h2>Original variant → another release.</h2>
      <p className="quiet">
        ReturningFan events grouped by the visitor or contact's earliest
        recorded acquisition variant. Filters select the current release cohort;
        these counts do not establish downstream streams.
      </p>
      <div className="admin-table">
        <table>
          <thead>
            <tr>
              <th>Original acquisition variant</th>
              <th>Later-release engaged visitors / contacts</th>
            </tr>
          </thead>
          <tbody>
            {variants.map((variant) => (
              <tr key={variant}>
                <td>{variant}</td>
                <td>
                  {
                    new Set(
                      data.events
                        .filter(
                          (e) =>
                            e.name === "ReturningFan" &&
                            e.data.original_variant === variant,
                        )
                        .map((e) => e.contactId ?? e.sessionId),
                    ).size
                  }
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2>What predicts coming back?</h2>
      <div className="admin-table">
        <table>
          <thead>
            <tr>
              <th>Predicted listening / answer</th>
              <th>Responses</th>
              <th>Subscribed</th>
              <th>Streaming click</th>
              <th>SMS link visited</th>
              <th>Future-release engagement</th>
            </tr>
          </thead>
          <tbody>
            {cohorts.map(({ type, answer }) => {
              const a = data.acquisitions.filter(
                (a) => a.answer === answer && a.questionType === type,
              );
              const ids = new Set(a.map((a) => a.sessionId));
              return (
                <tr key={`${type}:${answer}`}>
                  <td>
                    {questionLabels[type as keyof typeof questionLabels]} ·{" "}
                    {answer}
                  </td>
                  <td>{a.length}</td>
                  <td>
                    {percent(a.filter((x) => x.subscriber).length, a.length)}
                  </td>
                  <td>
                    {percent(a.filter((x) => x.clicked).length, a.length)}
                  </td>
                  <td>
                    {
                      data.events.filter(
                        (e) =>
                          e.name === "SMSLinkVisited" && ids.has(e.sessionId),
                      ).length
                    }
                  </td>
                  <td>
                    {
                      data.events.filter(
                        (e) =>
                          e.name === "ReturningFan" && ids.has(e.sessionId),
                      ).length
                    }
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="admin-table">
        <table>
          <thead>
            <tr>
              <th>Preview cohort</th>
              <th>People</th>
              <th>SMS subscription</th>
              <th>Streaming click</th>
            </tr>
          </thead>
          <tbody>
            {[true, false].map((complete) => {
              const a = data.acquisitions.filter(
                (a) => a.started && a.completed === complete,
              );
              return (
                <tr key={String(complete)}>
                  <td>{complete ? "Completed preview" : "Partial preview"}</td>
                  <td>{a.length}</td>
                  <td>
                    {percent(a.filter((a) => a.subscriber).length, a.length)}
                  </td>
                  <td>
                    {percent(a.filter((a) => a.clicked).length, a.length)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h2>Creative intent.</h2>
      <div className="admin-table">
        <table>
          <thead>
            <tr>
              <th>Creative / utm_content</th>
              <th>Responses</th>
              <th>Predict 6+ listens</th>
              <th>Subscribed</th>
            </tr>
          </thead>
          <tbody>
            {[
              ...new Set(
                data.acquisitions.map(
                  (a) => a.attribution.utm_content || "Unattributed",
                ),
              ),
            ].map((creative) => {
              const a = data.acquisitions.filter(
                (a) =>
                  (a.attribution.utm_content || "Unattributed") === creative,
              );
              const rated = a.filter(
                (a) => a.questionType === "predicted" && a.answer,
              );
              return (
                <tr key={creative}>
                  <td>{creative}</td>
                  <td>{rated.length}</td>
                  <td>
                    {percent(
                      rated.filter((a) =>
                        ["6–10 times", "11+ times"].includes(a.answer!),
                      ).length,
                      rated.length,
                    )}
                  </td>
                  <td>{a.filter((a) => a.subscriber).length}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="quiet">
        These are observational correlations. ReturningFan requires meaningful
        listening on another release and preserves original acquisition
        attribution. Link-associated activity may come from a forwarded text.
      </p>
      <a
        href={`/api/discovery/export?${new URLSearchParams(Object.entries(params).filter((x): x is [string, string] => typeof x[1] === "string"))}`}
      >
        Export filtered analytics CSV ↗
      </a>
      <details>
        <summary>Experiment, qualification & forwarding settings</summary>
        <form action={saveSettings}>
          <Field label="Experiment name">
            <input name="name" defaultValue={config.name} required />
          </Field>
          <label className="consent-check">
            <input
              name="active"
              type="checkbox"
              defaultChecked={config.active}
            />
            Enable randomized experiment (otherwise B)
          </label>
          {variants.map((v) => (
            <div className="admin-grid variant-row" key={v}>
              <Field label={`Variant ${v} · traffic %`}>
                <input
                  name={v}
                  type="number"
                  min="0"
                  max="100"
                  defaultValue={config.allocation[v]}
                  required
                />
              </Field>
              <Field label={`Variant ${v} · question`}>
                <select
                  name={`question_${v}`}
                  defaultValue={config.arms[v].question}
                >
                  {armQuestions.map((q) => (
                    <option value={q} key={q}>
                      {questionName(q)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={`Variant ${v} · phone step`}>
                <select name={`phone_${v}`} defaultValue={config.arms[v].phone}>
                  {phoneSteps.map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </Field>
            </div>
          ))}
          <p className="quiet">
            With text delivery unavailable, phone steps are skipped, so compare
            variants by their question. Every save creates a version. Existing visitor/song assignments
            remain stable.
          </p>
          <Field label="High rating threshold · sends HighRating to Meta at or above this score (1–10)">
            <input
              name="highRating"
              type="number"
              min="1"
              max="10"
              step="1"
              defaultValue={config.highRating}
              required
            />
          </Field>
          <Field label="Qualification mode">
            <select name="mode" defaultValue={config.qualification.mode}>
              <option value="common">Common: preview + streaming click</option>
              <option value="scored">
                Scored: weighted signals + streaming click
              </option>
              <option value="off">Off</option>
            </select>
          </Field>
          <div className="admin-grid">
            <Field label="Meaningful preview seconds">
              <input
                name="seconds"
                type="number"
                min="5"
                max="45"
                defaultValue={config.qualification.seconds}
              />
            </Field>
            <Field label="Scored qualification threshold">
              <input
                name="threshold"
                type="number"
                min="1"
                max="100"
                defaultValue={config.qualification.threshold}
              />
            </Field>
            {Object.entries(config.qualification.weights).map(
              ([key, value]) => (
                <Field key={key} label={`${key} weight (illustrative)`}>
                  <input
                    name={`weight_${key}`}
                    type="number"
                    min="0"
                    max="100"
                    defaultValue={value}
                  />
                </Field>
              ),
            )}
          </div>
          <Field label="Meta event allowlist · comma separated">
            <input
              name="events"
              defaultValue={config.forwardEvents.join(", ")}
            />
          </Field>
          <Field label="SMS template · {artist}, {title}, {link}">
            <textarea
              name="smsTemplate"
              defaultValue={config.smsTemplate}
              rows={3}
            />
          </Field>
          <Button type="submit">Save version {config.version + 1}</Button>
        </form>
      </details>
      <details>
        <summary>Song pages · create, edit, upload assets</summary>
        <Note>
          Acquisition song pages have their own records. The existing unreleased
          catalog remains intact. Use only authorized audio and real streaming
          URLs.
        </Note>
        {songRows.map(({ song, revision }) => (
          <details key={song.id}>
            <summary>
              {song.title} · /{song.slug} · {song.status}
            </summary>
            <a href={`/${song.slug}`}>Open song ↗</a>
            <Field label="Ad destination · Website URL in Ads Manager">
              <input readOnly value={`${siteUrl()}/${song.slug}`} />
            </Field>
            <Field label="Ad tracking · URL parameters in Ads Manager">
              <input readOnly value={adParameters} />
            </Field>
            <SongEditor song={song} revision={revision} />
            <form action={qaVariant}>
              <input type="hidden" name="songId" value={song.id} />
              <Field label="Internal QA variant · admin only">
                <select name="variant">
                  {variants.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
              <Button type="submit">Open internal QA flow</Button>
            </form>
          </details>
        ))}
        <details>
          <summary>Add a song page</summary>
          <SongEditor />
        </details>
      </details>
      <details>
        <summary>Campaign spend · manual entry & CSV</summary>
        <form action={addSpend}>
          <div className="admin-grid">
            <Field label="Date">
              <input
                name="date"
                type="date"
                defaultValue={dayjs().format("YYYY-MM-DD")}
                required
              />
            </Field>
            <Field label="Campaign ID / UTM campaign">
              <input name="campaign" required />
            </Field>
            <Field label="Spend amount">
              <input
                name="amount"
                type="number"
                min="0.01"
                step="0.01"
                required
              />
            </Field>
            <Field label="Currency">
              <input
                name="currency"
                defaultValue="CAD"
                maxLength={3}
                required
              />
            </Field>
          </div>
          <Button type="submit">Record campaign spend</Button>
        </form>
        <form action={importSpend}>
          <Field label="CSV: date,campaign,amount,currency · plain fields, ≤500 rows">
            <input type="file" name="csv" accept=".csv,text/csv" required />
          </Field>
          <Button type="submit">Import campaign spend</Button>
        </form>
      </details>
      <details>
        <summary>
          Delivery diagnostics · {allSMS.length} song texts /{" "}
          {deliveries.length} Meta deliveries
        </summary>
        <form action={flushQueue}>
          <Button type="submit">Process eligible queued deliveries</Button>
        </form>
        <div className="admin-table">
          <table>
            <thead>
              <tr>
                <th>Song text</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Provider code</th>
                <th>Mock tooling</th>
              </tr>
            </thead>
            <tbody>
              {allSMS
                .slice(-50)
                .reverse()
                .map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.id.slice(0, 10)} · {s.createdAt}
                    </td>
                    <td>{s.status}</td>
                    <td>{s.attempts}</td>
                    <td>{s.error ?? "—"}</td>
                    <td>
                      {mockMode() && (
                        <>
                          <a href={`/t/${decrypt(s.encryptedToken)}`}>
                            Open simulated text link ↗
                          </a>
                          <form action={mockCallback}>
                            <input type="hidden" name="id" value={s.id} />
                            <select name="status">
                              <option value="delivered">Delivered</option>
                              <option value="failed">Failed</option>
                            </select>
                            <button type="submit">Simulate callback</button>
                          </form>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <Note>
          Unknown SMS outcomes are held for read-only reconciliation in Twilio.
          They are never blindly retried. Only explicit 429 rejections retry, at
          most three attempts. Meta retries use the original event ID.
        </Note>
        {deliveries
          .slice(-20)
          .reverse()
          .map((d) => (
            <details key={d.id}>
              <summary>
                Meta · {d.status} · {d.id.slice(0, 12)} · attempts {d.attempts}
              </summary>
              <pre className="overflow-auto text-xs">
                {JSON.stringify(
                  {
                    status: d.status,
                    error: d.error,
                    payload: mockMode() ? d.payload : undefined,
                  },
                  null,
                  2,
                )}
              </pre>
            </details>
          ))}
      </details>
      <details>
        <summary>Private written feedback</summary>
        {feedback.slice(-50).map((f) => (
          <Note key={f.id}>
            {f.answer} · {f.text || "No written feedback"} · {f.at}
          </Note>
        ))}
      </details>
      <details>
        <summary>Unsubscribe & verified data deletion requests</summary>
        <Note>
          Verify ownership through the published privacy contact before deleting
          a contact. STOP is also processed automatically by the signed Twilio
          webhook. Deleting contact data removes its associated acquisition
          history. Analytics CSVs exclude contact IDs, phone numbers and
          feedback.
        </Note>
        <form action={unsubscribeContact}>
          <Field label="Verified E.164 phone number">
            <input name="phone" type="tel" required placeholder="+1…" />
          </Field>
          <Button type="submit">Unsubscribe verified contact</Button>
        </form>
        <form action={deleteContact}>
          <Field label="Verified E.164 phone number for deletion">
            <input name="phone" type="tel" required placeholder="+1…" />
          </Field>
          <Button type="submit">Delete verified contact & history</Button>
        </form>
      </details>
    </main>
  );
}
