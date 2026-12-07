import { useState, type ChangeEvent, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import PlanGate from "../components/PlanGate";
import ProtectedRoute from "../components/ProtectedRoute";
import RequireAal2 from "../components/RequireAal2";
import {
  BRANDING_TEXT as T,
  LOGO_MAX_BYTES,
  brandingTextErrors,
  logoFromBytes,
  readStoredLogo,
  readStoredSettings,
  removeAllBranding,
  removeBrandingLogo,
  saveBrandingLogo,
  saveBrandingSettings,
  type BrandingLogo,
} from "../lib/branding";
import { BRANDING_FEATURE_ON } from "../lib/brandingSwitch";
import "./BrandingSettings.css";

/**
 * BR-1: /account/branding. Signed in (same checks as /account) and Pro only (the existing
 * PlanGate). With the kill switch off it goes to the Dashboard.
 */
export default function BrandingSettingsRoute() {
  if (!BRANDING_FEATURE_ON) return <Navigate to="/dashboard" replace />;
  return (
    <ProtectedRoute>
      <RequireAal2>
        <PlanGate requiredLevel="pro">
          <BrandingSettings />
        </PlanGate>
      </RequireAal2>
    </ProtectedRoute>
  );
}

function readFileBytes(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsArrayBuffer(file);
  });
}

/** The settings form. Reads and writes only this browser's two branding keys. */
export function BrandingSettings() {
  const [initial] = useState(() => readStoredSettings());
  const [name, setName] = useState(initial?.name ?? "");
  const [line, setLine] = useState(initial?.line ?? "");
  const [cover, setCover] = useState(initial?.cover ?? false);
  const [assumptions, setAssumptions] = useState(initial?.assumptions ?? "");
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [logo, setLogo] = useState<BrandingLogo | null>(() => readStoredLogo());
  const [logoChanged, setLogoChanged] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [fileKey, setFileKey] = useState(0);

  async function chooseLogo(event: ChangeEvent<HTMLInputElement>) {
    setMessage(null);
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > LOGO_MAX_BYTES) {
      setErrors([T.errors.logoSize]);
      setFileKey((key) => key + 1);
      return;
    }
    let bytes: Uint8Array;
    try {
      bytes = await readFileBytes(file);
    } catch {
      setErrors([T.errors.logoRead]);
      setFileKey((key) => key + 1);
      return;
    }
    const result = logoFromBytes(bytes);
    if ("error" in result) {
      setErrors([result.error]);
      setFileKey((key) => key + 1);
      return;
    }
    setErrors([]);
    setLogo(result.logo);
    setLogoChanged(true);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    const problems = brandingTextErrors({ name, line, assumptions });
    if (problems.length) {
      setErrors(problems);
      return;
    }
    const outcome = saveBrandingSettings({ version: 1, enabled, name: name.trim(), line: line.trim(), cover, assumptions });
    if (outcome !== "ok") {
      setErrors([T.errors.blocked]);
      return;
    }
    if (logo && logoChanged) {
      const logoOutcome = saveBrandingLogo(logo);
      if (logoOutcome !== "ok") {
        setErrors([logoOutcome === "full" ? T.errors.full : T.errors.blocked]);
        return;
      }
      setLogoChanged(false);
    }
    setErrors([]);
    setMessage(T.saved);
  }

  function removeLogo() {
    setMessage(null);
    if (!removeBrandingLogo()) {
      setErrors([T.errors.blocked]);
      return;
    }
    setLogo(null);
    setLogoChanged(false);
    setFileKey((key) => key + 1);
    setErrors([]);
    setMessage(T.logoRemoved);
  }

  function removeAll() {
    setMessage(null);
    if (!removeAllBranding()) {
      setErrors([T.errors.blocked]);
      return;
    }
    setName("");
    setLine("");
    setCover(false);
    setAssumptions("");
    setEnabled(true);
    setLogo(null);
    setLogoChanged(false);
    setFileKey((key) => key + 1);
    setErrors([]);
    setMessage(T.removed);
  }

  return (
    <section className="branding-page">
      <p><Link to="/dashboard">Back to Dashboard</Link></p>
      <h1>{T.title}</h1>
      <p className="branding-intro">{T.intro}</p>
      <form className="branding-form" onSubmit={save} noValidate>
        <label>
          {T.fields.name}
          <input type="text" value={name} maxLength={200} onChange={(event) => setName(event.target.value)} />
        </label>
        <label>
          {T.fields.line}
          <input type="text" value={line} maxLength={400} onChange={(event) => setLine(event.target.value)} />
        </label>
        <label>
          {T.fields.logo}
          <input key={fileKey} type="file" accept="image/png,image/jpeg" onChange={(event) => void chooseLogo(event)} />
        </label>
        {logo ? (
          <div className="branding-logo">
            <img src={logo.dataUrl} alt={T.logoPreview} />
            <button type="button" onClick={removeLogo}>{T.buttons.removeLogo}</button>
          </div>
        ) : null}
        <label className="branding-check">
          <input type="checkbox" checked={cover} onChange={(event) => setCover(event.target.checked)} />
          {T.fields.cover}
        </label>
        <label>
          {T.fields.assumptions}
          <textarea rows={6} value={assumptions} onChange={(event) => setAssumptions(event.target.value)} />
        </label>
        <label className="branding-check">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          {T.fields.enabled}
        </label>
        {errors.length ? (
          <ul className="branding-errors" role="alert">
            {errors.map((error) => <li key={error}>{error}</li>)}
          </ul>
        ) : null}
        {message ? <p className="branding-message" role="status">{message}</p> : null}
        <div className="branding-actions">
          <button type="submit" className="branding-save">{T.buttons.save}</button>
          <button type="button" onClick={removeAll}>{T.buttons.removeAll}</button>
        </div>
      </form>
      <p className="branding-note">{T.scope}</p>
      <p className="branding-note">{T.advice}</p>
    </section>
  );
}
