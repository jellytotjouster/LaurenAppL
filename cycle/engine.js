// Cycle maths and predictions. Pure functions, no DOM, so they can be tested on their own.

const DAY = 864e5;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const utc = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

export const METRICS = ["mood", "energy", "focus"];
export const PAIN = "Cramps or pain";
export const toISO = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const todayISO = () => toISO(new Date());
export const isISO = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s));
export const diff = (a, b) => Math.round((utc(a) - utc(b)) / DAY);
export const addDays = (s, n) => new Date(utc(s) + n * DAY).toISOString().slice(0, 10);

// A period start is a bleeding day at least 15 days after the previous start.
export function periodStarts(logs, settings) {
  const cand = Object.keys(logs).filter((d) => isISO(d) && logs[d] && logs[d].flow);
  if (settings && isISO(settings.lastStart)) cand.push(settings.lastStart);
  cand.sort();
  const out = [];
  for (const d of cand) if (!out.length || diff(d, out[out.length - 1]) >= 15) out.push(d);
  return out;
}

// Her stated length is the starting point; real cycles pull it towards what actually happens.
export function cycleLength(starts, settings) {
  const prior = clamp(Math.round(Number(settings && settings.cycleLength) || 27), 18, 45);
  const gaps = [];
  for (let i = 1; i < starts.length; i++) {
    const n = diff(starts[i], starts[i - 1]);
    if (n >= 18 && n <= 45) gaps.push(n);
  }
  const recent = gaps.slice(-6);
  if (!recent.length) return prior;
  return Math.round((prior + recent.reduce((a, b) => a + b, 0)) / (1 + recent.length));
}

export const periodLength = (settings) => clamp(Math.round(Number(settings && settings.periodLength) || 5), 2, 9);

const wrap = (date, anchor, L) => {
  const off = diff(date, anchor);
  const k = Math.floor(off / L);
  return { start: addDays(anchor, k * L), day: off - k * L + 1, len: L, predicted: true, late: false };
};

// Where a date sits: which cycle, which day of it, and how long that cycle is (or is expected to be).
export function locate(date, starts, L, today) {
  if (!starts.length) return null;
  if (date < starts[0]) return wrap(date, starts[0], L);
  let i = starts.length - 1;
  while (starts[i] > date) i--;
  const s = starts[i];
  if (i < starts.length - 1) {
    const len = diff(starts[i + 1], s);
    if (len <= 45) return { start: s, day: diff(date, s) + 1, len, predicted: false, late: false };
    return wrap(date, s, L); // a long gap in logging: fall back to the usual length
  }
  const off = diff(date, s);
  const todayOff = diff(today, s);
  if (off < L) return { start: s, day: off + 1, len: L, predicted: date > today, late: false };
  if (todayOff >= L + 21) return wrap(date, s, L); // logging stopped a while ago
  if (date <= today) return { start: s, day: off + 1, len: L, predicted: false, late: true };
  const next = todayOff >= L ? addDays(today, 1) : addDays(s, L);
  return wrap(date, next, L);
}

export function nextPeriod(starts, L, today) {
  if (!starts.length) return null;
  const s = starts[starts.length - 1];
  const off = diff(today, s);
  if (off < L) return { date: addDays(s, L), inDays: L - off, lateBy: 0 };
  if (off < L + 21) return { date: null, inDays: 0, lateBy: off - L + 1 };
  const w = wrap(today, s, L);
  return { date: addDays(w.start, L), inDays: L - w.day + 1, lateBy: 0 };
}

// Ovulation is counted back from the next period, because the second half is the steadier half.
export const ovulationDay = (len, P) => Math.max(P + 3, len - 14);

export const PHASES = ["menstrual", "follicular", "ovulatory", "luteal", "premenstrual"];
export function phaseOf(day, len, P) {
  const ov = ovulationDay(len, P);
  if (day <= P) return "menstrual";
  if (day <= ov - 2) return "follicular";
  if (day <= ov + 1) return "ovulatory";
  if (day <= len - 6) return "luteal";
  return "premenstrual";
}

// Textbook starting curve, 1 (low) to 5 (high). Deliberately rough: see the research notes on the page.
export function baseline(day, len, P) {
  const ov = ovulationDay(len, P);
  // Lowest at the very end of the cycle and the first days of the period, best in the week after,
  // a wobble just after ovulation, and a steadier patch mid-luteal (see the research notes).
  const pts = [
    [1, 2.2, 2.0, 2.2],
    [P, 2.9, 2.8, 2.9],
    [ov - 3, 4.2, 4.2, 4.2],
    [ov, 4.2, 4.5, 3.7],
    [ov + 3, 3.5, 3.6, 3.3],
    [len - 7, 3.7, 3.4, 3.7],
    [len - 2, 2.6, 2.6, 2.4],
    [len, 2.3, 2.3, 2.2],
  ].sort((a, b) => a[0] - b[0]);
  const d = clamp(day, 1, len);
  let lo = pts[0];
  let hi = pts[pts.length - 1];
  for (let i = 0; i < pts.length - 1; i++) {
    if (d >= pts[i][0] && d <= pts[i + 1][0]) {
      lo = pts[i];
      hi = pts[i + 1];
      break;
    }
  }
  const t = hi[0] === lo[0] ? 0 : (d - lo[0]) / (hi[0] - lo[0]);
  const mix = (i) => lo[i] + (hi[i] - lo[i]) * t;
  return { mood: mix(1), energy: mix(2), focus: mix(3) };
}

// First half is matched by days since the period started, second half by days until the next one.
const posKey = (loc, P) => {
  const ov = ovulationDay(loc.len, P);
  return loc.day <= ov ? { k: "s", v: loc.day } : { k: "e", v: Math.max(0, loc.len - loc.day) };
};
const hasScores = (log) => log && METRICS.some((m) => typeof log[m] === "number");

export function buildModel(logs, settings, today) {
  const starts = periodStarts(logs, settings);
  const L = cycleLength(starts, settings);
  const P = periodLength(settings);
  const loc = (d) => locate(d, starts, L, today);
  const hasAny = (log) => log && (hasScores(log) || log.flow || (log.tags || []).length || log.note);
  const all = Object.keys(logs)
    .filter((d) => isISO(d) && d <= today && hasAny(logs[d]))
    .sort()
    .map((d) => ({ date: d, log: logs[d], loc: loc(d) }))
    .filter((e) => e.loc)
    .map((e) => ({ ...e, key: posKey(e.loc, P), phase: phaseOf(e.loc.day, e.loc.len, P) }));
  const entries = all.filter((e) => hasScores(e.log));

  const PRIOR = 1.5; // how many logged days the textbook curve is worth

  function predict(date) {
    const l = loc(date);
    if (!l) return null;
    const base = baseline(l.day, l.len, P);
    const key = posKey(l, P);
    const sum = { mood: 0, energy: 0, focus: 0 };
    const wt = { mood: 0, energy: 0, focus: 0 };
    let n = 0;
    let lastCycle = null;
    const painIn = new Set();
    let painLast = false;
    for (const e of all) {
      if (e.loc.start === l.start || e.date >= date || e.key.k !== key.k) continue;
      const dv = Math.abs(e.key.v - key.v);
      if (dv > 1) continue;
      const ago = Math.max(1, Math.round(diff(l.start, e.loc.start) / L));
      const w = (dv === 0 ? 1 : 0.6) * (ago === 1 ? 1 : ago === 2 ? 0.8 : 0.6);
      if (hasScores(e.log)) n++;
      for (const m of METRICS) {
        if (typeof e.log[m] === "number") {
          sum[m] += w * e.log[m];
          wt[m] += w;
        }
      }
      if ((e.log.tags || []).includes(PAIN)) {
        painIn.add(e.loc.start);
        if (ago === 1) painLast = true;
      }
      if (ago === 1 && (!lastCycle || dv < lastCycle.dv)) lastCycle = { ...e, dv };
    }
    const score = {};
    for (const m of METRICS) score[m] = (PRIOR * base[m] + sum[m]) / (PRIOR + wt[m]);
    return { date, loc: l, phase: phaseOf(l.day, l.len, P), score, base, n, lastCycle, pain: { cycles: painIn.size, last: painLast } };
  }

  return { starts, L, P, entries, loc, predict, next: nextPeriod(starts, L, today), today };
}

export const overall = (s) => s.mood * 0.4 + s.energy * 0.3 + s.focus * 0.3;

export function weather(score, phase) {
  const o = overall(score);
  const type = o >= 4.1 ? "sunny" : o >= 3.5 ? "spells" : o >= 3.0 ? "cloudy" : o >= 2.5 ? "showers" : "stormy";
  return { type, windy: phase === "ovulatory", overall: o };
}

// What her own log says, once there is enough of it.
export function patterns(model) {
  const out = { phases: [], tags: [], total: model.entries.length };
  const avg = (list, m) => {
    const v = list.map((e) => e.log[m]).filter((x) => typeof x === "number");
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  for (const p of PHASES) {
    const list = model.entries.filter((e) => e.phase === p);
    if (list.length >= 3) out.phases.push({ phase: p, n: list.length, mood: avg(list, "mood"), energy: avg(list, "energy"), focus: avg(list, "focus") });
  }
  const tags = {};
  for (const e of model.entries) for (const t of e.log.tags || []) (tags[t] = tags[t] || []).push(e);
  for (const t of Object.keys(tags)) {
    const withTag = tags[t];
    const without = model.entries.filter((e) => !(e.log.tags || []).includes(t));
    const a = avg(withTag, "mood");
    const b = avg(without, "mood");
    if (withTag.length >= 3 && without.length >= 3 && a !== null && b !== null && Math.abs(a - b) >= 0.5) {
      out.tags.push({ tag: t, n: withTag.length, delta: a - b });
    }
  }
  return out;
}
