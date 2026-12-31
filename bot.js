'use strict';
// Starts the robot and its control panel. No dependencies: needs Node 18 or newer.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { send: sendMail, ADDR } = require('./lib/mail.js');
const C = require('./core.js'), { Binance } = require('./lib/binance.js'), { Paper, Live } = require('./lib/brokers.js'), { Trader, H4 } = require('./lib/trader.js'), ROBOTS = require('./lib/robots.js');
const PORT = +process.env.PORT || 8787, BIND = process.env.BIND || '127.0.0.1', DIR = process.env.DATA || path.join(__dirname, 'data'), TESTNET = process.env.TESTNET === '1';
const BASES = { publicBase: process.env.PUBLIC_BASE, tradeBase: process.env.TRADE_BASE }, EVERY = +process.env.EVERY || 5000;
const HOSTS = ['localhost', '127.0.0.1', '[::1]', ...(process.env.HOSTS || '').split(',').filter(Boolean)], COINS = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE', 'ADA', 'AVAX'], WORD = 'REAL';
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
const f = n => path.join(DIR, n), readJ = (n, d) => { try { return JSON.parse(fs.readFileSync(f(n), 'utf8')); } catch (e) { return d; } }, writeJ = (n, v) => { fs.writeFileSync(f(n) + '.tmp', JSON.stringify(v), { mode: 0o600 }); fs.renameSync(f(n) + '.tmp', f(n)); };
let access; try { access = fs.readFileSync(f('access'), 'utf8').trim(); } catch (e) { access = crypto.randomBytes(18).toString('base64url'); fs.writeFileSync(f('access'), access, { mode: 0o600 }); }

const market = new Binance({ testnet: TESTNET, ...BASES });
let keys = readJ('keys.json', null), api = null, keyInfo = null;
// News by e-mail (buys, sells and every reason the robot stops), if MAIL_TO is set.
const MAIL = { to: process.env.MAIL_TO || '', from: process.env.MAIL_FROM || '', host: process.env.SMTP_HOST || '127.0.0.1', port: +process.env.SMTP_PORT || 25, last: null };
const mailOn = () => ADDR.test(MAIL.to) && ADDR.test(MAIL.from);
const NEWS = { buy: e => [e.coin + ' bought / alındı', 'Bought ' + e.coin + ' for ' + e.quote.toFixed(2) + ' USDT at ' + e.price + '.\n' + e.coin + ' alındı: ' + e.quote.toFixed(2) + ' USDT, fiyat ' + e.price + '.'], sell: e => [e.coin + ' sold / satıldı ' + (e.r >= 0 ? '+' : '') + (e.r * 100).toFixed(1) + ' pct', 'Sold ' + e.coin + ' at ' + e.price + ' (' + e.why + '). Result ' + (e.r * 100).toFixed(2) + ' percent, ' + e.got.toFixed(2) + ' USDT back.\n' + e.coin + ' satıldı: fiyat ' + e.price + ' (' + e.why + '). Sonuç yüzde ' + (e.r * 100).toFixed(2) + ', geri gelen ' + e.got.toFixed(2) + ' USDT.'], brake: () => ['stopped: loss brake / durdu: zarar freni', 'The loss brake fired: the robot sold and stopped.\nZarar freni çalıştı: robot elindekini sattı ve durdu.'], funds: () => ['stopped: not enough USDT / durdu: yeterli USDT yok', 'Not enough USDT in the account: the robot stopped.\nHesapta yeterli USDT yok: robot durdu.'], unsure: () => ['STOPPED: an order could not be confirmed / DURDU: emir doğrulanamadı', 'An order could not be confirmed with Binance. The robot stopped. Check your balance and recent orders on Binance.\nBir emrin sonucu Binance\'ten doğrulanamadı. Robot durdu. Binance\'te bakiyeni ve son emirleri kontrol et.'], badkey: () => ['STOPPED: key not accepted / DURDU: anahtar kabul edilmedi', 'Binance no longer accepts the key, or its permissions changed. The robot stopped.\nBinance anahtarı artık kabul etmiyor ya da izinleri değişti. Robot durdu.'] };
function news(e, s) {
  if (!mailOn() || !NEWS[e.k]) return; const [subject, text] = NEWS[e.k](e), mode = s.mode === 'live' ? 'REAL MONEY / GERÇEK PARA' : 'practice / deneme';
  sendMail({ ...MAIL, subject: '[Robot] ' + subject, text: text + '\n\nMode / Mod: ' + mode + '\n' }).then(() => { MAIL.last = { ok: true, at: Date.now() }; }, x => { MAIL.last = { ok: false, at: Date.now(), error: String(x.message).slice(0, 120) }; console.error('mail:', x.message); });
}
const trader = new Trader({ file: f('state.json'), market, broker: new Paper(market), notify: news });
if (!trader.s.mode) trader.s.mode = 'paper';
const noKey = async () => { const e = new Error('no key'); e.code = 'NOKEY'; throw e; };
// In real mode without a key nothing may be traded, not even on paper.
function wire() { api = keys ? new Binance({ ...keys, testnet: TESTNET, ...BASES }) : null; trader.broker = trader.s.mode !== 'live' ? new Paper(market) : api ? new Live(api) : { buy: noKey, sell: noKey }; }
// Real mode keeps running through a network hiccup, but stops when Binance says the key is no good or may withdraw.
const REFUSED = [-2014, -2015, -2008];
function guard() {
  if (trader.s.mode !== 'live' || !trader.s.running) return;
  if (!keys || (keyInfo && (keyInfo.ok ? !liveReady() : REFUSED.includes(keyInfo.code)))) { trader.halt('badkey'); trader.save(); }
}
// Reads what the key may do. A key that can withdraw is refused outright.
async function inspect() {
  if (!api) { keyInfo = null; return; }
  try {
    await api.sync(); const a = await api.account(), r = await api.restrictions();
    keyInfo = { ok: true, canTrade: a.canTrade && (!r || r.trade), withdraw: r ? r.withdraw : null, ip: r ? r.ip : null, usdt: a.free.USDT || 0, at: Date.now() };
  } catch (e) { keyInfo = { ok: false, error: String(e.message).slice(0, 160), code: e.code, at: Date.now() }; }
}
const liveReady = () => !!(keyInfo && keyInfo.ok && keyInfo.canTrade && (keyInfo.withdraw === false || (TESTNET && keyInfo.withdraw === null)));

// Can this machine reach Binance at all? Checked without any key.
let net = null;
async function netCheck() {
  const one = async base => { try { const r = await fetch(base + '/api/v3/time', { signal: AbortSignal.timeout(8000) }); return r.ok ? { ok: true } : { ok: false, code: r.status }; } catch (e) { return { ok: false, code: 'NET' }; } };
  net = { data: await one(market.publicBase), trade: await one(market.tradeBase), dataHost: new URL(market.publicBase).host, tradeHost: new URL(market.tradeBase).host, at: Date.now() };
}

/* ---------- the record: how each rule set did on every candle since the coin was listed ---------- */
const hist = {}, records = {};
async function history(coin) {
  const h = hist[coin]; if (h && Date.now() - h.at < 6 * 36e5) return h.d;
  let c = readJ('hist-' + coin + '.json', null);
  if (!c || Date.now() - c.at > 6 * 36e5) { c = { at: Date.now(), rows: await market.history(coin + 'USDT') }; writeJ('hist-' + coin + '.json', c); }
  const n = c.rows.length, d = { n, t: new Float64Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n), memo: {} };
  c.rows.forEach((k, i) => { d.t[i] = k[0] / 36e5; d.o[i] = k[1]; d.h[i] = k[2]; d.l[i] = k[3]; d.c[i] = k[4]; });
  hist[coin] = { at: c.at, d }; return d;
}
const thin = (eq, n = 90) => Array.from({ length: n }, (_, i) => +eq[Math.round(i * (eq.length - 1) / (n - 1))].toPrecision(4));
async function record(id, coin) {
  const k = id + coin, d = await history(coin); if (records[k] && records[k].n === d.n) return records[k].v;
  const r = C.clean(ROBOTS.find(x => x.id === id)), t = C.truth(d, r, 0, 1), last = t.years.slice(-4);
  const v = { from: d.t[0] * 36e5, to: d.t[d.n - 1] * 36e5 + H4, years: (d.n / C.DAY / 365.25), ret: t.res.ret, hold: t.hold.ret, dd: t.res.dd, hdd: t.hold.dd, trades: t.res.trades.length, wins: t.res.trades.filter(x => x.r > 0).length, beat: t.monkeys.beat, monthly: t.monthly, checks: t.checks, verdict: t.verdict, lastYears: last, eq: thin(t.res.eq), heq: thin(t.hold.eq) };
  records[k] = { n: d.n, v }; return v;
}

/* ---------- panel ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const HEAD = { 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
const send = (res, code, body, type = 'application/json; charset=utf-8', extra = {}) => { res.writeHead(code, { ...HEAD, 'Content-Type': type, ...extra }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const cookie = req => (/(?:^|;\s*)robot=([^;]+)/.exec(req.headers.cookie || '') || [])[1] || '';
const body = req => new Promise((ok, no) => { let s = ''; req.on('data', c => { s += c; if (s.length > 4000) { no(new Error('big')); req.destroy(); } }); req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { no(e); } }); req.on('error', no); });
function view() {
  const s = trader.s, last = s.last || 0;
  return { mode: s.mode, testnet: TESTNET, word: WORD, hasKeys: !!keys, keyHint: keys ? keys.key.slice(0, 4) + '…' + keys.key.slice(-4) : null, keyInfo, net, mail: mailOn() ? { to: MAIL.to, last: MAIL.last } : null, liveReady: liveReady(), coins: COINS, robots: ROBOTS, now: Date.now(), next: s.running ? last + 2 * H4 : null, equity: trader.equity(), s: { ...s, log: s.log.slice(0, 60), trades: s.trades.slice(0, 50) } };
}
const ACT = {
  async setup(b) { const r = ROBOTS.find(x => x.id === b.id); if (!r) throw new Error('robot'); if (!COINS.includes(b.coin)) throw new Error('coin'); trader.configure({ robot: r, coin: b.coin, budget: +b.budget, maxLoss: +b.maxLoss }); trader.s.price = await market.price(b.coin + 'USDT').catch(() => null); trader.save(); },
  async start() {
    if (trader.s.mode === 'live') { await inspect(); if (!liveReady()) throw new Error('keys'); if (!trader.s.pos && keyInfo.usdt < trader.s.bank) throw new Error('funds'); }
    await trader.start();
  },
  async stop() { trader.stop(); },
  async sell() { await trader.sellNow(); },
  async keys(b) {
    if (trader.s.running || trader.s.pos) throw new Error('busy'); const k = String(b.key || '').trim(), sec = String(b.secret || '').trim();
    if (!/^[A-Za-z0-9]{20,128}$/.test(k) || !/^[A-Za-z0-9]{20,128}$/.test(sec)) throw new Error('keyshape');
    keys = { key: k, secret: sec }; wire(); await inspect();
    if (!keyInfo.ok || keyInfo.withdraw === true) { const why = keyInfo.ok ? 'withdraw' : 'keybad'; keys = null; const info = keyInfo; wire(); keyInfo = null; try { fs.unlinkSync(f('keys.json')); } catch (e) {} const e = new Error(why); e.detail = info.error; throw e; }
    writeJ('keys.json', keys); trader.log('keys'); trader.save();
  },
  async forget() { if (trader.s.mode === 'live' && (trader.s.running || trader.s.pos)) throw new Error('busy'); keys = null; keyInfo = null; try { fs.unlinkSync(f('keys.json')); } catch (e) {} trader.s.mode = 'paper'; wire(); trader.log('forget'); trader.save(); },
  async mode(b) {
    const s = trader.s; if (s.running || s.pos) throw new Error('busy');
    if (b.mode === 'live') {
      if (b.word !== WORD) throw new Error('word'); await inspect(); if (!liveReady()) throw new Error('keys');
      try { await api.testOrder('BTCUSDT'); } catch (x) { const e = new Error('testorder'); e.detail = String(x.message).slice(0, 160); throw e; }   // Binance checks a signed order, nothing is bought
    } else if (b.mode !== 'paper') throw new Error('mode');
    Object.assign(s, { mode: b.mode, setup: false, robot: null, pos: null, pending: null, trades: [], started: null, halt: null, bank: s.budget }); wire(); trader.log(b.mode === 'live' ? 'live' : 'paper'); trader.save();
  }
};
const wrong = { since: 0, n: 0 };
// Did the request come from another site? A form on the lock page sends "null" (the page asks browsers to send no referrer); only there is that accepted.
const foreign = (req, form) => { const o = req.headers.origin; if (!o) return false; if (o === 'null') return !form; try { return new URL(o).host !== req.headers.host; } catch (e) { return true; } };
const locked = () => { const now = Date.now(); if (now - wrong.since > 6e5) { wrong.since = now; wrong.n = 0; } return wrong.n >= 20; };
const pass = req => 'robot=' + access + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000' + (req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '');
const text = req => new Promise((ok, no) => { let s = ''; req.on('data', c => { s += c; if (s.length > 2000) { no(new Error('big')); req.destroy(); } }); req.on('end', () => ok(s)); req.on('error', no); });
const LOCK = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Locked</title><style>body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#0d1013;color:#e8edf1;display:grid;place-items:center;min-height:100vh}main{width:min(92vw,420px)}h1{font-size:22px;margin:0 0 8px}p{color:#8d9aa7;margin:0 0 14px}.bad{color:#ff9c9c}input,button{font:inherit;width:100%;box-sizing:border-box;height:46px;border-radius:8px}input{background:#0f1317;border:1px solid #252d35;color:inherit;padding:0 12px;margin-bottom:10px}button{background:#3ddc97;border:0;color:#06281a;font-weight:600;cursor:pointer}</style><main><h1>Locked · Kilitli</h1><p>Paste the key or the whole link from the window where the robot was started.<br>Robotun başlatıldığı pencerede yazan anahtarı ya da bağlantının tamamını yapıştır.</p>{{note}}<form method="post" action="/login" autocomplete="off"><input name="k" type="password" autocomplete="off" aria-label="Key" required><button>Open · Aç</button></form></main></html>';
const server = http.createServer(async (req, res) => {
  try {
    const host = String(req.headers.host || '').replace(/:\d+$/, ''), u = new URL(req.url, 'http://x');
    if (!HOSTS.includes(host)) return send(res, 403, 'Forbidden', 'text/plain');
    if (u.searchParams.has('k')) {
      // Wrong links are counted: after 20 in ten minutes the door stays shut for the rest of that time.
      if (locked()) return send(res, 429, 'Too many wrong links. Wait ten minutes.', 'text/plain');
      if (!same(u.searchParams.get('k'), access)) { wrong.n++; return send(res, 403, 'Wrong link', 'text/plain'); }
      return send(res, 302, '', 'text/plain', { Location: '/', 'Set-Cookie': pass(req) });
    }
    if (req.method === 'POST' && u.pathname === '/login') {
      // The key typed into the lock page: it travels in the request body, so it stays out of addresses and server logs.
      if (foreign(req, true)) return send(res, 403, 'Forbidden', 'text/plain');
      const k = new URLSearchParams(await text(req)).get('k') || '', key = (/[?&]k=([^&\s]+)/.exec(k) || [0, k.trim()])[1];
      if (locked()) return send(res, 429, 'Too many wrong keys. Wait ten minutes.', 'text/plain');
      if (!same(key, access)) { wrong.n++; return send(res, 303, '', 'text/plain', { Location: '/?wrong' }); }
      return send(res, 303, '', 'text/plain', { Location: '/', 'Set-Cookie': pass(req) });
    }
    if (!same(cookie(req), access)) return send(res, 401, LOCK.replace('{{note}}', u.searchParams.has('wrong') ? '<p class="bad">Wrong key · Anahtar yanlış</p>' : ''), 'text/html; charset=utf-8', { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" });
    if (u.pathname.startsWith('/api/')) {
      const name = u.pathname.slice(5);
      if (req.method === 'GET' && name === 'state') return send(res, 200, view());
      if (req.method === 'GET' && name === 'record') { if (!ROBOTS.some(x => x.id === u.searchParams.get('id')) || !COINS.includes(u.searchParams.get('coin'))) return send(res, 400, { error: 'bad' }); return send(res, 200, await record(u.searchParams.get('id'), u.searchParams.get('coin'))); }
      if (req.method === 'POST' && ACT[name]) {
        if (foreign(req)) return send(res, 403, { error: 'origin' });
        if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'type' });
        try { await ACT[name](await body(req)); } catch (e) { return send(res, 400, { error: String(e.message).slice(0, 160), detail: e.detail }); }
        return send(res, 200, view());
      }
      return send(res, 404, { error: 'none' });
    }
    if (req.method !== 'GET') return send(res, 405, 'No', 'text/plain');
    const name = u.pathname === '/' ? 'index.html' : path.basename(u.pathname), file = path.join(__dirname, name === 'core.js' ? '' : 'public', name);
    if (!TYPES[path.extname(name)] || !fs.existsSync(file)) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, fs.readFileSync(file), TYPES[path.extname(name)]);
  } catch (e) { try { send(res, 500, { error: 'server' }); } catch (x) {} }
});
wire();
if (process.argv.includes('--mail-test')) {
  // node bot.js --mail-test : sends one test message to MAIL_TO, then exits.
  if (!mailOn()) { console.log('  FAIL  set MAIL_TO and MAIL_FROM first / önce MAIL_TO ve MAIL_FROM ayarla'); process.exit(1); }
  sendMail({ ...MAIL, subject: '[Robot] test', text: 'The robot can send you news at this address.\nRobot bu adrese haber gönderebiliyor.\n' }).then(() => { console.log('  OK    test message handed to the mail server / deneme iletisi posta sunucusuna verildi'); process.exit(0); }, e => { console.log('  FAIL  ' + e.message); process.exit(1); });
} else if (process.argv.includes('--check')) {
  // node bot.js --check : says what works from this machine, then exits. Places no order.
  (async () => {
    const say = (ok, en, tr) => console.log((ok ? '  OK    ' : '  FAIL  ') + en + ' / ' + tr); await netCheck();
    say(net.data.ok, 'price data (' + net.dataHost + ')' + (net.data.ok ? '' : ' ' + net.data.code), 'fiyat verisi');
    say(net.trade.ok, 'trading address (' + net.tradeHost + ')' + (net.trade.ok ? '' : ' ' + net.trade.code + (net.trade.code === 451 ? ' blocked from this location' : '')), 'işlem adresi' + (net.trade.code === 451 ? ' (bu konumdan engelli)' : ''));
    if (!keys) console.log('  --    no key saved: connect one in the panel to check it / kayıtlı anahtar yok: denetlemek için panelden bağla');
    else {
      await inspect(); say(!!(keyInfo && keyInfo.ok), 'key accepted' + (keyInfo && keyInfo.error ? ' ' + keyInfo.error : ''), 'anahtar kabul edildi');
      if (keyInfo && keyInfo.ok) { say(keyInfo.canTrade, 'trading permission', 'al-sat izni'); say(keyInfo.withdraw === false, 'withdrawals off', 'para çekme kapalı'); let t = true, m = ''; try { await api.testOrder('BTCUSDT'); } catch (e) { t = false; m = ' ' + e.message; } say(t, 'trial order checked by Binance, nothing bought' + m, 'deneme emri Binance tarafından denetlendi, hiçbir şey alınmadı'); }
    }
    process.exit(0);
  })();
} else {
process.on('unhandledRejection', e => console.error('error:', e && e.message));
const clock = () => market.sync().catch(() => {}); setInterval(clock, 36e5);
netCheck(); setInterval(netCheck, 6e5);
clock().then(inspect).finally(() => {
  guard(); setInterval(() => { if (keys) inspect().then(guard); }, 6e5);
  server.listen(PORT, BIND, () => { console.log('\n  Robot panel / paneli:  http://localhost:' + PORT + '/?k=' + access + '\n  Mode: ' + trader.s.mode + (TESTNET ? ' (Binance test network)' : '') + '\n  Leave this window open. Close it to stop the robot.\n  Bu pencereyi açık bırak. Kapatırsan robot durur.\n'); });
  setInterval(() => trader.tick(), EVERY); trader.tick();
});
}
