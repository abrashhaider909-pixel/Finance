// Retired duplicate webhook route. The only payment webhook is /api/webhook/simple.
export default function handler(req, res) {
  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ ok: false, error: "Not found." }));
}
