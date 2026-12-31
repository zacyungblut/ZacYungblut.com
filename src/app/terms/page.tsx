import Link from "next/link";
export const metadata = { title: "Music discovery terms — Zac Yungblut" };
export default function Terms() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 leading-8">
      <Link href="/">← Zac Yungblut</Link>
      <h1 className="mt-8 font-display text-4xl">Music discovery terms</h1>
      <p className="my-6 font-bold">
        Draft for review before launch. Program details and applicable
        jurisdictions must be approved by the operator.
      </p>
      <p>
        This website lets you hear authorized previews and choose to visit
        streaming services. A button click records a website interaction; it
        does not establish that you streamed a song.
      </p>
      <h2 className="mt-6 text-xl font-bold">Requested song texts</h2>
      <p>
        When you select “Text me the song,” you request one text from Zac
        Yungblut containing song links. An optional, separate checkbox allows up
        to 4 release-update messages per month. It is unchecked by default.
        Message and data rates may apply. Consent to marketing is not required
        for a purchase. Reply STOP to opt out; reply HELP for support. Delivery
        depends on your carrier and is not guaranteed.
      </p>
      <p>
        Selecting “Sign me up for release texts” lets Zac send up to four new
        music texts per month. You can skip it and continue. Entering a number
        or email solely to open a streaming link never signs you up for updates.
      </p>
      <h2 className="mt-6 text-xl font-bold">Your choices</h2>
      <p>
        You may decline optional tracking and withdraw advertising consent
        through More Options on a song page. Song links may be subject to the
        destination service&apos;s terms. You must own or be authorized to use
        the phone number you submit.
      </p>
      <h2 className="mt-6 text-xl font-bold">Contact & privacy</h2>
      <p>
        For support and data requests, use the contact published on{" "}
        <a className="underline" href="https://zacyungblut.com/support">
          Zac Yungblut&apos;s support page
        </a>
        . The operator must confirm this is a monitored contact before enabling
        SMS. Read the{" "}
        <Link className="underline" href="/privacy/music">
          music discovery privacy notice
        </Link>
        .
      </p>
    </main>
  );
}
