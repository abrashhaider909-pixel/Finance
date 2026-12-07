import { Link } from "react-router-dom";
import { BRANDING_PATH, BRANDING_TEXT as T } from "../lib/branding";
import { BRANDING_FEATURE_ON } from "../lib/brandingSwitch";

/** BR-1: the Dashboard card that leads to /account/branding. Hidden when the kill switch is off. */
export default function BrandingCard() {
  if (!BRANDING_FEATURE_ON) return null;
  return (
    <section className="saved-calculation-card" aria-labelledby="branding-title" style={{ marginBottom: 20 }}>
      <h2 id="branding-title">{T.card.title}</h2>
      <p>{T.card.body}</p>
      <Link to={BRANDING_PATH}>{T.card.link}</Link>
    </section>
  );
}
