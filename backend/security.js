function parseAllowedOrigins(envValue = process.env.ALLOWED_ORIGINS || "") {
  return new Set(
    envValue
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean)
  );
}

function isLocalDevOrigin(origin) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

function createCorsMiddleware({
  allowedOrigins = parseAllowedOrigins(),
  allowLocalDev = process.env.NODE_ENV !== "production"
} = {}) {
  return function corsMiddleware(req, res, next) {
    const origin = req.headers.origin;
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Client-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");

    if (origin) {
      const hostOrigin = req.headers.host
        ? `${req.protocol || "http"}://${req.headers.host}`
        : "";
      const isAllowed =
        origin === hostOrigin ||
        allowedOrigins.has(origin) ||
        (allowLocalDev && isLocalDevOrigin(origin));

      if (isAllowed) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
      } else if (req.method === "OPTIONS") {
        return res.status(403).json({ error: "Origin not allowed by CORS policy." });
      }
    }

    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    next();
  };
}

function securityHeadersMiddleware(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
}

function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
  message = "Too many attempts. Please wait a few minutes and try again.",
  keyFn = (req) => `${req.ip || "unknown"}:${req.path}`
} = {}) {
  const buckets = new Map();
  const cleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (now >= entry.resetAt) buckets.delete(key);
    }
  }, Math.min(windowMs, 5 * 60 * 1000));
  if (typeof cleanupInterval.unref === "function") cleanupInterval.unref();

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const key = keyFn(req);
    let entry = buckets.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }
    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    if (entry.count > max) {
      const retryAfterSeconds = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({ error: message });
    }
    next();
  };
}

function getSessionSecret() {
  const secret = process.env.SESSION_SECRET;
  const isWeak = !secret || secret === "change-this-demo-secret" || secret.length < 16;
  if (process.env.NODE_ENV === "production" && isWeak) {
    throw new Error("Set SESSION_SECRET to a strong random value (16+ characters) in production.");
  }
  return secret || "change-this-demo-secret";
}

module.exports = {
  createCorsMiddleware,
  createRateLimiter,
  getSessionSecret,
  parseAllowedOrigins,
  securityHeadersMiddleware
};
