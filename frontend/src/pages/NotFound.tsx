import { Link } from "react-router-dom";

/** Phase 133: shown for every address that has no page. */
export default function NotFound() {
  return (
    <div className="auth-page">
      <section className="auth-card" aria-labelledby="not-found-title">
        <p className="eyebrow">ERROR 404</p>
        <h1 id="not-found-title">Page not found</h1>
        <p className="auth-intro">This address does not exist, or the page has moved.</p>
        <Link className="button-primary" to="/">Home</Link>
        <p className="auth-switch"><Link to="/pricing">Pricing</Link></p>
      </section>
    </div>
  );
}
