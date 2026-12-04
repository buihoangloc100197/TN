import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy | ZOREN Studio',
  description:
    'Privacy Policy for ZOREN Studio (ZorenB) covering account data, video localization processing, and TikTok OAuth integration.',
};

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-[#070b14] text-slate-200 px-6 py-16">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="flex items-center justify-between border-b border-slate-800 pb-6">
          <div>
            <p className="text-xs uppercase tracking-widest text-cyan-400 font-semibold">
              ZOREN Studio (ZorenB)
            </p>
            <h1 className="text-3xl font-extrabold text-white mt-1">
              Privacy Policy
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Last updated: December 2026
            </p>
          </div>
          <Link
            href="/"
            className="text-sm text-cyan-400 hover:text-cyan-300 underline"
          >
            Back to Home
          </Link>
        </div>

        <section className="space-y-3 text-sm leading-relaxed text-slate-300">
          <h2 className="text-lg font-bold text-white">1. Information We Collect</h2>
          <p>
            We collect only the information necessary to provide ZOREN Studio services:
            basic account profile details (name, username, email address), minute
            balance and payment transaction records, and OAuth tokens explicitly
            authorized by you when connecting third-party accounts such as Google or
            TikTok.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-300">
          <h2 className="text-lg font-bold text-white">
            2. Local Video Processing &amp; Audio Handling
          </h2>
          <p>
            ZOREN Studio Desktop processes and renders your video files directly on
            your computer. Only compressed audio is transmitted transiently to our
            secure AI gateway for speech transcription and subtitle translation, and is
            not permanently stored or shared with unauthorized third parties.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-300">
          <h2 className="text-lg font-bold text-white">
            3. TikTok Integration &amp; Data Usage
          </h2>
          <p>
            When you connect your TikTok account via TikTok Login Kit and Content
            Posting API, ZOREN Studio uses your authorized access token strictly to
            display your connected profile name and upload or publish videos that you
            explicitly initiate. We never post content without your direct action and
            never sell your TikTok data.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-300">
          <h2 className="text-lg font-bold text-white">4. Data Security &amp; Retention</h2>
          <p>
            Authentication sessions and OAuth credentials are stored using
            industry-standard encryption. You may disconnect your TikTok account or
            request deletion of your account data at any time.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-300">
          <h2 className="text-lg font-bold text-white">5. Contact</h2>
          <p>
            If you have any privacy questions or data deletion requests, please visit{' '}
            <strong>https://zoren.lhutech.click</strong>.
          </p>
        </section>

        <div className="pt-6 border-t border-slate-800 flex gap-6 text-xs text-slate-400">
          <Link href="/terms" className="text-cyan-400 hover:underline">
            Terms of Service
          </Link>
          <Link href="/" className="hover:text-white">
            ZOREN Studio Home
          </Link>
        </div>
      </div>
    </main>
  );
}
