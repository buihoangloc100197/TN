import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms of Service | ZOREN Studio',
  description:
    'Terms of Service for ZOREN Studio (ZorenB) AI video translation, subtitling, dubbing, and social publishing platform.',
};

export default function TermsOfServicePage() {
  return (
    <main className="min-h-screen bg-[#070b14] text-slate-200 px-6 py-16">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="flex items-center justify-between border-b border-slate-800 pb-6">
          <div>
            <p className="text-xs uppercase tracking-widest text-cyan-400 font-semibold">
              ZOREN Studio (ZorenB)
            </p>
            <h1 className="text-3xl font-extrabold text-white mt-1">
              Terms of Service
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
          <h2 className="text-lg font-bold text-white">1. Acceptance of Terms</h2>
          <p>
            By accessing or using ZOREN Studio (&quot;ZorenB&quot;), including our web
            portal at <strong>zoren.lhutech.click</strong> and the ZOREN Studio Desktop
            application, you agree to be bound by these Terms of Service.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-300">
          <h2 className="text-lg font-bold text-white">2. Description of Service</h2>
          <p>
            ZOREN Studio provides AI-assisted video speech recognition, multilingual
            subtitle translation, voice dubbing, local video rendering, and optional
            third-party social media publishing (including TikTok Content Posting API
            integration) upon explicit user authorization.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-300">
          <h2 className="text-lg font-bold text-white">
            3. User Accounts &amp; Connected Channels
          </h2>
          <p>
            You are responsible for maintaining the security of your account
            credentials and any connected third-party accounts (such as Google or
            TikTok). You may revoke third-party access at any time from your ZOREN
            Studio profile or directly within your TikTok account settings.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-300">
          <h2 className="text-lg font-bold text-white">
            4. User Content &amp; Intellectual Property
          </h2>
          <p>
            You retain full ownership of all videos, audio tracks, and subtitles you
            process or publish through ZOREN Studio. You represent and warrant that you
            hold all necessary rights and permissions for any content you upload,
            translate, or publish to TikTok or other platforms, and that your content
            complies with applicable laws and TikTok Community Guidelines.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-300">
          <h2 className="text-lg font-bold text-white">5. Usage Quotas &amp; Billing</h2>
          <p>
            Video processing minutes are deducted only upon successful completion of a
            localization job. Purchased minute packages do not expire on a monthly
            cycle. Failed or cancelled jobs do not deduct user minutes.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-slate-300">
          <h2 className="text-lg font-bold text-white">6. Contact</h2>
          <p>
            For support or questions regarding these Terms, please contact us via{' '}
            <strong>https://zoren.lhutech.click</strong>.
          </p>
        </section>

        <div className="pt-6 border-t border-slate-800 flex gap-6 text-xs text-slate-400">
          <Link href="/privacy" className="text-cyan-400 hover:underline">
            Privacy Policy
          </Link>
          <Link href="/" className="hover:text-white">
            ZOREN Studio Home
          </Link>
        </div>
      </div>
    </main>
  );
}
