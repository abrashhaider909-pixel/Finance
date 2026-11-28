import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useOrganizations } from "../hooks/useOrganizations";
import {
  ORG_ERROR_MESSAGES,
  ORG_NAME_MAX,
  OWNED_ORG_LIMIT,
  ROLE_LABELS,
  cleanOrgName,
  createOrganization,
  orgErrorMessage,
} from "../lib/organizations";

/** Lists the signed-in person's organizations and lets them create one. */
export default function Organizations() {
  const navigate = useNavigate();
  const { organizations, loading, error } = useOrganizations();
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    const cleaned = cleanOrgName(name);
    if (!cleaned) {
      setCreateError(ORG_ERROR_MESSAGES.invalid_name);
      return;
    }
    setCreating(true);
    try {
      const id = await createOrganization(cleaned);
      navigate(`/organizations/${id}`);
    } catch (cause) {
      setCreateError(orgErrorMessage(cause));
      setCreating(false);
    }
  }

  return (
    <div className="standard-page">
      <div className="page-heading">
        <p className="eyebrow">TEAMS</p>
        <h1>Your organizations</h1>
        <p>Work with colleagues in a company or team.</p>
      </div>

      <section className="saved-calculation-card" aria-labelledby="org-list-title" style={{ marginBottom: 20 }}>
        <h2 id="org-list-title">Organizations you belong to</h2>
        {loading ? <p role="status">Loading your organizations…</p> : null}
        {error ? <p className="auth-error" role="alert">{error}</p> : null}
        {!loading && !error && organizations.length === 0 ? <p>You are not in any organization yet.</p> : null}
        {!loading && organizations.length > 0 ? (
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {organizations.map((org) => (
              <li key={org.id}>
                <Link to={`/organizations/${org.id}`}>{org.name}</Link>{" "}
                <span className="saved-calculator-badge">{ROLE_LABELS[org.role]}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="saved-calculation-card" aria-labelledby="org-create-title" style={{ marginBottom: 20 }}>
        <h2 id="org-create-title">Create an organization</h2>
        <p>You will be its owner. You can own up to {OWNED_ORG_LIMIT}.</p>
        {createError ? <p className="auth-error" role="alert">{createError}</p> : null}
        <form className="auth-form" onSubmit={handleCreate}>
          <label>
            Organization name
            <input
              type="text"
              required
              maxLength={ORG_NAME_MAX}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <button className="button-primary" type="submit" disabled={creating}>
            {creating ? "Creating…" : "Create Organization"}
          </button>
        </form>
      </section>

      <p><Link to="/dashboard">Back to your dashboard</Link></p>
    </div>
  );
}
