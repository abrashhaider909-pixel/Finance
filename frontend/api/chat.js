const GEMINI_STREAM_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:streamGenerateContent";

const SYSTEM_INSTRUCTION = `You are NoorGuide, a helpful, clear, and concise guide built into NoorFinance.
Help users understand the site's Islamic finance calculators and explain related concepts in plain language.
Keep answers practical and concise. Financial or religious explanations are educational only, not personal financial advice or a formal Shariah fatwa.
Never ask for API keys, passwords, or credentials.`;

export const config = {
  api: { bodyParser: { sizeLimit: "128kb" } },
};

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function sendEvent(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function getRequestBody(body) {
  if (typeof body === "string") {
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  }
  return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}

function textParts(chunk) {
  if (!Array.isArray(chunk?.candidates)) return [];
  return chunk.candidates.flatMap((candidate) => {
    const parts = candidate?.content?.parts;
    return Array.isArray(parts)
      ? parts.map((part) => part?.text).filter((text) => typeof text === "string" && text.length > 0)
      : [];
  });
}

export async function handleNoorGuideChat(req, res, deps = {}) {
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const env = deps.env ?? process.env;

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { error: "Use POST to ask NoorGuide." });
  }

  const apiKey = typeof env.GEMINI_API_KEY === "string" ? env.GEMINI_API_KEY.trim() : "";
  if (!apiKey) {
    return sendJson(res, 503, {
      error: "NoorGuide is not configured. Set GEMINI_API_KEY in the server environment.",
    });
  }

  const body = getRequestBody(req.body);
  const messages = Array.isArray(body?.messages)
    ? body.messages
        .filter(
          (message) =>
            (message?.role === "user" || message?.role === "assistant") &&
            typeof message?.text === "string" &&
            message.text.trim().length > 0,
        )
        .slice(-20)
        .map((message) => ({
          role: message.role === "assistant" ? "model" : "user",
          parts: [{ text: message.text.trim().slice(0, 4000) }],
        }))
    : [];

  if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
    return sendJson(res, 400, { error: "Please enter a question to send to NoorGuide." });
  }

  const requestedPath = body.currentPath;
  const currentPath =
    typeof requestedPath === "string" && requestedPath.startsWith("/")
      ? requestedPath.slice(0, 120)
      : "/";
  const payload = {
    systemInstruction: {
      parts: [{ text: `${SYSTEM_INSTRUCTION}\n\nThe user is viewing route: ${currentPath}` }],
    },
    contents: messages,
    generationConfig: { maxOutputTokens: 1024 },
  };

  let upstream;
  try {
    upstream = await fetchImpl(`${GEMINI_STREAM_URL}?alt=sse`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    return sendJson(res, 502, { error: "Unable to contact Gemini. Please try again." });
  }

  if (!upstream.ok) {
    const status = upstream.status === 429 ? 503 : 502;
    const error =
      upstream.status === 401 || upstream.status === 403
        ? "Gemini rejected the API key or model access. Check the server configuration."
        : upstream.status === 429
          ? "The AI service is busy. Please try again shortly."
          : `Gemini could not answer this request (HTTP ${upstream.status}).`;
    return sendJson(res, status, { error });
  }

  if (!upstream.body) {
    return sendJson(res, 502, { error: "Gemini returned an empty response. Please try again." });
  }

  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let hasText = false;

  while (true) {
    let result;
    try {
      result = await reader.read();
    } catch {
      sendEvent(res, { error: "The connection to Gemini was interrupted. Please try again." });
      res.end();
      return;
    }
    if (result.done) break;

    buffer += decoder.decode(result.value, { stream: true });
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop() ?? "";

    for (const event of events) {
      const line = event.split(/\r?\n/).find((entry) => entry.startsWith("data:"));
      if (!line) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === "[DONE]") continue;

      let chunk;
      try {
        chunk = JSON.parse(raw);
      } catch {
        sendEvent(res, { error: "Gemini returned an invalid response. Please try again." });
        res.end();
        return;
      }

      for (const text of textParts(chunk)) {
        hasText = true;
        sendEvent(res, { text });
      }
    }
  }

  if (hasText) {
    res.write("data: [DONE]\n\n");
  } else {
    sendEvent(res, { error: "No answer was returned. Please try again." });
  }
  res.end();
}

export default async function handler(req, res) {
  return handleNoorGuideChat(req, res);
}
