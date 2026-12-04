const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const allowedOrigins = new Set(["https://www.busnetua.it", "https://busnetua.it"]);

export default async function visitorGeography(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!allowedOrigins.has(req.headers.origin)) return res.status(403).json({ error: "Origin not allowed" });
  if (typeof req.headers["content-type"] !== "string"
      || req.headers["content-type"].split(";")[0].trim().toLowerCase() !== "application/json") {
    return res.status(415).json({ error: "Content-Type must be application/json" });
  }
  const { sessionId, consentVersion } = req.body ?? {};
  if (typeof sessionId !== "string" || !uuidPattern.test(sessionId)
      || typeof consentVersion !== "string" || consentVersion.length > 64
      || !consentVersion.endsWith(".geo-v1")) {
    return res.status(400).json({ error: "Invalid request" });
  }
  const secret = process.env.BUSNET_GEO_SHARED_SECRET;
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const apiKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!secret || secret.length < 32 || !supabaseUrl || !apiKey) {
    console.error("Visitor geography is not configured");
    return res.status(503).json({ error: "Geography unavailable" });
  }

  const countryHeader = req.headers["x-vercel-ip-country"];
  const cityHeader = req.headers["x-vercel-ip-city"];
  const country = typeof countryHeader === "string" && /^[A-Z]{2}$/.test(countryHeader) ? countryHeader : null;
  let city = null;
  if (typeof cityHeader === "string" && cityHeader.length <= 900) {
    try {
      const decoded = decodeURIComponent(cityHeader).trim();
      if (decoded.length <= 100 && decoded && !/[\u0000-\u001f\u007f]/.test(decoded)) city = decoded;
    } catch (error) {
      console.error("Invalid visitor city header", { errorType: error instanceof Error ? error.name : "unknown" });
    }
  }
  if (!country && !city) return res.status(204).end();

  try {
    const response = await fetch(`${supabaseUrl.replace(/\/+$/, "")}/functions/v1/marketing-events`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: apiKey, "x-busnet-geo-secret": secret },
      body: JSON.stringify({ type: "visitor_geography", sessionId, consentVersion, country, city }),
    });
    if (!response.ok) {
      console.error("Visitor geography write failed", { status: response.status });
      return res.status(503).json({ error: "Geography unavailable" });
    }
    return res.status(204).end();
  } catch (error) {
    console.error("Visitor geography request failed", { errorType: error instanceof Error ? error.name : "unknown" });
    return res.status(503).json({ error: "Geography unavailable" });
  }
}
