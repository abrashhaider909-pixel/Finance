import { Link } from "react-router-dom";
import LegalPage, { ContactEmail, LegalSection } from "../components/LegalPage";
import { ACCOUNT_PATH } from "../lib/deleteAccount";
import { LEGAL, LEGAL_PATHS } from "../lib/legal";

/**
 * Privacy Policy (Phase 133). Every statement here matches what the code and the
 * database migrations actually do. Update this page whenever that changes.
 *
 * !!! NOT REVIEWED BY A LAWYER !!! This is a draft. A lawyer must check it before you sell anything.
 */
export default function Privacy() {
  const name = LEGAL.businessName;
  return (
    <LegalPage
      title="Privacy Policy"
      intro={`This page explains, in simple words, what information ${name} keeps about you, why, and where.`}
      showDisclaimer
    >
      <LegalSection title="1. Who we are">
        <p>
          {name} is run by {LEGAL.operator}. For any privacy question, email <ContactEmail />.
        </p>
      </LegalSection>

      <LegalSection title="2. What we collect">
        <p>When you create and use an account, we keep:</p>
        <ul>
          <li><strong>Your email address and password.</strong> Used to sign in. The password is stored only in a scrambled (hashed) form by our login provider.</li>
          <li><strong>Your profile:</strong> your email, your account status, the dates it was created and changed, and a name only if one is added.</li>
          <li><strong>Two-step sign-in</strong>, if you turn it on: the link to your authenticator app, kept by our login provider.</li>
          <li><strong>Your plan:</strong> which plan you have, its status and its dates. When payments are switched on, this also includes the payment provider's customer and subscription reference numbers (not your card details).</li>
          <li><strong>Deals you save to your Vault:</strong> the calculator type, a title, the numbers you entered, the results and any tags.</li>
          <li><strong>Client names you add:</strong> if you use the Clients page, the client names you type are saved as tags on your deals, so anyone who can see a deal (for example in your organization) can see its client name; please type names only, never ID numbers or other private details.</li>
          <li><strong>Share links you create:</strong> a copy of the shared deal, when the link was made, when it expires or was cancelled, and how many times it was opened. We do not record who opened it.</li>
          <li><strong>Organizations:</strong> the organization name, who is a member and their role, and the email addresses of people invited.</li>
          <li><strong>API keys:</strong> the key's name, its first few characters, its dates and when it was last used. Not the full key.</li>
        </ul>
        <p>
          When you use the calculators, the numbers you type are worked out in your browser. The Bond &amp; Sukuk
          calculator also sends its numbers to our calculation server to get the result. Calculator runs are not
          saved to your account unless you save them to your Vault.
        </p>
        <p>
          Our calculation server keeps short technical logs (the page asked for, the result code and the time it
          took). To limit abuse, it counts requests by internet (IP) address, and it may write an IP address in a
          log when many wrong API keys are tried.
        </p>
      </LegalSection>

      <LegalSection title="3. Why we use it">
        <ul>
          <li>To create your account, sign you in and keep it secure.</li>
          <li>To give you the features of your plan.</li>
          <li>To save, show and share the deals you choose to save.</li>
          <li>To stop abuse and keep the service working.</li>
          <li>To send emails you need, such as confirming your email or resetting your password.</li>
        </ul>
        <p>We do not sell your data, and we do not use it for advertising.</p>
      </LegalSection>

      <LegalSection title="4. Where it is stored and who helps us">
        <ul>
          <li><strong>Supabase</strong> runs our database and sign-in, and sends sign-up and password emails.</li>
          <li><strong>Vercel</strong> hosts this website.</li>
          <li><strong>Render</strong> hosts our calculation server (the API).</li>
          <li><strong>Cloudflare Turnstile</strong> may show a short "are you a human?" check on the sign-up, sign-in and password pages.</li>
          <li><strong>Google Fonts</strong> provides the fonts, so your browser asks Google for them.</li>
          <li>
            If you turn on live prices in the Zakat calculator, your browser contacts <strong>gold-api.com</strong> and{" "}
            <strong>Frankfurter</strong>, which can see your internet (IP) address. The last prices are kept in your browser.
          </li>
          <li>
            <strong>Polar</strong> is our payment processor and the "merchant of record" (the seller on your receipt).
            It handles your card and billing details. We never see or store your card number. When you buy, we send
            Polar your account's id, and Polar keeps its own payment records. Online payment is not switched on yet.
          </li>
          <li>
            <strong>WhatsApp</strong> (Meta) is used for the priority support that comes with the Pro plan. It is
            optional. If you write to us there, WhatsApp handles your messages and we see your phone number, your
            WhatsApp name and what you write.
          </li>
          <li><strong>WhatsApp (Meta)</strong> also handles any message you choose to send with "Send a share link by WhatsApp"; NoorFinance only opens WhatsApp with the message typed.</li>
          <li>
            Some older purchases from an earlier payment system have a record (the buyer's email and a licence key)
            that we keep, read-only, for history. That system sent its licence emails through <strong>Resend</strong>.
          </li>
        </ul>
        <p>These providers may store data in other countries.</p>
      </LegalSection>

      <LegalSection title="5. What we do NOT store">
        <ul>
          <li>Your password in plain text.</li>
          <li>Your full API keys (only a scrambled form, so we can check them).</li>
          <li>Full share link codes (only a scrambled form).</li>
          <li>Your card or bank details.</li>
        </ul>
      </LegalSection>

      <LegalSection title="6. Cookies and browser storage">
        <p>
          We do not use advertising or tracking cookies, and we do not use an analytics tool. The site saves a few
          things in your browser's own storage (called localStorage and sessionStorage) so it can work:
        </p>
        <ul>
          <li>your sign-in session (in sessionStorage instead if you choose not to stay signed in), and that choice;</li>
          <li>the email you last signed in with (removed when you use the Sign out button);</li>
          <li>a timer that signs you out after a long time with no activity;</li>
          <li>a count of your free calculation;</li>
          <li>a short history of your recent calculations (up to 100), kept only in this browser;</li>
          <li>deals you save while signed out (only in this browser), and your compare list;</li>
          <li>which Vault (personal or organization) you were looking at;</li>
          <li>an organization invitation, only while you sign in to accept it.</li>
        </ul>
        <p>
          You can remove all of these by clearing your browser's site data.
        </p>
      </LegalSection>

      <LegalSection title="7. How long we keep it">
        <ul>
          <li>Your account data is kept while your account exists.</li>
          <li>Share links last 1, 7 or 30 days. Organization invitations expire after 7 days.</li>
          <li>API keys last 30, 90 or 365 days, but their record stays until your account is deleted.</li>
          <li>What happens when you delete your account is explained in section 8.</li>
        </ul>
      </LegalSection>

      <LegalSection title="8. Deleting your account">
        <p>
          <strong>How:</strong> sign in, open the <Link to={ACCOUNT_PATH}>Account page</Link> from your Dashboard, type
          your email address and press "Delete my account". It happens at once and cannot be undone. You must first end
          any plan you have. If you are the only owner of an organization, first make someone else an owner or delete
          the organization. You can also email <ContactEmail /> and ask us to do it.
        </p>
        <p>
          <strong>What is deleted:</strong> your login, your profile, your personal Vault deals and their share links,
          your API keys, your organization memberships and your plan records.
        </p>
        <p><strong>What is kept, why, and for how long:</strong></p>
        <ul>
          <li>Deals you saved inside an organization, and links to them, belong to the organization. They stay, without your name, until the organization deletes them.</li>
          <li>Invitations an organization sent you stay in its history, but your email address is removed from them.</li>
          <li>A short log of payment messages (the type, the date and the subscription's reference number), so payments can be checked. It no longer points to your account. It has no fixed end date.</li>
          <li>Purchases from the earlier payment system (the buyer's email, a licence key and the old account id), as a record of the sale. They have no fixed end date.</li>
          <li>Polar keeps its own payment records for as long as its rules and the law require.</li>
          <li>WhatsApp messages and emails you sent us stay in those apps until we delete them.</li>
          <li>Our providers' backups and security logs may hold some of your data until they expire.</li>
        </ul>
        <p>You can email us about anything that was kept.</p>
      </LegalSection>

      <LegalSection title="9. Your rights">
        <p>
          You can ask to see, correct or delete your data. Email <ContactEmail /> from the address on your account.
          You can change your email on your Dashboard.
        </p>
      </LegalSection>

      <LegalSection title="10. Keeping it safe">
        <p>
          Passwords, API keys and share link codes are stored only in scrambled form. The database only lets each
          person read their own data, or their organization's data if they are a member. You can turn on two-step sign-in with an authenticator app, and you are signed
          out after a long time with no activity. No system is perfectly safe, so please use a strong password.
        </p>
      </LegalSection>

      <LegalSection title="11. Children">
        <p>
          {name} is not for anyone under {LEGAL.minimumAge}. If you think a child has made an account, email us and
          we will delete it.
        </p>
      </LegalSection>

      <LegalSection title="12. Changes to this policy">
        <p>
          We will update this page when what we collect changes. The date at the top shows the latest version. Please
          also read our <Link to={LEGAL_PATHS.terms}>Terms of Service</Link>.
        </p>
      </LegalSection>

      <LegalSection title="13. Contact">
        <p>Privacy questions or requests: <ContactEmail />.</p>
      </LegalSection>
    </LegalPage>
  );
}
