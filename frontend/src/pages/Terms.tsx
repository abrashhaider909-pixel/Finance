import { Link } from "react-router-dom";
import LegalPage, { ContactEmail, LegalSection } from "../components/LegalPage";
import { ACCOUNT_PATH } from "../lib/deleteAccount";
import { LEGAL, LEGAL_PATHS } from "../lib/legal";

export default function Terms() {
  const name = LEGAL.businessName;
  return (
    <LegalPage
      title="Terms of Service"
      intro={`These are the rules for using ${name}. By creating an account or using the site, you agree to them.`}
      showDisclaimer
    >
      <LegalSection title="1. What the service is">
        <p>
          {name} is a website with Islamic finance and bond calculators (for example Sukuk, Murabaha, Ijara,
          Musharaka, Mudaraba, Takaful, Zakat and home finance). It is run by {LEGAL.operator}.
        </p>
        <p>
          Results are estimates based on the numbers you enter. They are for learning and comparing only. {name} does
          not give investment, financial, tax, legal or religious (Shariah) advice, does not hold or move any money,
          does not carry out trades, and is not a licensed advisor. Please check results with a qualified professional
          and a qualified scholar before you rely on them.
        </p>
      </LegalSection>

      <LegalSection title="2. Your account and its security">
        <ul>
          <li>You must be at least {LEGAL.minimumAge} years old to use {name}.</li>
          <li>Give a real email address that you can read. We send sign-up and password emails to it.</li>
          <li>Keep your password (and your authenticator app, if you turn it on) safe. Do not share them.</li>
          <li>You are responsible for what happens in your account. Tell us quickly if you think someone else used it.</li>
        </ul>
      </LegalSection>

      <LegalSection title="3. Plans and access">
        <ul>
          <li><strong>Free:</strong> one free calculation in your browser, then the calculators are locked.</li>
          <li><strong>Basic:</strong> monthly plan with the core calculators.</li>
          <li><strong>Pro:</strong> monthly plan with every available calculator and API access.</li>
          <li><strong>Enterprise:</strong> a one-time (lifetime) payment for one person, with everything in Pro.</li>
          <li><strong>API access</strong> comes only with plans that include it (Pro and Enterprise).</li>
          <li><strong>Team</strong> plans are not for sale yet.</li>
        </ul>
        <p>
          What each plan includes is shown on the <Link to="/pricing">Pricing page</Link>. A plan is for one person
          unless it clearly says otherwise. Refunds are explained in the <Link to={LEGAL_PATHS.refunds}>Refund Policy</Link>.
        </p>
      </LegalSection>

      <LegalSection title="4. Fair use">
        <p>Please do not:</p>
        <ul>
          <li>attack, overload, break into or try to get around the security of the site or the API;</li>
          <li>scrape or copy the site with automated tools, or send more requests than your plan's limits allow;</li>
          <li>share your account, your password or your API keys with anyone else;</li>
          <li>use the service for anything illegal, or to mislead other people with its results.</li>
        </ul>
        <p>If you break these rules we may limit, pause or close your account.</p>
      </LegalSection>

      <LegalSection title="5. API keys">
        <ul>
          <li>An API key is like a password for the API. It is shown to you only once, so save it somewhere safe.</li>
          <li>We keep only a scrambled form (a hash) of the key, so we cannot show it to you again.</li>
          <li>Keys expire, and you can revoke (cancel) a key at any time. Revoke a key at once if it leaks.</li>
          <li>You are responsible for everything done with your keys.</li>
        </ul>
      </LegalSection>

      <LegalSection title="6. Availability">
        <p>
          We try to keep {name} running, but we cannot promise it will always work. The site or the API may be down,
          slow or have mistakes. The calculation server runs on a free hosting plan that can go to sleep when it is
          not used, so the first request after a quiet time can be slow.
        </p>
      </LegalSection>

      <LegalSection title="7. Changes to the service and prices">
        <p>
          We may add, change or remove features, calculators, plans and prices. If a change affects a plan you have
          already paid for, we will tell you before it takes effect. New prices do not change a payment you have
          already made.
        </p>
      </LegalSection>

      <LegalSection title="8. Ending your account">
        <p>
          You can stop using {name} at any time. You can delete your account on
          the <Link to={ACCOUNT_PATH}>Account page</Link>, or email <ContactEmail />. We may close
          or pause an account that breaks these Terms. What happens to your data is explained in the{" "}
          <Link to={LEGAL_PATHS.privacy}>Privacy Policy</Link>.
        </p>
      </LegalSection>

      <LegalSection title="9. Limits of our responsibility">
        <p>
          {name} is given "as is". As far as the law allows, we are not responsible for any loss that comes from
          using, or not being able to use, the service or its results, including money, investment, tax or business
          losses. If we are found responsible, the most we will pay is the amount you paid us in the 12 months before
          the problem. Nothing here removes rights that the law says cannot be removed.
        </p>
      </LegalSection>

      <LegalSection title="10. Governing law">
        <p>These Terms are governed by {LEGAL.governingLaw}.</p>
      </LegalSection>

      <LegalSection title="11. Changes to these Terms">
        <p>
          We may update these Terms. The date at the top shows the latest version. If you keep using {name} after a
          change, you accept the new Terms.
        </p>
      </LegalSection>

      <LegalSection title="12. Contact">
        <p>Questions? Email <ContactEmail />.</p>
      </LegalSection>
    </LegalPage>
  );
}
