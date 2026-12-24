import { createPublicKey, verify } from "node:crypto";

const b64 = (s) => Buffer.from(s, "base64url");

export function decodeUnverified(jwt) {
  const [h, p] = jwt.split(".");
  return { header: JSON.parse(b64(h).toString()), payload: JSON.parse(b64(p).toString()) };
}

/** Verify an RS256 JWT against a JWKS and check iss, aud, exp and (optionally) nonce. */
export function verifyJwt(jwt, jwks, { issuer, audience, nonce }) {
  const parts = jwt.split(".");
  if (parts.length !== 3) throw new Error("malformed token");
  const { header, payload } = decodeUnverified(jwt);
  if (header.alg !== "RS256") throw new Error("unexpected alg");
  const jwk = jwks.keys.find((k) => k.kid === header.kid) ?? (jwks.keys.length === 1 ? jwks.keys[0] : null);
  if (!jwk) throw new Error("no matching key");
  const ok = verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk, format: "jwk" }), b64(parts[2]));
  if (!ok) throw new Error("bad signature");
  if (payload.iss !== issuer) throw new Error("bad issuer");
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(audience)) throw new Error("bad audience");
  if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) throw new Error("expired");
  if (nonce !== undefined && payload.nonce !== nonce) throw new Error("bad nonce");
  return payload;
}
