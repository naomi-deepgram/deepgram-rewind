import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { verifyJwt, decodeUnverified } from "./jwt.mjs";
import { buildRewind } from "./aggregate.mjs";

const env = process.env;
const PORT = Number(env.PORT ?? 5173);
const BASE = (env.BASE_PATH ?? "").replace(/\/+$/, "");
const ISSUER = (env.DX_ID_ISSUER ?? "https://id.staging.dx.deepgram.com").replace(/\/+$/, "");
const CLIENT_ID = env.DX_ID_CLIENT_ID ?? "deepgram-rewind";
const CLIENT_SECRET = env.DX_ID_CLIENT_SECRET ?? "";
const REDIRECT_URI = env.REDIRECT_URI ?? `http://localhost:${PORT}${BASE}/auth/callback`;
const DG_API = (env.DEEPGRAM_API ?? "https://api.deepgram.com").replace(/\/+$/, "");
const SECURE = REDIRECT_URI.startsWith("https:");
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// In-memory sessions. A Deepgram key is never stored here: it is used once inside the callback, then dropped.
const sessions = new Map();
const TTL = 30 * 60 * 1000;
setInterval(() => { for (const [k, s] of sessions) if (s.at < Date.now() - TTL) sessions.delete(k); }, 60_000).unref();

const cookie = (req, name) => (req.headers.cookie ?? "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === name)?.[1];
const setSid = (res, sid, maxAge = TTL / 1000) =>
  res.setHeader("Set-Cookie", `rewind_sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${SECURE ? "; Secure" : ""}`);
const json = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(body)); };
const redirect = (res, to) => { res.writeHead(302, { Location: to, "Cache-Control": "no-store" }); res.end(); };
const b64u = (buf) => Buffer.from(buf).toString("base64url");

let discovery;
async function oidc() {
  discovery ??= await (await fetch(`${ISSUER}/.well-known/openid-configuration`)).json();
  return discovery;
}

async function dg(path, key) {
  const r = await fetch(`${DG_API}${path}`, { headers: { Authorization: `Token ${key}` } });
  if (!r.ok) throw Object.assign(new Error(`Deepgram API ${r.status} on ${path.split("?")[0]}`), { status: r.status, path: path.split("?")[0] });
  return r.json();
}

// uuid -> model name, from the public models list and the project's own (custom) models. Best effort.
async function modelNames(projectId, key) {
  const names = {};
  const add = (list) => { for (const m of list ?? []) if (m?.uuid) names[m.uuid] = m.canonical_name ?? m.name ?? ""; };
  const [pub, mine] = await Promise.allSettled([
    dg("/v1/models?include_outdated=true", key),
    dg(`/v1/projects/${encodeURIComponent(projectId)}/models?include_outdated=true`, key),
  ]);
  for (const r of [pub, mine]) if (r.status === "fulfilled") { add(r.value.stt); add(r.value.tts); }
  return names;
}

async function compile(projectId, key) {
  const year = new Date().getFullYear();
  const today = new Date().toISOString().slice(0, 10);
  const q = (start, end, extra = "") => `/v1/projects/${encodeURIComponent(projectId)}/usage/breakdown?start=${start}&end=${end}${extra}`;
  const cur = [`${year}-01-01`, today < `${year}-12-31` ? today : `${year}-12-31`];
  const prevRange = [`${year - 1}-01-01`, `${year - 1}-12-31`];
  const [byModel, byMethod, byFeature, byEndpoint, prev, names] = await Promise.all([
    dg(q(...cur, "&grouping=models"), key),
    dg(q(...cur, "&grouping=method"), key),
    dg(q(...cur, "&grouping=feature_set"), key),
    dg(q(...cur, "&grouping=endpoint"), key),
    dg(q(...prevRange), key),
    modelNames(projectId, key),
  ]);
  return buildRewind({ year, byModel: byModel.results, byMethod: byMethod.results, byFeature: byFeature.results, byEndpoint: byEndpoint.results, prev: prev.results, names });
}

// ---- Paste-an-API-key flow -------------------------------------------------
// The key arrives in a POST body, is used for the usage reads below, and is never stored, logged or sent back.
const attempts = new Map();
setInterval(() => attempts.clear(), 10 * 60_000).unref();
const tooMany = (req) => {
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",").pop().trim();
  const n = (attempts.get(ip) ?? 0) + 1;
  attempts.set(ip, n);
  return n > 20;
};
async function readJson(req, limit = 4096) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error("too large"), { status: 413 }); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw Object.assign(new Error("bad json"), { status: 400 }); }
}
const KEY_RE = /^[A-Za-z0-9_\-.]{16,200}$/;
const PROJECT_RE = /^[A-Za-z0-9-]{8,64}$/;

async function fromKey(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (tooMany(req)) return json(res, 429, { error: "Too many tries. Please wait a few minutes and try again." });
  let body;
  try { body = await readJson(req); } catch (e) { return json(res, e.status ?? 400, { error: "That request could not be read." }); }
  const key = String(body.key ?? "").trim();
  let projectId = String(body.projectId ?? "").trim();
  if (!KEY_RE.test(key)) return json(res, 400, { error: "That does not look like a Deepgram API key. Paste the whole key, with no spaces." });
  if (projectId && !PROJECT_RE.test(projectId)) return json(res, 400, { error: "That does not look like a project ID." });
  try {
    if (!projectId) {
      let list;
      try { list = (await dg("/v1/projects", key)).projects ?? []; }
      catch (e) {
        if (e.status === 401) return json(res, 401, { error: "Deepgram did not accept that key. Check it has not expired." });
        if (e.status === 403) return json(res, 400, { error: "This key cannot list your projects. Paste a project ID as well.", needProject: true });
        throw e;
      }
      if (list.length === 0) return json(res, 400, { error: "That key cannot see any projects. Paste a project ID as well.", needProject: true });
      if (list.length > 1) return json(res, 200, { choose: list.map((p) => ({ id: p.project_id, name: p.name ?? p.project_id })) });
      projectId = list[0].project_id;
    }
    const data = await compile(projectId, key);
    return json(res, 200, { data, name: null });
  } catch (e) {
    console.error("key flow failed:", e.status ?? "", e.path ?? e.message);
    if (e.status === 401) return json(res, 401, { error: "Deepgram did not accept that key. Check it has not expired." });
    if (e.status === 403) return json(res, 403, { error: "This key cannot read usage for that project. Create a new key with the Member role." });
    if (e.status === 404) return json(res, 404, { error: "We could not find that project. Check the project ID." });
    return json(res, 502, { error: "We could not build your Rewind. Please try again." });
  }
}

async function login(req, res) {
  if (!CLIENT_SECRET) return json(res, 503, { error: "Sign-in is not configured yet." });
  const cfg = await oidc();
  const sid = randomBytes(24).toString("base64url");
  const s = { at: Date.now(), state: b64u(randomBytes(16)), nonce: b64u(randomBytes(16)), verifier: b64u(randomBytes(32)) };
  sessions.set(sid, s);
  setSid(res, sid);
  const u = new URL(cfg.authorization_endpoint);
  Object.entries({
    response_type: "code", client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, scope: "openid profile email",
    state: s.state, nonce: s.nonce,
    // dx-id ignores PKCE for confidential clients (the secret protects the exchange); sent anyway as defence in depth.
    code_challenge: b64u(createHash("sha256").update(s.verifier).digest()), code_challenge_method: "S256",
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  redirect(res, u.toString());
}

async function callback(req, res, url) {
  const sid = cookie(req, "rewind_sid");
  const s = sessions.get(sid);
  const fail = (msg) => { if (sid) sessions.delete(sid); redirect(res, `${BASE}/?error=${encodeURIComponent(msg)}`); };
  if (!s || !s.state) return fail("Your sign-in expired. Please try again.");
  if (url.searchParams.get("error")) return fail("Sign-in was cancelled.");
  if (url.searchParams.get("state") !== s.state) return fail("Sign-in could not be verified. Please try again.");
  try {
    const cfg = await oidc();
    const tr = await fetch(cfg.token_endpoint, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code: url.searchParams.get("code") ?? "", redirect_uri: REDIRECT_URI, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, code_verifier: s.verifier }),
    });
    const tok = await tr.json();
    if (!tr.ok || !tok.dg_token) throw new Error(tok.error_description ?? tok.error ?? "no Deepgram credential returned");
    const jwks = await (await fetch(cfg.jwks_uri)).json();
    const id = verifyJwt(tok.id_token, jwks, { issuer: ISSUER, audience: CLIENT_ID, nonce: s.nonce });
    const access = verifyJwt(tok.access_token, jwks, { issuer: ISSUER, audience: CLIENT_ID });
    if (!access.pid) throw new Error("no project selected");
    const data = await compile(access.pid, tok.dg_token); // the key goes out of scope here
    sessions.set(sid, { at: Date.now(), data, name: id.given_name ?? id.name ?? null });
    redirect(res, `${BASE}/`);
  } catch (e) {
    console.error("callback failed:", e.message);
    fail("We could not build your Rewind. Please try again.");
  }
}

const files = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/wordmark.svg": ["../public/wordmark.svg", "image/svg+xml"],
};

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    let path = url.pathname;
    if (path === "/healthz") { res.writeHead(200, { "Content-Type": "text/plain" }); return res.end("ok"); }
    if (BASE && (path === BASE)) return redirect(res, `${BASE}/`);
    if (BASE && path.startsWith(`${BASE}/`)) path = path.slice(BASE.length);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (path === "/auth/login") return await login(req, res);
    if (path === "/auth/callback") return await callback(req, res, url);
    if (path === "/auth/logout") { sessions.delete(cookie(req, "rewind_sid")); return redirect(res, `${BASE}/`); }
    if (path === "/api/rewind" && req.method === "POST") return await fromKey(req, res);
    if (path === "/api/status") {
      const s = sessions.get(cookie(req, "rewind_sid"));
      return json(res, 200, { configured: Boolean(CLIENT_SECRET), keyMode: true, signedIn: Boolean(s?.data), name: s?.name ?? null });
    }
    if (path === "/api/rewind") {
      const s = sessions.get(cookie(req, "rewind_sid"));
      return s?.data ? json(res, 200, { data: s.data, name: s.name }) : json(res, 401, { error: "Not signed in" });
    }
    if (path === "/wordmark.svg") {
      let svg = await readFile(here("../public/wordmark.svg"), "utf8");
      if (url.searchParams.get("tone") === "light") svg = svg.replaceAll("#1d1d1d", "#fcfaf8");
      res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600" });
      return res.end(svg);
    }
    if (path === "/cards.js" || path === "/export.js") {
      res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(await readFile(here(`../public${path}`)));
    }
    if (path === "/") {
      res.writeHead(200, { "Content-Type": files["/"][1], "Cache-Control": "no-store" });
      return res.end(await readFile(here("index.html")));
    }
    json(res, 404, { error: "Not found" });
  } catch (e) {
    console.error(e);
    json(res, 500, { error: "Something went wrong" });
  }
}).listen(PORT, env.HOST ?? "0.0.0.0", () => console.log(`Rewind on :${PORT}${BASE} (sign-in ${CLIENT_SECRET ? "configured" : "not configured: key mode only"})`));
