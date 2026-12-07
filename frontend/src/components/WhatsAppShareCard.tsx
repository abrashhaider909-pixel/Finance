import { useState } from "react";
import { WHATSAPP_TEXT as T, checkShareLink, whatsappHref } from "../lib/whatsappShare";
import { WHATSAPP_ON } from "../lib/whatsappSwitch";

/**
 * GROUP-3 Stage 2: the Dashboard card "Send a share link by WhatsApp". The user pastes a share link
 * they copied; the card checks it and shows an "Open WhatsApp" link (wa.me). It stores nothing and
 * makes no request. Hidden when the kill switch is off.
 */
export default function WhatsAppShareCard() {
  const [text, setText] = useState("");
  if (!WHATSAPP_ON) return null;
  const link = text.trim() ? checkShareLink(text) : null;
  const invalid = text.trim() !== "" && link === null;

  return (
    <section className="saved-calculation-card" aria-labelledby="whatsapp-share-title" style={{ marginBottom: 20 }}>
      <h2 id="whatsapp-share-title">{T.heading}</h2>
      <label style={{ display: "grid", gap: 6 }}>
        {T.field}
        <input type="url" value={text} onChange={(event) => setText(event.target.value)} style={{ padding: "8px 10px" }} />
      </label>
      {invalid ? <p className="page-error" role="alert">{T.error}</p> : null}
      {link ? (
        <p>
          <a href={whatsappHref(link)} target="_blank" rel="noopener noreferrer">{T.button}</a>
        </p>
      ) : null}
      <p style={{ fontSize: "0.85rem" }}>{T.privacy}</p>
      <p style={{ fontSize: "0.8rem" }}>{T.advice}</p>
    </section>
  );
}
