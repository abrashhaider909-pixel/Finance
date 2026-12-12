import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useLocation } from "react-router-dom";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

const CHAT_STORAGE_KEY = "noorfinance.noorguide.messages";

const STARTER_PROMPTS = [
  "Which calculator should I use for Islamic home finance?",
  "How does Ijara sukuk differ from a conventional bond?",
  "How is Zakat Nisab calculated here?",
  "Explain Diminishing Musharaka vs Murabaha",
];

const WELCOME_MESSAGE: ChatMessage = {
  id: "welcome",
  role: "assistant",
  text: "Assalamu alaikum! I'm NoorGuide. Ask me how any calculator works, which tool fits your question, or about Islamic finance terms like Murabaha, Ijara, Sukuk, Zakat, or Faraid.",
};

function loadSavedMessages(): ChatMessage[] {
  const saved = window.localStorage.getItem(CHAT_STORAGE_KEY);
  if (!saved) return [WELCOME_MESSAGE];

  try {
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [WELCOME_MESSAGE];
    const messages = parsed.filter(
      (message): message is ChatMessage =>
        typeof message === "object" &&
        message !== null &&
        "id" in message &&
        typeof message.id === "string" &&
        "role" in message &&
        (message.role === "user" || message.role === "assistant") &&
        "text" in message &&
        typeof message.text === "string",
    );
    return messages.length ? messages : [WELCOME_MESSAGE];
  } catch (cause) {
    if (cause instanceof SyntaxError) return [WELCOME_MESSAGE];
    throw cause;
  }
}

function saveMessages(messages: ChatMessage[]): boolean {
  try {
    window.localStorage.setItem(
      CHAT_STORAGE_KEY,
      JSON.stringify(messages.filter((message) => message.text.trim().length > 0)),
    );
    return true;
  } catch {
    return false;
  }
}

function NoorGuideMark({ className }: { className: string }) {
  return (
    <svg className={className} aria-hidden="true" viewBox="0 0 40 40" fill="none">
      <rect x="1" y="1" width="38" height="38" rx="12" fill="#E5C17C" />
      <path
        d="M25.5 7.8a12.3 12.3 0 1 0 6.7 22.2A13.3 13.3 0 0 1 25.5 7.8Z"
        fill="#1A3D2E"
      />
      <path
        d="m25.1 11.2 1.4 2.8 3.1.4-2.3 2.2.6 3.1-2.8-1.5-2.8 1.5.6-3.1-2.3-2.2 3.1-.4 1.4-2.8Z"
        fill="#1A3D2E"
      />
    </svg>
  );
}

function renderMessageText(text: string) {
  const lines = text.split("\n");
  return lines.map((line, index) => (
    <span key={index}>
      {line}
      {index < lines.length - 1 ? <br /> : null}
    </span>
  ));
}

export default function HelpChatbot() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(loadSavedMessages);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const location = useLocation();
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [open, messages, streaming]);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    }
  }, [open]);

  async function sendMessage(rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed || streaming) return;

    setError(null);
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      text: trimmed,
    };
    const assistantId = crypto.randomUUID();
    const historyForApi = [...messages.filter((m) => m.id !== "welcome"), userMessage].map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMessage, { id: assistantId, role: "assistant", text: "" }]);
    if (!saveMessages([...messages, userMessage])) {
      setError("NoorGuide couldn't save this conversation in your browser.");
    }
    setInput("");
    setStreaming(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: historyForApi,
          currentPath: location.pathname,
        }),
      });

      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok || !contentType.includes("text/event-stream") || !response.body) {
        let message = "Unable to reach the assistant right now.";
        try {
          const payload = (await response.json()) as {
            error?: string;
            detail?: string | Array<{ msg?: string }>;
          };
          if (payload?.error) message = payload.error;
          else if (typeof payload?.detail === "string") message = payload.detail;
          else if (payload?.detail?.length) {
            message = payload.detail.map((issue) => issue.msg).filter(Boolean).join(" ");
          }
        } catch {
          if (!response.ok) message = `NoorGuide is unavailable (HTTP ${response.status}).`;
        }
        throw new Error(message);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const event of events) {
          const line = event
            .split("\n")
            .find((entry) => entry.startsWith("data: "));
          if (!line) continue;
          const payloadStr = line.slice(6).trim();
          if (payloadStr === "[DONE]") continue;
          const parsed = JSON.parse(payloadStr) as { text?: string; error?: string };
          if (parsed.error) {
            throw new Error(parsed.error);
          }
          if (parsed.text) {
            accumulated += parsed.text;
            if (
              !saveMessages([
                ...messages.filter((message) => message.id !== "welcome"),
                userMessage,
                { id: assistantId, role: "assistant", text: accumulated },
              ])
            ) {
              setError("NoorGuide couldn't save this conversation in your browser.");
            }
            setMessages((prev) =>
              prev.map((msg) => (msg.id === assistantId ? { ...msg, text: accumulated } : msg)),
            );
          }
        }
      }

      if (!accumulated.trim()) {
        throw new Error("The assistant returned an empty response. Please try again.");
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Something went wrong.";
      setError(message);
      setMessages((prev) => prev.filter((msg) => !(msg.id === assistantId && !msg.text)));
    } finally {
      setStreaming(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendMessage(input);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage(input);
    }
  }

  const showSuggestions = messages.length === 1 && !streaming;

  return (
    <div className="chatbot-root">
      {open ? (
        <section className="chatbot-panel" role="dialog" aria-label="NoorGuide assistant">
          <header className="chatbot-header">
            <div className="chatbot-brand">
              <NoorGuideMark className="chatbot-mark" />
              <div>
                <h2 className="chatbot-title">NoorGuide</h2>
                <p className="chatbot-subtitle">Your Islamic finance companion</p>
              </div>
            </div>
            <div className="chatbot-header-actions">
              <button
                type="button"
                className="chatbot-icon-btn"
                onClick={() => setOpen(false)}
                aria-label="Close NoorGuide"
              >
                ✕
              </button>
            </div>
          </header>

          <div className="chatbot-messages" ref={listRef}>
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`chatbot-msg ${msg.role === "user" ? "chatbot-msg-user" : "chatbot-msg-assistant"}`}
              >
                <div className="chatbot-bubble">
                  {msg.text ? renderMessageText(msg.text) : <span className="chatbot-typing">Thinking…</span>}
                </div>
              </div>
            ))}

            {showSuggestions ? (
              <div className="chatbot-suggestions" aria-label="Suggested questions">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="chatbot-suggestion-btn"
                    onClick={() => void sendMessage(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            ) : null}

            {error ? (
              <p className="chatbot-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>

          <form className="chatbot-form" onSubmit={handleSubmit}>
            <textarea
              ref={inputRef}
              className="chatbot-input"
              rows={2}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask about a calculator or term…"
              aria-label="Ask NoorGuide"
              disabled={streaming}
            />
            <button
              type="submit"
              className="chatbot-send"
              disabled={streaming || !input.trim()}
            >
              {streaming ? "…" : "Send"}
            </button>
          </form>
        </section>
      ) : null}

      <button
        type="button"
        className="chatbot-launcher"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={open ? "Close NoorGuide" : "Open NoorGuide assistant"}
        title={open ? "Close NoorGuide" : "Ask NoorGuide"}
      >
        {open ? (
          <span aria-hidden="true" className="chatbot-launcher-close">✕</span>
        ) : (
          <NoorGuideMark className="chatbot-mark chatbot-mark-launcher" />
        )}
      </button>
    </div>
  );
}
