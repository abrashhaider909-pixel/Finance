import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useLocation } from "react-router-dom";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

const STARTER_PROMPTS = [
  "Which calculator should I use for Islamic home finance?",
  "How does Ijara sukuk differ from a conventional bond?",
  "How is Zakat Nisab calculated here?",
  "Explain Diminishing Musharaka vs Murabaha",
];

const WELCOME_MESSAGE: ChatMessage = {
  id: "welcome",
  role: "assistant",
  text: "Assalamu alaikum! I'm the NoorFinance Assistant. Ask me how any calculator works, which tool fits your question, or about Islamic finance terms like Murabaha, Ijara, Sukuk, Zakat, or Faraid.",
};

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
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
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
          const payload = (await response.json()) as { error?: string };
          if (payload?.error) message = payload.error;
        } catch {
          // Keep generic fallback message if response was not JSON.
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

  function handleClear() {
    if (streaming) return;
    setMessages([WELCOME_MESSAGE]);
    setError(null);
  }

  const showSuggestions = messages.length === 1 && !streaming;

  return (
    <div className="chatbot-root">
      {open ? (
        <section className="chatbot-panel" role="dialog" aria-label="NoorFinance Help Assistant">
          <header className="chatbot-header">
            <div>
              <h2 className="chatbot-title">NoorFinance Assistant</h2>
              <p className="chatbot-subtitle">Calculator & Islamic finance guide</p>
            </div>
            <div className="chatbot-header-actions">
              <button
                type="button"
                className="chatbot-icon-btn"
                onClick={handleClear}
                disabled={streaming}
                aria-label="Clear conversation"
                title="Clear conversation"
              >
                Reset
              </button>
              <button
                type="button"
                className="chatbot-icon-btn"
                onClick={() => setOpen(false)}
                aria-label="Close help assistant"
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
              aria-label="Ask NoorFinance Assistant"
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
        aria-label={open ? "Close help assistant" : "Open help assistant"}
        title={open ? "Close Help" : "Ask NoorFinance Assistant"}
      >
        {open ? (
          <span aria-hidden="true" className="chatbot-launcher-close">✕</span>
        ) : (
          <svg
            aria-hidden="true"
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        )}
      </button>
    </div>
  );
}
