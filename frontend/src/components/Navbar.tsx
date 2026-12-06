import { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { announceSignedOut } from "./DeviceDataNotice";
import { useAccount } from "../hooks/useAccount";
import { useAdmin } from "../hooks/useAdmin";

const links = [
  { to: "/", label: "Home", end: true },
  { to: "/calculators", label: "Calculators" },
  // QUANT-NAV: the Risk Lab, its own section of the site.
  { to: "/risk-lab", label: "Risk Lab" },
  { to: "/pricing", label: "Pricing" },
  { to: "/about", label: "About" },
];

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  // Session state and sign-out stay on useAuth; "who am I" comes from useAccount.
  const { loading, signOut } = useAuth();
  const { userId, email, displayName } = useAccount();
  const { isAdmin } = useAdmin();
  const navigate = useNavigate();

  async function handleSignOut() {
    setAuthError(null);
    try {
      await signOut();
      localStorage.removeItem("user_email");
      localStorage.removeItem("email");
      setMenuOpen(false);
      navigate("/");
      announceSignedOut();
    } catch (cause) {
      setAuthError(cause instanceof Error ? cause.message : "Unable to sign out.");
    }
  }

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <NavLink className="navbar-brand" to="/" onClick={() => setMenuOpen(false)}>
          <span className="brand-mark" aria-hidden="true">N</span>
          <span>NoorFinance</span>
        </NavLink>
        <button
          type="button"
          className="menu-toggle"
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span />
          <span />
          <span />
        </button>
        <nav className={`nav-links ${menuOpen ? "nav-open" : ""}`} aria-label="Main navigation">
          {links.map(({ to, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}
              onClick={() => setMenuOpen(false)}
            >
              {label}
            </NavLink>
          ))}
          {!loading && userId ? (
            <>
              <NavLink className={({ isActive }) => `nav-link${isActive ? " active" : ""}`} to="/dashboard" onClick={() => setMenuOpen(false)}>
                Dashboard
              </NavLink>
              <span className="nav-user" title={email ?? undefined}>
                {displayName}
                {isAdmin && <span style={{background: "#0A2A12", color: "white", padding: "2px 8px", borderRadius: "10px", fontSize: "10px", marginLeft: "6px"}}>ADMIN</span>}
              </span>
              <button className="nav-auth-button" type="button" onClick={handleSignOut}>Logout</button>
            </>
          ) : !loading ? (
            <>
              <Link className="nav-login" to="/login" onClick={() => setMenuOpen(false)}>Login</Link>
              <Link className="nav-cta" to="/signup" onClick={() => setMenuOpen(false)}>Sign Up</Link>
            </>
          ) : null}
        </nav>
      </div>
      {authError ? <p className="nav-auth-error" role="alert">{authError}</p> : null}
    </header>
  );
}
