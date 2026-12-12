import { useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    __noorGoogleTranslateInit?: () => void;
  }
}

type LanguageOption = {
  value: string;
  label: string;
};

const DEFAULT_LANGUAGES: LanguageOption[] = [
  { value: "", label: "English" },
  { value: "ar", label: "Arabic" },
  { value: "bn", label: "Bengali" },
  { value: "zh-CN", label: "Chinese (Simplified)" },
  { value: "zh-TW", label: "Chinese (Traditional)" },
  { value: "nl", label: "Dutch" },
  { value: "fr", label: "French" },
  { value: "de", label: "German" },
  { value: "el", label: "Greek" },
  { value: "gu", label: "Gujarati" },
  { value: "he", label: "Hebrew" },
  { value: "hi", label: "Hindi" },
  { value: "id", label: "Indonesian" },
  { value: "it", label: "Italian" },
  { value: "ja", label: "Japanese" },
  { value: "ko", label: "Korean" },
  { value: "ms", label: "Malay" },
  { value: "ne", label: "Nepali" },
  { value: "fa", label: "Persian" },
  { value: "pl", label: "Polish" },
  { value: "pt", label: "Portuguese" },
  { value: "pa", label: "Punjabi" },
  { value: "ro", label: "Romanian" },
  { value: "ru", label: "Russian" },
  { value: "es", label: "Spanish" },
  { value: "sw", label: "Swahili" },
  { value: "sv", label: "Swedish" },
  { value: "ta", label: "Tamil" },
  { value: "te", label: "Telugu" },
  { value: "th", label: "Thai" },
  { value: "tr", label: "Turkish" },
  { value: "uk", label: "Ukrainian" },
  { value: "ur", label: "Urdu" },
  { value: "vi", label: "Vietnamese" },
];

export default function GoogleTranslate() {
  const [languages, setLanguages] = useState<LanguageOption[]>(DEFAULT_LANGUAGES);
  const [selectedLanguage, setSelectedLanguage] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const dockRef = useRef<HTMLElement | null>(null);
  const selectRef = useRef<HTMLSelectElement | null>(null);

  useEffect(() => {
    const widget = document.getElementById("google_translate_element");
    if (!widget) return;

    let nativeSelect: HTMLSelectElement | null = null;
    const syncSelectedLanguage = () => {
      setSelectedLanguage(nativeSelect?.value ?? "");
    };
    const syncLanguages = () => {
      const discoveredSelect = widget.querySelector<HTMLSelectElement>("select.goog-te-combo");
      if (!discoveredSelect) return;

      if (nativeSelect !== discoveredSelect) {
        nativeSelect?.removeEventListener("change", syncSelectedLanguage);
        nativeSelect = discoveredSelect;
        selectRef.current = discoveredSelect;
        nativeSelect.addEventListener("change", syncSelectedLanguage);
      }

      setLanguages([
        { value: "", label: "English" },
        ...Array.from(discoveredSelect.options)
          .filter((option) => option.value)
          .map((option) => ({ value: option.value, label: option.text.trim() })),
      ].filter((language, index, available) =>
        available.findIndex((candidate) => candidate.value === language.value) === index,
      ));
      syncSelectedLanguage();
    };

    const observer = new MutationObserver(syncLanguages);
    observer.observe(widget, { childList: true, subtree: true });
    window.__noorGoogleTranslateInit?.();
    syncLanguages();

    return () => {
      observer.disconnect();
      nativeSelect?.removeEventListener("change", syncSelectedLanguage);
      selectRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;

    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!dockRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  const activeLanguage =
    languages.find((language) => language.value === selectedLanguage)?.label ?? "English";

  function chooseLanguage(language: LanguageOption) {
    const nativeSelect = selectRef.current;
    if (!nativeSelect || !Array.from(nativeSelect.options).some((option) => option.value === language.value)) {
      document.cookie = language.value
        ? `googtrans=/en/${language.value}; path=/; max-age=31536000; SameSite=Lax`
        : "googtrans=; path=/; max-age=0; SameSite=Lax";
      window.location.reload();
      return;
    }

    nativeSelect.value = language.value;
    nativeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    setSelectedLanguage(language.value);
    setMenuOpen(false);
  }

  return (
    <aside className="translate-dock" aria-label="Language selector" ref={dockRef}>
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
      <div className="translate-control">
        <button
          type="button"
          className="translate-trigger"
          aria-haspopup="listbox"
          aria-expanded={menuOpen}
          aria-controls="translate-language-list"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <span>{activeLanguage}</span>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 20 20" fill="none">
            <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
        {menuOpen ? (
          <div className="translate-menu">
            <p className="translate-menu-heading">Choose a language</p>
            <div className="translate-menu-list" id="translate-language-list" role="listbox" aria-label="Available languages">
              {languages.length ? (
                languages.map((language) => (
                  <button
                    key={language.value || "en"}
                    type="button"
                    role="option"
                    aria-selected={language.value === selectedLanguage}
                    className="translate-option"
                    onClick={() => chooseLanguage(language)}
                  >
                    <span>{language.label}</span>
                    {language.value === selectedLanguage ? <span aria-hidden="true">✓</span> : null}
                  </button>
                ))
              ) : (
                <p className="translate-menu-status" role="status">
                  Google Translate is connecting. Select a language to continue.
                </p>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
