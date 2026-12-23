const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const {
  createCorsMiddleware,
  createRateLimiter,
  getSessionSecret,
  securityHeadersMiddleware
} = require("../backend/security");

const originalEnv = process.env.NODE_ENV;
const originalSecret = process.env.SESSION_SECRET;

afterEach(() => {
  if (originalEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalEnv;
  if (originalSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = originalSecret;
});

function mockRes() {
  const headers = {};
  return {
    statusCode: 200,
    headers,
    body: undefined,
    setHeader(name, value) { headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    sendStatus(code) { this.statusCode = code; return this; }
  };
}

test("CORS allows allowlisted origin with credentials and rejects untrusted preflight", () => {
  const middleware = createCorsMiddleware({
    allowedOrigins: new Set(["https://erp.example.com"]),
    allowLocalDev: false
  });

  const allowedRes = mockRes();
  let nextCalled = false;
  middleware(
    { method: "GET", headers: { origin: "https://erp.example.com", host: "api.example.com" }, protocol: "https" },
    allowedRes,
    () => { nextCalled = true; }
  );
  assert.equal(nextCalled, true);
  assert.equal(allowedRes.headers["Access-Control-Allow-Origin"], "https://erp.example.com");
  assert.equal(allowedRes.headers["Access-Control-Allow-Credentials"], "true");

  const blockedRes = mockRes();
  let blockedNext = false;
  middleware(
    { method: "OPTIONS", headers: { origin: "https://evil.example.com", host: "api.example.com" }, protocol: "https" },
    blockedRes,
    () => { blockedNext = true; }
  );
  assert.equal(blockedNext, false);
  assert.equal(blockedRes.statusCode, 403);
  assert.equal(blockedRes.headers["Access-Control-Allow-Origin"], undefined);
});

test("CORS allows localhost only when allowLocalDev is true", () => {
  const devCors = createCorsMiddleware({ allowedOrigins: new Set(), allowLocalDev: true });
  const devRes = mockRes();
  devCors(
    { method: "GET", headers: { origin: "http://localhost:8081", host: "localhost:3000" }, protocol: "http" },
    devRes,
    () => {}
  );
  assert.equal(devRes.headers["Access-Control-Allow-Origin"], "http://localhost:8081");

  const prodCors = createCorsMiddleware({ allowedOrigins: new Set(), allowLocalDev: false });
  const prodRes = mockRes();
  prodCors(
    { method: "GET", headers: { origin: "http://localhost:8081", host: "erp.example.com" }, protocol: "https" },
    prodRes,
    () => {}
  );
  assert.equal(prodRes.headers["Access-Control-Allow-Origin"], undefined);
});

test("rate limiter blocks requests after max attempts", () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 2 });
  const req = { ip: "127.0.0.1", path: "/api/login" };

  for (let i = 0; i < 2; i += 1) {
    const res = mockRes();
    let passed = false;
    limiter(req, res, () => { passed = true; });
    assert.equal(passed, true);
  }

  const blocked = mockRes();
  let passed = false;
  limiter(req, blocked, () => { passed = true; });
  assert.equal(passed, false);
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers["Retry-After"]) > 0);
});

test("securityHeadersMiddleware sets standard hardening headers", () => {
  const res = mockRes();
  let passed = false;
  securityHeadersMiddleware({}, res, () => { passed = true; });
  assert.equal(passed, true);
  assert.equal(res.headers["X-Content-Type-Options"], "nosniff");
  assert.equal(res.headers["X-Frame-Options"], "SAMEORIGIN");
  assert.equal(res.headers["Referrer-Policy"], "strict-origin-when-cross-origin");
});

test("getSessionSecret enforces strong secret in production", () => {
  process.env.NODE_ENV = "production";
  delete process.env.SESSION_SECRET;
  assert.throws(() => getSessionSecret(), /SESSION_SECRET/);

  process.env.SESSION_SECRET = "change-this-demo-secret";
  assert.throws(() => getSessionSecret(), /SESSION_SECRET/);

  process.env.SESSION_SECRET = "super-strong-production-secret-12345";
  assert.equal(getSessionSecret(), "super-strong-production-secret-12345");
});
