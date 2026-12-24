import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createSign } from "node:crypto";
import { buildRewind, prettyModel } from "../src/aggregate.mjs";
import { verifyJwt } from "../src/jwt.mjs";

const row = (start, hours, requests, g = {}) => ({ hours, requests, agent_hours: 0, tts_characters: 0, grouping: { start, ...g } });

test("aggregates months, shares, growth", () => {
  const r = buildRewind({
    year: 2026,
    byModel: [row("2026-01-05", 10, 100, { models: ["nova-3"] }), row("2026-03-02", 30, 300, { models: ["nova-3"] }), row("2026-03-03", 10, 100, { models: ["flux"] })],
    byMethod: [row("2026-01-05", 30, 0, { method: "streaming" }), row("2026-03-02", 20, 0, { method: "async" })],
    byFeature: [row("2026-01-05", 1, 5, { feature_set: "smart_format,diarize" }), row("2026-01-06", 1, 2, { feature_set: "diarize" })],
    byEndpoint: [row("2026-01-05", 1, 9, { endpoint: "listen" })],
    prev: [row("2025-06-01", 25, 10)],
  });
  assert.equal(r.hours, 50);
  assert.equal(r.peakMonth, "Mar");
  assert.equal(r.months[2], 100);
  assert.deepEqual(r.models[0], ["Nova-3", 80]);
  assert.deepEqual(r.split, [["Streaming", 60], ["Batch", 40]]);
  assert.equal(r.features[0], "diarize");
  assert.equal(r.growth, 100);
  assert.equal(r.firstDay, "2025-06-01");
});

test("empty usage does not divide by zero", () => {
  const r = buildRewind({ year: 2026, byModel: [], byMethod: [], byFeature: [], byEndpoint: [], prev: [] });
  assert.equal(r.hours, 0); assert.equal(r.peakMonth, null); assert.equal(r.growth, null); assert.deepEqual(r.split, []);
});

test("jwt verification checks signature, audience and nonce", () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwks = { keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k" }] };
  const mk = (claims) => { const h = Buffer.from(JSON.stringify({ alg: "RS256", kid: "k" })).toString("base64url"); const p = Buffer.from(JSON.stringify(claims)).toString("base64url"); return `${h}.${p}.${createSign("RSA-SHA256").update(`${h}.${p}`).sign(privateKey).toString("base64url")}`; };
  const c = { iss: "i", aud: "a", exp: Math.floor(Date.now() / 1000) + 60, nonce: "n" };
  assert.equal(verifyJwt(mk(c), jwks, { issuer: "i", audience: "a", nonce: "n" }).nonce, "n");
  assert.throws(() => verifyJwt(mk(c), jwks, { issuer: "i", audience: "x" }), /audience/);
  assert.throws(() => verifyJwt(mk(c), jwks, { issuer: "i", audience: "a", nonce: "z" }), /nonce/);
  assert.throws(() => verifyJwt(mk(c).slice(0, -4) + "AAAA", jwks, { issuer: "i", audience: "a" }), /signature/);
});

test("prettyModel", () => {
  assert.equal(prettyModel("nova-3"), "Nova-3");
  assert.equal(prettyModel("nova-2-medical"), "Nova-2 Medical");
  assert.equal(prettyModel("aura-2-zeus-en"), "Aura-2 Zeus");
  assert.equal(prettyModel("flux"), "Flux");
});
