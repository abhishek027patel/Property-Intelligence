import type { Metadata } from "next";
import Link from "next/link";
import { DRAFT_POLICIES } from "@pi/domain/privacy";
import "@/styles/account.css";

export const metadata: Metadata = { title: "Terms and privacy notice — Property Intelligence" };

/**
 * Placeholder for the customer terms and DPDP privacy notice (SSOT 59, 138). It describes what the software does;
 * the legal text is written and approved by counsel (Phase 0) and replaces this page.
 */
export default function PrivacyNoticePage() {
  return (
    <div className="acct-shell">
      <main className="acct-page acct-legal">
        <Link href="/" className="acct-muted">← Home</Link>
        <p className="acct-kicker">TERMS AND PRIVACY NOTICE · VERSION {DRAFT_POLICIES.privacyNoticeVersion}</p>
        <h1>How we use your information</h1>
        <p className="acct-alert" role="note">
          <span className="sample-tag">DRAFT</span> This is a working draft pending legal review. It describes how the platform handles data today; the
          final terms and privacy notice will replace it before launch.
        </p>

        <h2>What we collect</h2>
        <ul>
          <li>Your account: name and email from sign-in.</li>
          <li>Bookings: the property you add, your mobile number if you give it, who gives the inspector access, and your notes.</li>
          <li>Inspection records: photos, measurements and findings about the property.</li>
          <li>Documents you upload about the property.</li>
          <li>Payments: amount, date, method and reference. We do not store card or bank details.</li>
          <li>Help requests and disputes you raise.</li>
        </ul>

        <h2>Why we use it</h2>
        <ul>
          <li>To carry out your inspection and deliver your report.</li>
          <li>To contact you about your booking by email, and on WhatsApp only if you opt in.</li>
          <li>To handle payments, refunds, help requests and disputes.</li>
          <li>To improve our AI only if you allow it, and only with anonymised data. You can withdraw at any time.</li>
        </ul>

        <h2>Who sees it</h2>
        <p>
          Our staff see what their role needs. The assigned inspector sees the property and the access contact, not your contact details. Every change staff
          make to your records is written to an audit log.
        </p>

        <h2>Your choices</h2>
        <p>
          In <Link href="/account/privacy">Privacy &amp; data</Link> you can see and change your consents, download a copy of your data, and ask us to delete
          your account.
        </p>
      </main>
    </div>
  );
}
