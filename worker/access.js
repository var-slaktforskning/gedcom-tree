// Verify Cloudflare Access JWT on /api/chat. Static Assets Workers do not
// receive ctx.access, so the Worker checks Cf-Access-Jwt-Assertion itself.
// Reads ACCESS_TEAM_DOMAIN from env (fails closed if unset).

let cachedDomain = "";
let cachedKeys = null;
let cachedAt = 0;
let lastForcedRefresh = 0;

function jsonError(message, status) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function b64urlToBytes(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function decodeJson(part) {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(part)));
}

async function loadKeys(teamDomain, force = false) {
  const now = Date.now();
  if (cachedDomain !== teamDomain) {
    cachedDomain = teamDomain;
    cachedKeys = null;
    cachedAt = 0;
    lastForcedRefresh = 0;
  }
  if (!force && cachedKeys && now - cachedAt < 60 * 60 * 1000) return cachedKeys;
  if (force && cachedKeys && now - lastForcedRefresh < 60 * 1000) return cachedKeys;
  const response = await fetch(`${teamDomain}/cdn-cgi/access/certs`);
  if (!response.ok) throw new Error("certs");
  const body = await response.json();
  cachedKeys = Array.isArray(body.keys) ? body.keys : [];
  cachedAt = now;
  if (force) lastForcedRefresh = now;
  return cachedKeys;
}

async function findJwk(teamDomain, kid) {
  const keys = await loadKeys(teamDomain);
  const current = keys.find((key) => key.kid === kid);
  if (current) return current;
  const refreshed = await loadKeys(teamDomain, true);
  return refreshed.find((key) => key.kid === kid) || null;
}

export async function verifyJwt(token, env) {
  const teamDomain = String(env?.ACCESS_TEAM_DOMAIN || "").replace(/\/+$/, "");
  if (!teamDomain) return null;
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const header = decodeJson(parts[0]);
  const payload = decodeJson(parts[1]);
  if (header.alg !== "RS256" || !header.kid) return null;
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp < now - 30) return null;
  if (payload.nbf && payload.nbf > now + 30) return null;
  if (payload.iss !== teamDomain) return null;
  if (env.ACCESS_AUD) {
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!aud.includes(env.ACCESS_AUD)) return null;
  }
  const jwk = await findJwk(teamDomain, header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlToBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  return ok ? payload : null;
}

export async function requireAccess(request, env, ctx) {
  if (ctx?.access) return { ok: true, identity: "access" };
  const token = request.headers.get("Cf-Access-Jwt-Assertion") || request.headers.get("cf-access-jwt-assertion");
  if (!token) return { ok: false, response: jsonError("Logga in för att fråga arkivet.", 401) };
  try {
    const payload = await verifyJwt(token, env);
    if (!payload) return { ok: false, response: jsonError("Inloggningen kunde inte bekräftas.", 403) };
    return { ok: true, identity: payload.email || payload.sub || "access" };
  } catch {
    return { ok: false, response: jsonError("Inloggningen kunde inte bekräftas.", 403) };
  }
}

const memoryHits = new Map();

export async function rateLimit(request, env, identity) {
  const ip = request.headers.get("cf-connecting-ip") || "local";
  const key = `${identity || "anon"}:${ip}`.slice(0, 120);
  if (env.CHAT_RATE_LIMIT?.limit) {
    const result = await env.CHAT_RATE_LIMIT.limit({ key });
    return result.success ? { ok: true } : { ok: false };
  }
  const now = Date.now();
  const windowMs = 60_000;
  const current = memoryHits.get(key) || [];
  const recent = current.filter((stamp) => now - stamp < windowMs);
  if (recent.length >= 8) {
    memoryHits.set(key, recent);
    return { ok: false };
  }
  recent.push(now);
  memoryHits.set(key, recent);
  return { ok: true };
}
