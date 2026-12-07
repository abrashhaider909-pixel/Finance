/**
 * GROUP-3 Stage 2: send an existing share link by WhatsApp with a plain wa.me link. No server, no
 * phone number, nothing stored, no request: the browser only opens WhatsApp when the user clicks.
 * The share code is not changed; its token helpers are only imported.
 */

import { SHARED_PATH, buildShareLink, readShareTokenFromHash } from "./shareLinks";

export const WHATSAPP_TEXT = {
  heading: "Send a share link by WhatsApp",
  field: "Paste a share link (copy it from Share Link in the Vault)",
  button: "Open WhatsApp",
  message: (link: string) => `Here is a NoorFinance calculation I want to share with you: ${link}`,
  privacy:
    "Anyone who has this link can open the shared deal until it expires or you cancel it. WhatsApp (Meta) handles the message you send. NoorFinance only opens WhatsApp with the message typed; it does not send anything.",
  error: "This is not a NoorFinance share link. Copy it from the Share Link window and paste it here.",
  advice: "For information only. Not financial or Shariah advice.",
} as const;

/**
 * The share link written the app's own way (this site, /shared, #t= and 64 hex characters), or null
 * for anything else. `origin` defaults to this site.
 */
export function checkShareLink(text: string, origin: string = window.location.origin): string | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.origin !== origin || url.pathname !== SHARED_PATH || url.search) return null;
  const token = readShareTokenFromHash(url.hash);
  if (!token) return null;
  return buildShareLink(token, origin);
}

/** The wa.me address with the message typed (no phone number: the user picks the contact). */
export function whatsappHref(link: string): string {
  return `https://wa.me/?text=${encodeURIComponent(WHATSAPP_TEXT.message(link))}`;
}
