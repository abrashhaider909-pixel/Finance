import { useEffect } from "react";

declare global {
  interface Window {
    __noorGoogleTranslateInit?: () => void;
  }
}

export default function GoogleTranslate() {
  useEffect(() => {
    try {
      window.__noorGoogleTranslateInit?.();
    } catch {
      // Ignore translation widget initialization errors when blocked or offline.
    }
  }, []);

  return (
    <aside className="translate-dock" aria-label="Language selector">
      <svg
        className="translate-dock-icon"
        aria-hidden="true"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20" />
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </svg>
      <div id="google_translate_element" aria-label="Translate this page" />
    </aside>
  );
}
