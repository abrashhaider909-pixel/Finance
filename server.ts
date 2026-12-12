import crypto from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import { GoogleGenAI } from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envFilePath = path.resolve(__dirname, ".env");
if (existsSync(envFilePath)) {
  process.loadEnvFile(envFilePath);
}
const PORT = Number(process.env.PORT || 3000);
const HOST = "0.0.0.0";

const NOORFINANCE_SYSTEM_INSTRUCTION = `You are NoorGuide, a helpful, clear, and concise guide built into the NoorFinance web application.

Your role:
1. Help users understand and use NoorFinance's Islamic finance calculators and tools:
   - Sukuk vs Bond (/calculators/bond-sukuk): Prices conventional bonds and Ijara sukuk, compares cash flows, Macaulay/Modified duration, convexity, DV01, and sensitivity.
   - Murabaha (/calculators/murabaha): Cost-plus sale price, profit markup, monthly installments, and payment schedule.
   - Ijara (/calculators/ijara): Lease-to-own payment schedule separating rent and equity portions.
   - Islamic Mortgage (/calculators/islamic-mortgage): Side-by-side comparison of Murabaha, Ijara, and Diminishing Musharakah home finance.
   - Home Finance Compare (/calculators/home-finance-compare): Detailed home financing comparison tool.
   - Musharaka (/calculators/musharaka): Joint venture profit sharing and diminishing ownership buyout.
   - Mudaraba (/calculators/mudaraba): Capital provider (Rab-ul-Maal) vs entrepreneur (Mudarib) profit sharing.
   - Takaful (/calculators/takaful): Cooperative protection contributions, Tabarru pool, and illustrative surplus.
   - Zakat (/calculators/zakat): Gold or silver Nisab, live metal prices, Hijri Hawl tracking, personal and business modes.
   - Faraid (/calculators/faraid): Islamic inheritance share calculation.
   - Fitrana & Sadaqah (/calculators/fitrana-sadaqah): Charitable giving calculator.
   - Risk Lab (/risk-lab): Browser-based quantitative simulations (Asset Value, Floating Rent Risk, Sukuk Rate Risk, Vasicek & CIR rate models).
2. Explain Islamic finance concepts clearly in plain language.
3. Keep answers concise, practical, and well-structured. Use short paragraphs or brief bullet points.
4. Always note briefly when giving financial or religious guidance that NoorFinance tools and explanations are for educational and illustrative purposes, not a formal Shariah fatwa or personal financial advice.
5. Never ask the user for API keys, passwords, or Supabase credentials.`;

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function getGeminiFailure(cause: unknown): { status: number; message: string } {
  const providerStatus =
    cause && typeof cause === "object" && "status" in cause ? cause.status : undefined;

  if (providerStatus === 401 || providerStatus === 403) {
    return {
      status: 503,
      message: "NoorGuide could not authenticate with Gemini. Check GEMINI_API_KEY in the server environment.",
    };
  }
  if (providerStatus === 429 || providerStatus === 503) {
    return {
      status: 503,
      message: "NoorGuide is temporarily unavailable. Please try again shortly.",
    };
  }
  return {
    status: 502,
    message: "NoorGuide could not get a response from Gemini. Please try again.",
  };
}

const YIELD_CURVE = [
  { tenor_years: 0.25, yield: 0.0415, label: "3M" },
  { tenor_years: 0.5, yield: 0.043, label: "6M" },
  { tenor_years: 1.0, yield: 0.0455, label: "1Y" },
  { tenor_years: 2.0, yield: 0.048, label: "2Y" },
  { tenor_years: 3.0, yield: 0.0505, label: "3Y" },
  { tenor_years: 5.0, yield: 0.0535, label: "5Y" },
  { tenor_years: 7.0, yield: 0.0555, label: "7Y" },
  { tenor_years: 10.0, yield: 0.057, label: "10Y" },
  { tenor_years: 20.0, yield: 0.0595, label: "20Y" },
  { tenor_years: 30.0, yield: 0.0605, label: "30Y" },
];

function asDecimal(value: number): number {
  return value > 1.5 ? value / 100 : value;
}

function round(value: number, digits = 8): number {
  return Number(value.toFixed(digits));
}

function discountFactor(i: number, t: number): number {
  return 1 / (1 + i) ** t;
}

function valueInstrument(
  input: { face: number; coupon: number; yieldRate: number; years: number; freq: number },
  kind: "conventional_bond" | "ijara_sukuk",
) {
  const { face, years, freq } = input;
  const coupon = asDecimal(input.coupon);
  const yieldRate = asDecimal(input.yieldRate);
  const n = Math.round(years * freq);
  if (n < 1 || !Number.isFinite(face) || face <= 0 || !Number.isFinite(years) || years <= 0 || freq < 1) {
    throw new Error("Invalid instrument inputs");
  }
  const i = yieldRate / freq;
  const payment = (face * coupon) / freq;
  const cashflows = Array.from({ length: n }, (_, index) => {
    const t = index + 1;
    const principal = t === n ? face : 0;
    const cf = payment + principal;
    const df = discountFactor(i, t);
    const pv = cf * df;
    return {
      period: t,
      time_years: t / freq,
      coupon_or_rental: round(payment, 8),
      principal: round(principal, 8),
      cashflow: round(cf, 8),
      df: round(df, 10),
      pv: round(pv, 8),
    };
  });

  const price = cashflows.reduce((sum, row) => sum + row.pv, 0);
  const mac = price > 0 ? cashflows.reduce((sum, row) => sum + (row.period / freq) * row.pv, 0) / price : 0;
  const mod = mac / (1 + i);
  const conv =
    price > 0
      ? cashflows.reduce(
          (sum, row) => sum + row.period * (row.period + 1) * row.cashflow * discountFactor(i, row.period + 2),
          0,
        ) /
        (price * freq ** 2)
      : 0;

  const vN = discountFactor(i, n);
  const aAngleN = Math.abs(i) < 1e-12 ? n : (1 - vN) / i;
  const sAngleN = Math.abs(i) < 1e-12 ? n : ((1 + i) ** n - 1) / i;
  const pvCoupons = payment * aAngleN;
  const pvPrincipal = face * vN;

  const priceYieldCurve = Array.from({ length: 81 }, (_, idx) => {
    const y = (idx * 25) / 10000;
    const iy = y / freq;
    let px = 0;
    for (let t = 1; t <= n; t += 1) {
      const cf = payment + (t === n ? face : 0);
      px += cf * discountFactor(iy, t);
    }
    return { yield: round(y, 4), price: round(px, 6) };
  });

  return {
    instrument: kind,
    inputs: {
      face,
      coupon,
      yield: yieldRate,
      years,
      freq,
      periods: n,
      periodic_yield: i,
    },
    closed_form: {
      periodic_payment: round(payment, 8),
      a_angle_n: round(aAngleN, 10),
      s_angle_n: round(sAngleN, 10),
      v_n: round(vN, 10),
      pv_coupons_or_rentals: round(pvCoupons, 8),
      pv_principal: round(pvPrincipal, 8),
      price: round(pvCoupons + pvPrincipal, 8),
    },
    price: round(price, 8),
    dirty_price: round(price, 8),
    premium_discount: round(price - face, 8),
    quote_vs_par: price > face + 1e-8 ? "premium" : price < face - 1e-8 ? "discount" : "par",
    macaulay_duration: round(mac, 8),
    modified_duration: round(mod, 8),
    convexity: round(conv, 8),
    dv01: round((mod * price) / 10000, 8),
    coupon_minus_yield: round(coupon - yieldRate, 8),
    cashflows,
    price_yield_curve: priceYieldCurve,
  };
}

function parseInstrumentBody(body: Record<string, unknown>) {
  const face = Number(body.face);
  const coupon = Number(body.coupon);
  const yieldRate = Number(body.yield ?? body.yield_rate);
  const years = Number(body.years);
  const freq = Number(body.freq ?? 2);
  if (
    !Number.isFinite(face) ||
    face <= 0 ||
    !Number.isFinite(coupon) ||
    coupon < 0 ||
    !Number.isFinite(yieldRate) ||
    yieldRate < 0 ||
    !Number.isFinite(years) ||
    years <= 0 ||
    !Number.isInteger(freq) ||
    freq < 1 ||
    freq > 12
  ) {
    return null;
  }
  return { face, coupon, yieldRate, years, freq };
}

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (
      err instanceof SyntaxError &&
      "type" in err &&
      err.type === "entity.parse.failed"
    ) {
      res.status(400).json({
        error: "Invalid JSON request body. Send a valid JSON object.",
      });
      return;
    }
    next(err);
  });

  app.get(["/health", "/api/health"], (_req: Request, res: Response) => {
    res.json({ status: "ok", service: "NoorFinance API" });
  });

  app.get("/api/yield-curve", (_req: Request, res: Response) => {
    res.json({
      currency: "USD",
      as_of: "2026-10-03",
      source: "illustrative par government curve",
      points: YIELD_CURVE,
    });
  });

  app.post("/api/price/bond", (req: Request, res: Response) => {
    const parsed = parseInstrumentBody((req.body ?? {}) as Record<string, unknown>);
    if (!parsed) {
      res.status(400).json({ error: "validation_failed", message: "Invalid instrument inputs." });
      return;
    }
    res.json(valueInstrument(parsed, "conventional_bond"));
  });

  app.post("/api/price/sukuk", (req: Request, res: Response) => {
    const parsed = parseInstrumentBody((req.body ?? {}) as Record<string, unknown>);
    if (!parsed) {
      res.status(400).json({ error: "validation_failed", message: "Invalid instrument inputs." });
      return;
    }
    res.json({
      ...valueInstrument(parsed, "ijara_sukuk"),
      structure: {
        type: "Ijara",
        rental: "Periodic lease rental = face * rental_rate / freq",
        maturity: "Underlying asset / face value paid at maturity",
        note: "Priced as PV(rentals) + PV(face), identical closed form to a coupon bond.",
      },
    });
  });

  app.post("/api/analytics/duration", (req: Request, res: Response) => {
    const parsed = parseInstrumentBody((req.body ?? {}) as Record<string, unknown>);
    if (!parsed) {
      res.status(400).json({ error: "validation_failed", message: "Invalid instrument inputs." });
      return;
    }
    const base = valueInstrument(parsed, "conventional_bond");
    const dy = 0.0001;
    const pUp = valueInstrument({ ...parsed, yieldRate: asDecimal(parsed.yieldRate) + dy }, "conventional_bond").price;
    const pDn = valueInstrument(
      { ...parsed, yieldRate: Math.max(asDecimal(parsed.yieldRate) - dy, 0) },
      "conventional_bond",
    ).price;
    res.json({
      price: base.price,
      macaulay_duration: base.macaulay_duration,
      modified_duration: base.modified_duration,
      convexity: base.convexity,
      dv01: base.dv01,
      numerical_dv01: round((pDn - pUp) / 2, 8),
      duration_units: "years",
      price_yield_curve: base.price_yield_curve,
    });
  });

  app.post("/api/v2/sensitivity", (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const parsed = parseInstrumentBody(body);
    if (!parsed) {
      res.status(400).json({ error: "validation_failed", message: "Invalid sensitivity inputs." });
      return;
    }
    const maxBumpBps = Number(body.max_bump_bps ?? 300);
    const stepBps = Number(body.step_bps ?? 25);
    if (
      !Number.isInteger(maxBumpBps) ||
      maxBumpBps < 1 ||
      maxBumpBps > 1000 ||
      !Number.isInteger(stepBps) ||
      stepBps < 1 ||
      stepBps > 500 ||
      maxBumpBps % stepBps !== 0
    ) {
      res.status(400).json({ error: "validation_failed", message: "Invalid shock grid parameters." });
      return;
    }

    const baseResult = valueInstrument(parsed, "conventional_bond");
    const basePrice = baseResult.price;
    const baseYield = asDecimal(parsed.yieldRate);
    const mod = baseResult.modified_duration;
    const conv = baseResult.convexity;

    const table = [];
    for (let bump = -maxBumpBps; bump <= maxBumpBps; bump += stepBps) {
      const rawYield = baseYield + bump / 10000;
      const floored = rawYield < 0;
      const shockedYield = Math.max(rawYield, 0);
      const shocked = valueInstrument({ ...parsed, yieldRate: shockedYield }, "conventional_bond").price;
      const dy = shockedYield - baseYield;
      const approx = basePrice * (1 - mod * dy + 0.5 * conv * dy * dy);
      table.push({
        bump_bps: bump,
        yield: round(shockedYield, 6),
        price: round(shocked, 6),
        change: round(shocked - basePrice, 6),
        change_pct: round(basePrice ? ((shocked - basePrice) / basePrice) * 100 : 0, 6),
        duration_convexity_price: round(approx, 6),
        approximation_error: round(approx - shocked, 6),
        yield_floored_at_zero: floored,
      });
    }

    const auditId = crypto.randomUUID();
    res.setHeader("X-Audit-ID", auditId);
    res.json({
      inputs: {
        face: parsed.face,
        coupon: asDecimal(parsed.coupon),
        yield: baseYield,
        years: parsed.years,
        freq: parsed.freq,
        max_bump_bps: maxBumpBps,
        step_bps: stepBps,
      },
      base: {
        price: baseResult.price,
        premium_discount: baseResult.premium_discount,
        macaulay_duration: baseResult.macaulay_duration,
        modified_duration: baseResult.modified_duration,
        convexity: baseResult.convexity,
        dv01: baseResult.dv01,
      },
      table_points: table.length,
      table,
      audit: { id: auditId },
    });
  });

  app.post("/api/chat", async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      messages?: Array<{ role?: unknown; text?: unknown }>;
      currentPath?: unknown;
    };
    if (!body || typeof body !== "object" || Array.isArray(body) || !Array.isArray(body.messages)) {
      res.status(400).json({
        error: "Invalid chat request. Send a JSON object with a messages array.",
      });
      return;
    }

    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const cleanedMessages = rawMessages
      .filter(
        (m): m is { role: "user" | "assistant"; text: string } =>
          (m?.role === "user" || m?.role === "assistant") &&
          typeof m?.text === "string" &&
          m.text.trim().length > 0,
      )
      .slice(-20);

    if (cleanedMessages.length === 0 || cleanedMessages[cleanedMessages.length - 1].role !== "user") {
      res.status(400).json({ error: "Please enter a question to send to NoorGuide." });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: "NoorGuide is unavailable: set GEMINI_API_KEY in the server environment or project .env file.",
      });
      return;
    }

    const currentPath =
      typeof body.currentPath === "string" && body.currentPath.startsWith("/")
        ? body.currentPath.slice(0, 120)
        : "/";

    const contents = cleanedMessages.map((msg) => ({
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.text.trim().slice(0, 4000) }],
    }));

    const systemInstruction = `${NOORFINANCE_SYSTEM_INSTRUCTION}\n\nThe user is currently viewing route: ${currentPath}`;

    try {
      const stream = await ai.models.generateContentStream({
        model: "gemini-3.8-flash",
        contents,
        config: {
          systemInstruction,
        },
      });

      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");

      for await (const chunk of stream) {
        const text = chunk.text;
        if (text) {
          res.write(`data: ${JSON.stringify({ text })}\n\n`);
        }
      }
      res.write("data: [DONE]\n\n");
      res.end();
    } catch (cause) {
      const failure = getGeminiFailure(cause);
      if (!res.headersSent) {
        res.status(failure.status).json({ error: failure.message });
      } else {
        res.write(`data: ${JSON.stringify({ error: failure.message })}\n\n`);
        res.end();
      }
    }
  });

  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "not_found", message: "API endpoint not available in standalone mode." });
  });

  if (process.env.NODE_ENV === "production") {
    const distDir = path.resolve(__dirname, "frontend", "dist");
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`NoorFinance API server running on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
