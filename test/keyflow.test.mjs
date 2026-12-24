import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";

const GOOD = "good_key_0123456789abcdef";
let projects = [{ project_id: "proj-aaaa-1111", name: "Main" }];
const seen = [];
const fake = createServer((req, res) => {
  seen.push(req.url);
  const auth = req.headers.authorization;
  const send = (c, b) => { res.writeHead(c, { "Content-Type": "application/json" }); res.end(JSON.stringify(b)); };
  if (auth !== `Token ${GOOD}`) return send(401, { err_code: "INVALID_AUTH" });
  if (req.url.startsWith("/v1/projects/")) {
    if (req.url.includes("proj-denied")) return send(403, {});
    return send(200, { results: [{ hours: 2, requests: 5, agent_hours: 0, tts_characters: 0, grouping: { start: "2026-03-01", models: ["6b28e919-8427-4f32-9847-492e2efd7daf", "2187e11a-3532-4498-b076-81fa530bdd49"], method: "streaming", feature_set: "diarize", endpoint: "listen" } }] });
  }
  if (req.url === "/v1/projects") return send(200, { projects });
  if (req.url.startsWith("/v1/models")) return send(200, { stt: [{ name: "nova-3", canonical_name: "nova-3", uuid: "6b28e919-8427-4f32-9847-492e2efd7daf" }] });
  send(404, {});
});
fake.listen(0); await once(fake, "listening");
const server = spawn("node", ["src/server.mjs"], { env: { ...process.env, PORT: "5199", BASE_PATH: "", DEEPGRAM_API: `http://127.0.0.1:${fake.address().port}`, DX_ID_CLIENT_SECRET: "" }, stdio: ["ignore", "pipe", "inherit"] });
await once(server.stdout, "data");
test.after(() => { server.kill(); fake.close(); });

const post = (body) => fetch("http://127.0.0.1:5199/api/rewind", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": String(Math.random()) }, body: JSON.stringify(body) });

test("a good key builds a rewind and the key is not echoed", async () => {
  const r = await post({ key: GOOD });
  const text = await r.text();
  assert.equal(r.status, 200);
  assert.ok(!text.includes(GOOD));
  assert.equal(JSON.parse(text).data.hours, 2);
  assert.equal(r.headers.get("cache-control"), "no-store");
});
test("a bad key is rejected with a plain message", async () => {
  const r = await post({ key: "bad_key_0123456789abcdef" });
  assert.equal(r.status, 401);
});
test("malformed keys never reach Deepgram", async () => {
  const before = seen.length;
  assert.equal((await post({ key: "short" })).status, 400);
  assert.equal((await post({ key: "has spaces in it 0123456789" })).status, 400);
  assert.equal(seen.length, before);
});
test("several projects ask the user to choose", async () => {
  projects = [{ project_id: "proj-aaaa-1111", name: "A" }, { project_id: "proj-bbbb-2222", name: "B" }];
  const j = await (await post({ key: GOOD })).json();
  assert.equal(j.choose.length, 2);
  const ok = await post({ key: GOOD, projectId: "proj-bbbb-2222" });
  assert.equal(ok.status, 200);
});
test("a key without usage access gets a scope hint", async () => {
  const r = await post({ key: GOOD, projectId: "proj-denied-1" });
  assert.equal(r.status, 403);
  assert.match((await r.json()).error, /Member role/);
});
test("the session endpoint stays empty in key mode", async () => {
  const r = await fetch("http://127.0.0.1:5199/api/rewind");
  assert.equal(r.status, 401);
});

test("model IDs become names, and unknown IDs become Custom model", async () => {
  const r = await post({ key: GOOD, projectId: "proj-aaaa-1111" });
  const { data } = await r.json();
  const names = data.models.map((m) => m[0]);
  assert.ok(names.includes("Nova-3"));
  assert.ok(names.includes("Custom model"));
  assert.ok(!names.some((n) => /[0-9a-f]{8}-/.test(n)));
});
