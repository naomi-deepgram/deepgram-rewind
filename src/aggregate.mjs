// Turns usage-breakdown responses into the numbers the Rewind cards show.
// Input rows follow GET /v1/projects/{id}/usage/breakdown: { hours, agent_hours, requests, tts_characters, grouping: { start, models, method, feature_set, endpoint } }

const sum = (rows, k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

function topShares(map, n) {
  const total = [...map.values()].reduce((a, b) => a + b, 0);
  const sorted = [...map.entries()].sort((a, b) => b[1] - a[1]);
  const head = sorted.slice(0, n);
  const rest = sorted.slice(n).reduce((a, [, v]) => a + v, 0);
  const out = head.map(([name, v]) => [name, pct(v, total)]);
  if (rest > 0) out.push(["other", pct(rest, total)]);
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// "nova-3" -> "Nova-3", "nova-2-medical" -> "Nova-2 Medical", "aura-2-zeus-en" -> "Aura-2 Zeus"
export function prettyModel(raw) {
  const parts = String(raw).trim().split(/[-_\s]+/).filter(Boolean);
  if (parts.length > 2 && /^[a-z]{2}$/i.test(parts.at(-1))) parts.pop();
  if (!parts.length) return "Custom model";
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
  let head = cap(parts.shift());
  if (parts.length && /^\d+(\.\d+)?$/.test(parts[0])) head += "-" + parts.shift();
  return [head, ...parts.map(cap)].join(" ");
}

// Model IDs come back from usage as UUIDs for many models. `names` maps uuid -> name.
export function modelLabel(raw, names = {}) {
  const key = String(raw);
  if (names[key]) return prettyModel(names[key]);
  if (UUID.test(key)) return "Custom model";
  if (key === "unknown") return "Other models";
  return prettyModel(key);
}

export function buildRewind({ year, byModel, byMethod, byFeature, byEndpoint, prev, names = {} }) {
  const hours = sum(byModel, "hours");
  const requests = sum(byModel, "requests");

  const months = Array(12).fill(0);
  for (const r of byModel) {
    const d = r.grouping?.start;
    if (d && d.startsWith(String(year))) months[Number(d.slice(5, 7)) - 1] += Number(r.hours) || 0;
  }
  const peak = Math.max(...months);
  const peakIdx = peak > 0 ? months.indexOf(peak) : -1;

  const models = new Map();
  for (const r of byModel) {
    for (const m of r.grouping?.models?.length ? r.grouping.models : ["unknown"]) {
      const label = modelLabel(m, names);
      models.set(label, (models.get(label) ?? 0) + (Number(r.requests) || 0));
    }
  }

  const methodHours = { streaming: 0, batch: 0 };
  for (const r of byMethod) methodHours[r.grouping?.method === "streaming" ? "streaming" : "batch"] += Number(r.hours) || 0;
  const methodTotal = methodHours.streaming + methodHours.batch;

  const features = new Map();
  for (const r of byFeature) {
    for (const f of String(r.grouping?.feature_set ?? "").split(/[,\s]+/).filter(Boolean)) {
      features.set(f, (features.get(f) ?? 0) + (Number(r.requests) || 0));
    }
  }

  const products = new Map();
  for (const r of byEndpoint) {
    const e = r.grouping?.endpoint;
    if (e) products.set(e, (products.get(e) ?? 0) + (Number(r.requests) || 0));
  }

  const prevHours = sum(prev, "hours");
  const firstDay = [...prev, ...byModel]
    .filter((r) => (Number(r.hours) || 0) + (Number(r.requests) || 0) > 0 && r.grouping?.start)
    .map((r) => r.grouping.start)
    .sort()[0];

  return {
    year,
    hours: Math.round(hours),
    requests,
    ttsCharacters: sum(byEndpoint, "tts_characters"),
    agentHours: Math.round(sum(byEndpoint, "agent_hours")),
    months: months.map((v) => (peak > 0 ? Math.round((v / peak) * 100) : 0)),
    peakMonth: peakIdx >= 0 ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][peakIdx] : null,
    models: topShares(models, 3),
    split: methodTotal > 0 ? [["Streaming", pct(methodHours.streaming, methodTotal)], ["Batch", pct(methodHours.batch, methodTotal)]] : [],
    features: [...features.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([f]) => f),
    products: topShares(products, 4),
    growth: prevHours > 0 ? Math.round((hours / prevHours - 1) * 100) : null,
    firstDay: firstDay ?? null,
  };
}
