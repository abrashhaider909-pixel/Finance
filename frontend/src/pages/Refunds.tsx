import { Link } from "react-router-dom";
import LegalPage, { ContactEmail, LegalSection } from "../components/LegalPage";
import { LEGAL, LEGAL_PATHS } from "../lib/legal";

export default function Refunds() {
  const { monthlyFirstPaymentDays, lifetimeDays } = LEGAL.refunds;
  return (
    <LegalPage
      title="Refund Policy"
      intro={`When you can get your money back for a ${LEGAL.businessName} plan, and how to ask.`}
    >
      <LegalSection title="1. Basic and Pro (monthly plans)">
        <ul>
          <li>You can ask for a refund within {monthlyFirstPaymentDays} days of your FIRST payment.</li>
          <li>This first-payment refund is given only once per customer.</li>
          <li>Renewals (the later monthly payments) are not refunded.</li>
          <li>You can cancel at any time before your next renewal, so you are not charged again.</li>
        </ul>
      </LegalSection>

      <LegalSection title="2. Enterprise (lifetime plan)">
        <p>You can ask for a refund within {lifetimeDays} days of your payment.</p>
      </LegalSection>

      <LegalSection title="3. How to ask">
        <p>
          Email <ContactEmail /> from the email address on your account. Say which plan you bought and the date you
          paid. We will reply by email.
        </p>
      </LegalSection>

      <LegalSection title="4. Where the money goes">
        <p>Refunds are paid back to the original payment method you used. Your bank or card company decides how long it takes to show.</p>
      </LegalSection>

      <LegalSection title="5. What happens to your access">
        <p>
          After a refund, the paid plan ends and your account goes back to the Free plan. Your account and your
          saved deals are not deleted.
        </p>
      </LegalSection>

      <LegalSection title="6. Chargebacks">
        <p>
          Please email us first if something is wrong. If you open a chargeback (a dispute with your bank) instead,
          we may pause your paid access while it is checked.
        </p>
      </LegalSection>

      <LegalSection title="7. Who handles payments">
        <p>
          Payments are handled by our payment provider, which acts as the merchant of record (the seller on the
          receipt). Its own refund rules and the law of your country may also apply. Online payment is not switched
          on yet.
        </p>
        <p>
          See also our <Link to={LEGAL_PATHS.terms}>Terms of Service</Link>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
