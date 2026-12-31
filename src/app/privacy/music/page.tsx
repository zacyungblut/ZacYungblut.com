import Link from "next/link";
export const metadata = { title: "Music discovery privacy — Zac Yungblut" };
export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 leading-8">
      <Link href="/">← Zac Yungblut</Link>
      <h1 className="mt-8 font-display text-4xl">
        Your music discovery privacy
      </h1>
      <p className="my-6 font-bold">
        Draft for operator and jurisdiction review before launch.
      </p>
      <h2 className="mt-6 text-xl font-bold">Essential operation</h2>
      <p>
        A signed anonymous cookie keeps this browser&apos;s song flow and
        experiment assignment consistent. We store the choices needed to operate
        the flow, prevent abuse and deliver a text you request. We do not
        measure your listening within Spotify or Apple Music.
      </p>
      <h2 className="mt-6 text-xl font-bold">Optional measurement</h2>
      <p>
        Use More Options on any song page to change your settings. Analytics and
        Meta ad measurement start on in the United States and Canada outside
        Quebec. Elsewhere, they start off. We honor saved choices and browser
        opt-out signals.
      </p>
      <p>
        When analytics is on, we record preview playback, your rating or other
        answer, streaming button presses, campaign tags and repeat engagement on
        our website. Written feedback is private and is not sent to advertising
        platforms. Optional Meta measurement is a separate choice. If enabled,
        selected website events (including a high song rating, an interest in
        hearing more music, or a contact submission), the link prompt, event
        IDs, campaign tags, your browser&apos;s user agent, a hashed browser
        identifier and permitted Meta browser/click identifiers may be shared
        with Meta through its Pixel and Conversions API. Raw phone numbers,
        email addresses and written feedback are excluded. This supports
        attribution and advertising optimization. No non-purchase monetary
        values are sent by default.
      </p>
      <h2 className="mt-6 text-xl font-bold">Contact details and consent</h2>
      <p>
        Some links ask for an email address or phone number to continue. We
        store it encrypted. Entering it to unlock a link does not authorize
        marketing. Email unlocks are saved with your browser history for this
        song. Selecting “Sign me up for release texts” subscribes you to future
        updates. You can skip this step without subscribing.
      </p>
      <p>
        Numbers are normalized and encrypted at rest in our application records,
        with a keyed lookup hash. Twilio processes the recipient number to
        deliver requested texts. Requesting a song does not subscribe you to
        release marketing. We retain the exact consent wording, version,
        timestamp and source. Reply STOP to unsubscribe. A text link identifies
        the delivery to which it was issued; activity may come from someone who
        received a forwarded link.
      </p>
      <h2 className="mt-6 text-xl font-bold">Retention and your rights</h2>
      <p>
        Inactive browser histories and non-subscribed, non-suppressed contacts
        are scheduled for removal after 180 days. Subscription and suppression
        records may be retained to honor your choices until a verified deletion
        request is processed. Browser preference records are removed with
        browser history. Contact subscription and suppression evidence remains
        until a verified contact deletion request. The operator must review
        retention requirements before launch. Use More Options to turn optional
        tracking off and delete this browser&apos;s history. Withdrawal stops
        future forwarding; it cannot recall events already delivered to a
        provider.
      </p>
      <h2 className="mt-6 text-xl font-bold">Contact</h2>
      <p>
        To request access, correction, deletion of contact data, or help with a
        text, use the contact on{" "}
        <a className="underline" href="https://zacyungblut.com/support">
          the artist&apos;s support page
        </a>
        . Ownership must be verified before contact deletion. The operator must
        confirm the responsible organization, monitored support address,
        subprocessors, cross-border disclosures and applicable program
        requirements before publishing this notice.
      </p>
    </main>
  );
}
