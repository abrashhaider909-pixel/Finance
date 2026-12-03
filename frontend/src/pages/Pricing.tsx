import { useState } from "react";
import { useNavigate } from "react-router-dom";
import BuyPlanButton, { isBuyingOpen } from "../components/BuyPlanButton";
import { useAuth } from "../context/AuthContext";
import { LEGAL } from "../lib/legal";

// Basic and Pro can be bought only while buying is open (BuyPlanButton); this page itself
// never talks to a payment provider. Enterprise is arranged by hand. Team is not sold yet,
// so it has no card.
type PlanCard = {
  name: string;
  price: string;
  period: string;
  tag: string;
  features: string[];
  popular: boolean;
  free: boolean;
  /** Set only for plans that can be bought online. */
  buy?: "basic" | "pro";
};

const plans: PlanCard[] = [
  {
    name: "Free",
    price: "0",
    period: "",
    tag: "To try NoorFinance",
    // Only what Free really gets today (the app's free run and the database's Free values).
    features: [
      "One free calculation in this browser, then the calculators are locked",
      "Vault: up to 500 personal deals",
      "Share links: up to 5 per deal",
    ],
    popular: false,
    free: true,
  },
  {
    name: "Basic",
    price: "2,499",
    period: "/month",
    tag: "For learners",
    // Only what the Basic plan gives (calculators_basic; no Pro calculators, no API).
    features: [
      "The core calculators: Sukuk vs Bond, Murabaha, Ijara and Halal Mortgage",
      "Unlimited runs of the core calculators",
      "PDF reports",
    ],
    popular: false,
    free: false,
    buy: "basic",
  },
  {
    name: "Pro",
    price: "5,499",
    period: "/month",
    tag: "For businesses",
    features: [
      "Every available calculator",
      "Unlimited calculator runs",
      "API access",
      "Priority WhatsApp support",
    ],
    popular: true,
    free: false,
    buy: "pro",
  },
  {
    name: "Enterprise",
    price: "99,999",
    period: "lifetime",
    tag: "One-time payment, for one person",
    features: [
      "Everything in Pro",
      "Custom Sukuk engine (on request)",
      "On-premise deployment (on request)",
      "Shariah Board consultation (on request)",
    ],
    popular: false,
    free: false,
  },
];

export default function Pricing() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [opening, setOpening] = useState(false);
  const buyingOpen = isBuyingOpen();

  return (
    <div className="standard-page">
      <div className="page-heading centered-heading">
        <p className="eyebrow">SIMPLE, TRANSPARENT PRICING</p>
        <h1>Choose the plan for your work.</h1>
        <p>Plans unlock the calculators and services included in each one.</p>
      </div>
      <div className="pricing-grid">
        {plans.map((plan) => (
          <article
            className={`pricing-card${plan.popular ? " pricing-featured" : ""}`}
            key={plan.name}
            aria-label={`${plan.name} plan`}
          >
            {plan.popular ? <span className="popular-label">MOST POPULAR</span> : null}
            <p className="pricing-name">{plan.name}</p>
            <p className="pricing-price">
              PKR {plan.price}
              {plan.period ? <span>{plan.period}</span> : null}
            </p>
            <p className="pricing-description">{plan.tag}</p>
            <ul>
              {plan.features.map((feature) => (
                <li key={feature}><span aria-hidden="true">✓</span>{feature}</li>
              ))}
            </ul>
            {plan.free ? (
              user ? (
                <button className="button-secondary pricing-action" type="button" disabled>
                  Included with your account
                </button>
              ) : (
                <button
                  className="button-secondary pricing-action"
                  type="button"
                  onClick={() => navigate("/signup?next=/pricing")}
                >
                  Sign up free
                </button>
              )
            ) : buyingOpen && plan.buy ? (
              <BuyPlanButton
                plan={plan.buy}
                className={plan.popular ? "button-primary pricing-action" : "button-secondary pricing-action"}
                opening={opening}
                setOpening={setOpening}
              />
            ) : buyingOpen ? (
              <a className="button-secondary pricing-action" href={`mailto:${LEGAL.contactEmail}`}>Contact us</a>
            ) : (
              <button
                className={plan.popular ? "button-primary pricing-action" : "button-secondary pricing-action"}
                type="button"
                disabled
              >
                Coming soon
              </button>
            )}
          </article>
        ))}
      </div>
      <p className="pricing-note">
        {buyingOpen
          ? "Basic and Pro renew every month until you cancel. For Enterprise, please contact us."
          : "Online payment is coming soon. Until then, Basic, Pro and Enterprise cannot be bought on this page."}
      </p>
    </div>
  );
}
