// Robots, races and the truth test. No dependencies; same code in the browser and in Node.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.Core = make(); })(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 6;                       // 4-hour candles in a day
  const COST = { fee: 0.001, slip: 0.0005 };  // per side: exchange fee and the price moving against you

  function parse(csv) {
    const L = csv.trim().split('\n'), n = L.length, d = { n, t: new Float64Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n), memo: {} };
    for (let i = 0; i < n; i++) { const p = L[i].split(','); d.t[i] = +p[0]; d.o[i] = +p[1]; d.h[i] = +p[2]; d.l[i] = +p[3]; d.c[i] = +p[4]; }
    return d;
  }
  function rng(seed) { let s = (seed >>> 0) || 1; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const memo = (d, k, f) => d.memo[k] || (d.memo[k] = f());

  /* ---------- what a robot can see at the close of candle i ---------- */
  const sma = (d, k) => memo(d, 'sma' + k, () => { const a = new Float64Array(d.n).fill(NaN); let s = 0; for (let i = 0; i < d.n; i++) { s += d.c[i]; if (i >= k) s -= d.c[i - k]; if (i >= k - 1) a[i] = s / k; } return a; });
  const rsi = (d, k) => memo(d, 'rsi' + k, () => { const a = new Float64Array(d.n).fill(NaN); let g = 0, l = 0; for (let i = 1; i < d.n; i++) { const x = d.c[i] - d.c[i - 1], u = Math.max(x, 0), v = Math.max(-x, 0); if (i <= k) { g += u / k; l += v / k; } else { g = (g * (k - 1) + u) / k; l = (l * (k - 1) + v) / k; } if (i >= k) a[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } return a; });
  // Highest / lowest close of the k candles BEFORE i.
  const edge = (d, k, sign) => memo(d, 'edge' + sign + k, () => { const a = new Float64Array(d.n).fill(NaN), q = []; let head = 0; for (let i = 0; i < d.n; i++) { while (head < q.length && q[head] < i - k) head++; if (i >= k) a[i] = d.c[q[head]]; while (q.length > head && sign * d.c[q[q.length - 1]] <= sign * d.c[i]) q.pop(); q.push(i); } return a; });

  const RULES = {
    drop: { p: [1, 60, 5], d: [1, 60, 1], f: (d, r, i) => { const k = Math.round(r.d * DAY); return i >= k && d.c[i] / d.c[i - k] - 1 <= -r.p / 100; } },
    rise: { p: [1, 60, 5], d: [1, 60, 1], f: (d, r, i) => { const k = Math.round(r.d * DAY); return i >= k && d.c[i] / d.c[i - k] - 1 >= r.p / 100; } },
    above: { d: [2, 200, 50], f: (d, r, i) => d.c[i] > sma(d, Math.round(r.d * DAY))[i] },
    below: { d: [2, 200, 50], f: (d, r, i) => d.c[i] < sma(d, Math.round(r.d * DAY))[i] },
    high: { d: [2, 200, 20], f: (d, r, i) => d.c[i] > edge(d, Math.round(r.d * DAY), 1)[i] },
    low: { d: [2, 200, 20], f: (d, r, i) => d.c[i] < edge(d, Math.round(r.d * DAY), -1)[i] },
    tired: { v: [5, 45, 30], f: (d, r, i) => rsi(d, 14 * DAY)[i] <= r.v },
    hot: { v: [55, 95, 70], f: (d, r, i) => rsi(d, 14 * DAY)[i] >= r.v }
  };
  const LIMITS = { tp: [1, 300], sl: [1, 80], days: [1, 365] };

  // A robot is plain data: { name, look, coin, buy:[rule], sell:{tp,sl,days,rule} }. Anything odd coming from a shared code is refused.
  function clean(r) {
    const num = (v, a, b) => typeof v === 'number' && isFinite(v) ? Math.min(b, Math.max(a, v)) : null;
    const rule = x => { const R = x && Object.prototype.hasOwnProperty.call(RULES, x.k) && RULES[x.k]; if (!R) return null; const o = { k: x.k }; for (const p of ['p', 'd', 'v']) if (R[p]) { o[p] = num(x[p], R[p][0], R[p][1]); if (o[p] === null) return null; } return o; };
    if (!r || typeof r !== 'object' || !Array.isArray(r.buy) || !r.sell || typeof r.sell !== 'object') return null;
    const buy = r.buy.slice(0, 3).map(rule), sell = {}; if (!buy.length || buy.includes(null)) return null;
    for (const k in LIMITS) if (r.sell[k] != null) { const v = num(r.sell[k], ...LIMITS[k]); if (v === null) return null; sell[k] = v; }
    if (r.sell.rule) { const x = rule(r.sell.rule); if (!x) return null; sell.rule = x; }
    if (!Object.keys(sell).length) return null;
    return { name: String(r.name || 'Robot').slice(0, 18), look: Math.abs(parseInt(r.look, 10) || 0) % 100000, coin: /^[A-Z]{2,6}$/.test(r.coin) ? r.coin : 'BTC', buy, sell };
  }

  // Decides at a close, trades at the NEXT open. Inside one candle the stop is assumed to be hit before the target.
  function run(d, r, from, to, cost = COST) {
    from = Math.max(1, from | 0); to = Math.min(d.n, to | 0);
    const eq = new Float64Array(Math.max(0, to - from)), trades = [], inC = (1 + cost.slip) / (1 - cost.fee), outC = (1 - cost.slip) * (1 - cost.fee), S = r.sell;
    let cash = 1, pos = null, want = null;
    // The first decision may use the candle just before the window: it was already closed.
    const signal = i => r.buy.every(x => RULES[x.k].f(d, x, i));
    const close = (i, price, why) => { const v = pos.q * price * outC; trades.push({ i: pos.i, o: i, a: pos.price, b: price, r: v / pos.cash - 1, why }); cash = v; pos = null; };
    if (from < to && signal(from - 1)) want = 'buy';
    for (let i = from; i < to; i++) {
      if (want === 'buy' && !pos) pos = { i, price: d.o[i], q: cash / (d.o[i] * inC), cash }; else if (want && want !== 'buy' && pos) close(i, d.o[i], want);
      want = null;
      if (pos) {
        const sl = S.sl != null ? pos.price * (1 - S.sl / 100) : 0, tp = S.tp != null ? pos.price * (1 + S.tp / 100) : Infinity;
        if (d.l[i] <= sl) close(i, Math.min(i === pos.i ? sl : d.o[i], sl), 'sl'); else if (d.h[i] >= tp) close(i, Math.max(i === pos.i ? tp : d.o[i], tp), 'tp');
      }
      if (pos) { if (S.days != null && i - pos.i + 1 >= S.days * DAY) want = 'days'; else if (S.rule && RULES[S.rule.k].f(d, S.rule, i)) want = 'rule'; }
      else if (signal(i)) want = 'buy';
      eq[i - from] = pos ? pos.q * d.c[i] * outC : cash;
    }
    if (pos) { close(to - 1, d.c[to - 1], 'end'); eq[eq.length - 1] = cash; }
    return { eq, trades, from, to, ret: cash - 1, ...shape(eq) };
  }
  function shape(eq) { let top = 1, dd = 0; for (const v of eq) { if (v > top) top = v; if (1 - v / top > dd) dd = 1 - v / top; } return { dd }; }
  function hold(d, from, to, cost = COST) { from = Math.max(1, from); const q = (1 - cost.fee) / (d.o[from] * (1 + cost.slip)), out = (1 - cost.slip) * (1 - cost.fee), eq = new Float64Array(to - from); for (let i = from; i < to; i++) eq[i - from] = q * d.c[i] * out; return { eq, trades: [{ i: from, o: to - 1 }], from, to, ret: eq[eq.length - 1] - 1, ...shape(eq) }; }

  // Monkeys: same number of trades, same holding times, same costs, but random moments. Returns their results and how many the robot beat.
  function monkeys(d, res, count, seed, cost = COST) {
    const { from, to } = res, L = res.trades.map(t => Math.max(1, t.o - t.i)), N = L.length, free = to - from - 1 - L.reduce((a, b) => a + b, 0), R = rng(seed), out = new Float64Array(count), k = Math.pow((1 - cost.fee) * (1 - cost.fee) * (1 - cost.slip) / (1 + cost.slip), N), first = [];
    if (!N) return { all: out.fill(0), beat: null };
    for (let m = 0; m < count; m++) {
      const cuts = Array.from({ length: N }, () => R() * (Math.max(0, free) + 1) | 0).sort((a, b) => a - b), len = L.slice(); for (let i = N - 1; i > 0; i--) { const j = R() * (i + 1) | 0, x = len[i]; len[i] = len[j]; len[j] = x; }
      let used = 0, v = k; for (let i = 0; i < N; i++) { const a = from + cuts[i] + used, b = Math.min(to - 1, a + len[i]); v *= d.o[b] / d.o[a]; used += len[i]; if (!m) first.push({ i: a, o: b }); }
      out[m] = v - 1;
    }
    let less = 0, same = 0; for (const x of out) { if (x < res.ret - 1e-12) less++; else if (x <= res.ret + 1e-12) same++; }
    return { all: out, beat: (less + same / 2) / count, first };
  }
  // One monkey as a contestant with its own line on the chart.
  function monkeyRun(d, trades, from, to, cost = COST) {
    const eq = new Float64Array(to - from), inC = (1 + cost.slip) / (1 - cost.fee), outC = (1 - cost.slip) * (1 - cost.fee); let cash = 1, k = 0, q = 0;
    for (let i = from; i < to; i++) { if (q && i === trades[k].o) { cash = q * d.o[i] * outC; q = 0; k++; } if (!q && k < trades.length && i === trades[k].i) q = cash / (d.o[i] * inC); eq[i - from] = q ? q * d.c[i] * outC : cash; }
    return { eq, trades, from, to, ret: eq[eq.length - 1] - 1, ...shape(eq) };
  }
  // A monkey with its own habits, for races: holds for 2 to 12 days, rests for 1 to 10.
  function wildMonkey(d, from, to, seed) { const R = rng(seed), t = []; let i = from + (R() * 6 * DAY | 0); while (i < to - 8) { const o = Math.min(to - 1, i + ((2 + R() * 10) * DAY | 0)); t.push({ i, o }); i = o + ((1 + R() * 9) * DAY | 0); } return monkeyRun(d, t, from, to); }

  /* ---------- truth test ---------- */
  const month = h => { const x = new Date(h * 36e5); return x.getUTCFullYear() * 12 + x.getUTCMonth(); }, median = a => { a = [...a].sort((x, y) => x - y); const m = a.length >> 1; return a.length ? a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2 : 0; };
  function periods(d, res, key) { const o = new Map(); let prev = 1; for (let i = res.from; i < res.to; i++) { const k = key(d.t[i]); if (!o.has(k)) o.set(k, { k, a: prev, i }); const x = o.get(k); x.b = prev = res.eq[i - res.from]; x.e = i; } return [...o.values()].map(x => ({ k: x.k, r: x.b / x.a - 1, i: x.i, e: x.e, full: 0 })); }
  function nudged(r, R) { const j = v => v * (0.8 + R() * 0.4), one = x => { const o = { ...x }; for (const p of ['p', 'd', 'v']) if (o[p] != null) o[p] = p === 'v' ? Math.min(RULES[x.k].v[1], Math.max(RULES[x.k].v[0], o[p] + (R() - .5) * 10)) : j(o[p]); return o; }; const s = {}; for (const k in r.sell) s[k] = k === 'rule' ? one(r.sell.rule) : j(r.sell[k]); return { ...r, buy: r.buy.map(one), sell: s }; }
  function truth(d, r, claim, from = 1, others = {}) {
    const to = d.n, res = run(d, r, from, to), h = hold(d, from, to), R = rng(77), mo = periods(d, res, month), full = mo.slice(1, -1), years = periods(d, res, x => Math.floor(month(x) / 12)), hy = new Map(periods(d, h, x => Math.floor(month(x) / 12)).map(y => [y.k, y.r]));
    const mk = monkeys(d, res, 1000, 4242), months = (to - from) / DAY / 30.4375, monthly = Math.pow(Math.max(1 + res.ret, 1e-9), 1 / months) - 1, best = [...res.trades].sort((a, b) => b.r - a.r).slice(0, 3), rest = best.reduce((v, t) => v / (1 + t.r), 1 + res.ret) - 1;
    const near = Array.from({ length: 60 }, () => run(d, nudged(r, R), from, to).ret), free = run(d, r, from, to, { fee: 0, slip: 0 }).ret;
    const other = Object.keys(others).filter(c => c !== r.coin).map(c => ({ c, r: run(others[c], r, 1, others[c].n).ret, h: hold(others[c], 1, others[c].n).ret }));
    const t = { res, hold: h, monthly, months, mo: full, hit: claim ? full.filter(m => m.r >= claim / 100).length : 0, claim, years: years.map(y => ({ y: y.k, r: y.r, h: hy.get(y.k) })), monkeys: mk, near: { good: near.filter(x => x > 0).length / near.length, mid: median(near) }, free, rest, other };
    t.checks = {
      promise: !claim ? null : monthly >= claim / 100,
      luck: mk.beat === null ? null : mk.beat >= .95,
      hold: res.ret > h.ret,
      three: res.trades.length < 4 ? null : rest > 0,
      nudge: res.trades.length ? t.near.good >= .8 : null,
      years: res.trades.length ? t.years.filter(y => y.r > 0).length / t.years.length >= .6 : null
    };
    t.few = res.trades.length < 20;
    const c = t.checks, failed = Object.values(c).filter(x => x === false).length;
    t.verdict = !res.trades.length ? 'idle' : claim && monthly < claim / 200 ? 'lie' : res.ret <= 0 ? 'loses' : t.few ? 'few' : !c.luck ? 'luck' : failed === 0 ? 'stands' : claim && !c.promise ? 'less' : 'weak';
    return t;
  }

  /* ---------- races ---------- */
  // A blind round: some coin, some 90 days, nobody knows which until it ends.
  function pick(data, seed, days = 90, warm = 200) { const R = rng(seed), coins = Object.keys(data).filter(c => data[c].n > (warm + days) * DAY + 10), c = coins[R() * coins.length | 0], d = data[c], len = days * DAY, from = warm * DAY + (R() * (d.n - len - warm * DAY) | 0); return { coin: c, from, to: from + len }; }
  function round(data, bots, seed, days) {
    const w = pick(data, seed, days), d = data[w.coin], list = bots.map((b, k) => ({ k, res: run(d, b, w.from, w.to) }));
    list.push({ k: 'monkey', res: wildMonkey(d, w.from, w.to, seed ^ 0x5bd1) }, { k: 'hold', res: hold(d, w.from, w.to) });
    return { ...w, list };
  }
  function season(data, bots, rounds, seed) {
    const T = new Map([...bots.map((_, k) => k), 'monkey', 'hold'].map(k => [k, { k, wins: 0, points: 0, plus: 0, rets: [], beat: 0 }])), n = T.size;
    for (let q = 0; q < rounds; q++) { const R = round(data, bots, seed + q * 7919), m = R.list.find(x => x.k === 'monkey').res.ret; R.list.sort((a, b) => b.res.ret - a.res.ret); R.list.forEach(x => { const t = T.get(x.k), r = x.res.ret, above = R.list.filter(y => y.res.ret > r).length, tie = R.list.filter(y => y.res.ret === r).length; t.points += (n - above - (tie + 1) / 2) / (n - 1); if (!above) t.wins += 1 / tie; if (r > 0) t.plus++; if (r > m) t.beat++; t.rets.push(r); }); }
    return [...T.values()].map(t => ({ ...t, score: t.points / rounds * 100, mid: median(t.rets), worst: Math.min(...t.rets) })).sort((a, b) => b.score - a.score);
  }

  const enc = r => { const s = JSON.stringify(clean(r)); return 'BOT1.' + btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const dec = s => { try { const m = /BOT1\.([\w-]{10,2000})/.exec(s); return clean(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))))); } catch (e) { return null; } };
  return { DAY, COST, RULES, LIMITS, parse, rng, sma, rsi, edge, clean, run, hold, monkeys, wildMonkey, truth, pick, round, season, enc, dec, median, nudged };
});
