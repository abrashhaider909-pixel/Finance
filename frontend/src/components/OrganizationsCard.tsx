import { Link } from "react-router-dom";
import { useOrganizations } from "../hooks/useOrganizations";
import { ROLE_LABELS } from "../lib/organizations";

/** Dashboard card: the first few organizations and a link to all of them. */
export default function OrganizationsCard() {
  const { organizations, loading, error } = useOrganizations();
  const shown = organizations.slice(0, 3);

  return (
    <section className="saved-calculation-card" aria-labelledby="your-orgs-title" style={{ marginBottom: 20 }}>
      <h2 id="your-orgs-title">Your organizations</h2>
      {loading ? <p role="status">Loading…</p> : null}
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
      {!loading && !error && shown.length === 0 ? <p>Create one to work with colleagues.</p> : null}
      {shown.length ? (
        <ul style={{ margin: "0 0 8px", paddingLeft: 20 }}>
          {shown.map((org) => (
            <li key={org.id}>
              <Link to={`/organizations/${org.id}`}>{org.name}</Link>{" "}
              <span className="saved-calculator-badge">{ROLE_LABELS[org.role]}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <Link to="/organizations">{organizations.length ? "Manage organizations" : "Create an organization"}</Link>
    </section>
  );
}
