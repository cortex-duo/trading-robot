'use strict';
const test = require('node:test'), A = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const C = require('../core.js'), { Binance } = require('../lib/binance.js'), { Paper, Live } = require('../lib/brokers.js'), { Trader, H4 } = require('../lib/trader.js'), ROBOTS = require('../lib/robots.js'), { mock, KEY, SECRET } = require('./mock.js');
const D = C.parse(fs.readFileSync(__dirname + '/BTC.csv', 'utf8')), by = id => ROBOTS.find(r => r.id === id);
const api = (m, o = {}) => new Binance({ key: KEY, secret: SECRET, fetch: m.fetch, wait: 5, ...o });
// A market that replays history one candle at a time.
class Replay {
  constructor(d) { this.d = d; this.i = 0; this.p = 0; this.t = 0; }
  async price() { return this.p; }
  async candles(_, n) { const b = this.i, a = Math.max(0, b - n), d = this.d; return { n: b - a, t: d.t.subarray(a, b), o: d.o.subarray(a, b), h: d.h.subarray(a, b), l: d.l.subarray(a, b), c: d.c.subarray(a, b), memo: {} }; }
}
async function replay(robot, from, to, opt = {}) {
  const m = new Replay(D), tr = new Trader({ file: opt.file, market: m, broker: opt.broker ? opt.broker(m) : new Paper(m, { fee: 0.001, slip: 0 }), now: () => m.t });
  tr.configure({ robot, coin: 'BTC', budget: 1000, maxLoss: opt.maxLoss || 100 });
  m.i = from - 1; m.t = D.t[from - 1] * 36e5 + 5000; m.p = D.o[from - 1]; await tr.start();
  for (let i = from; i < to && tr.s.running; i++) { m.i = i; m.t = D.t[i] * 36e5 + 5000; m.p = D.o[i]; await tr.tick(); m.t += 36e5; m.p = D.l[i]; await tr.tick(); m.t += 36e5; m.p = D.h[i]; await tr.tick(); if (opt.each) await opt.each(tr, m, i); }
  return tr;
}
const idx = ms => Math.floor((ms / 36e5 - D.t[0]) / 4);

test('every signed request carries a valid signature', async () => { const m = mock(), a = api(m); await a.sync(); A.ok(Math.abs(a.offset - 1500) < 200); A.equal((await a.account()).free.USDT, 1000); await A.rejects(new Binance({ key: KEY, secret: 'x'.repeat(40), fetch: m.fetch }).account(), e => e.code === -2015); });
test('the signature matches the example in the Binance documentation', () => { const a = new Binance({ key: 'x', secret: 'NhqPtmdSJYdKjVHjA7PZj4Mge3R5YNiP1e3UZjInClVN65XAbvqqM6A7H5fATj0j' }); A.equal(a.sign('symbol=LTCBTC&side=BUY&type=LIMIT&timeInForce=GTC&quantity=1&price=0.1&recvWindow=5000&timestamp=1499827319559'), 'c8db56825ae71d6d79447849e617115f4a920fa2acdcab2b053c4b2838bd6b71'); });
test('when told to slow down (429) it waits and sends nothing meanwhile', async () => { const m = mock(), a = api(m), f = m.fetch; let n = 0; a.fetch = async (u, o) => { n++; if (n === 1) return { ok: false, status: 429, headers: { get: () => '120' }, text: async () => '{"code":-1003,"msg":"Too many requests."}' }; return f(u, o); }; await A.rejects(a.price('BTCUSDT'), e => e.code === 'LIMIT'); await A.rejects(new Live(a).buy('BTCUSDT', 100), e => e.code === 'LIMIT'); A.equal(n, 1); A.equal(m.posts, 0); a.paused = 0; A.equal(await a.price('BTCUSDT'), 50000); });
test('a buy is sized in USDT, a sell in whole steps of what is really held', async () => {
  const m = mock(), L = new Live(api(m)), b = await L.buy('BTCUSDT', 333.337); A.equal(m.orders[0].side, 'BUY'); A.ok(b.quote <= 333.33 + 1e-9); A.ok(Math.abs(b.qty - m.free.BTC) < 1e-12, 'fee paid in BTC is taken off');
  const s = await L.sell('BTCUSDT', b.qty); A.ok(/^\d+\.\d{5}$/.test(m.orders[1].executedQty.slice(0, 7))); A.ok(m.free.BTC < 1e-5); A.ok(Math.abs(s.quote - (m.free.USDT - (1000 - b.quote))) < 1e-6);
});
test('never spends more than the account has, and says so when there is too little', async () => { const m = mock({ free: { USDT: 40 } }), L = new Live(api(m)); const b = await L.buy('BTCUSDT', 500); A.ok(b.quote <= 40); const m2 = mock({ free: { USDT: 3 } }); await A.rejects(new Live(api(m2)).buy('BTCUSDT', 500), e => e.code === 'LOWFUNDS'); A.equal(m2.posts, 0); });
test('a lost answer never causes a second order', async () => { const m = mock(), L = new Live(api(m)); m.drop = true; const b = await L.buy('BTCUSDT', 200); A.equal(m.posts, 1); A.equal(m.orders.length, 1); A.ok(b.qty > 0 && b.qty <= m.free.BTC + 1e-12); });
test('an exchange error (5xx) after the order went in never causes a second order', async () => { const m = mock(), L = new Live(api(m)); m.fail5 = true; const b = await L.buy('BTCUSDT', 200); A.equal(m.posts, 1); A.ok(b.qty > 0); });
test('a clock that disagrees is corrected and the request is sent once more', async () => { const m = mock(); m.skew = 90000; const a = api(m); A.equal((await a.account()).free.USDT, 1000); A.ok(Math.abs(a.offset - 90000) < 500); const b = await new Live(a).buy('BTCUSDT', 100); A.equal(m.posts, 1); A.ok(b.qty > 0); });
test('the trial order is checked by the exchange and buys nothing', async () => { const m = mock(), a = api(m); await a.testOrder('BTCUSDT'); A.equal(m.tests, 1); A.equal(m.posts, 0); A.equal(m.free.USDT, 1000); await A.rejects(new Binance({ key: KEY, secret: 'x'.repeat(40), fetch: m.fetch }).testOrder('BTCUSDT')); });
test('fees paid in BNB leave the whole amount to sell', async () => { const m = mock(); m.bnb = true; const L = new Live(api(m)), b = await L.buy('BTCUSDT', 500); A.ok(Math.abs(b.qty - m.free.BTC) < 1e-12); await L.sell('BTCUSDT', b.qty); A.ok(m.free.BTC < 1e-5); });
test('if the exchange cannot be asked, the robot stops instead of guessing', async () => {
  const m = mock(), a = api(m), f = m.fetch; let n = 0; m.fetch = a.fetch = async (u, o) => { if (u.includes('/api/v3/order')) { n++; if (n === 1) { await f(u, o); throw new Error('socket hang up'); } throw new Error('fetch failed'); } return f(u, o); };
  const tr = new Trader({ market: { price: async () => 50000, candles: async () => ({ n: 1, t: [0] }) }, broker: new Live(a) }); tr.configure({ robot: by('surfer'), coin: 'BTC', budget: 100, maxLoss: 25 }); tr.s.running = true; await tr.buy(0); A.equal(tr.s.halt, 'unsure'); A.equal(tr.s.running, false); A.equal(m.posts, 1);
});
for (const id of ['surfer', 'rocket', 'guard', 'dipper']) test('live decisions match the history test: ' + id, async () => {
  const from = 9000, to = 14000, tr = await replay(by(id), from, to), back = C.run(D, C.clean(by(id)), from, to, { fee: 0.001, slip: 0 }).trades.filter(t => t.why !== 'end').map(t => [t.i, t.o, t.why]), live = tr.s.trades.slice().reverse().map(t => [idx(t.in), idx(t.out), t.why]);
  A.ok(back.length >= 8, 'enough trades: ' + back.length); A.deepEqual(live, back);
});
test('the loss brake sells and stops', async () => { const tr = await replay(by('dipper'), 9275, 11500, { maxLoss: 10 }); A.equal(tr.s.halt, 'brake'); A.equal(tr.s.running, false); A.equal(tr.s.pos, null); A.ok(tr.s.bank < 900 && tr.s.bank > 700, String(tr.s.bank)); });
test('a restart picks up the open position from disk', async () => {
  const file = path.join(os.tmpdir(), 'robot-test-' + process.pid + '.json'); let saved;
  await replay(by('surfer'), 9000, 9400, { file, each: async tr => { if (tr.s.pos && !saved) saved = JSON.parse(fs.readFileSync(file, 'utf8')); } });
  A.ok(saved && saved.pos && saved.running); fs.writeFileSync(file, JSON.stringify(saved)); const again = new Trader({ file, market: {}, broker: {} }); A.deepEqual(again.s.pos, saved.pos); A.equal(again.s.bank, saved.bank); A.equal(fs.statSync(file).mode & 0o777, 0o600); fs.unlinkSync(file);
});
test('a signal from before the start is ignored', async () => { const m = new Replay(D), tr = new Trader({ market: m, broker: new Paper(m) }); tr.now = () => m.t; tr.configure({ robot: { buy: [{ k: 'above', d: 2 }], sell: { days: 300 } }, coin: 'BTC', budget: 100, maxLoss: 100 }); m.i = 9000; m.t = D.t[9000] * 36e5 + 3 * 36e5; m.p = D.c[8999]; await tr.start(); await tr.tick(); A.equal(tr.s.pos, null); });
test('a failed sell is tried again', async () => {
  const m = mock({ price: 50000 }), a = api(m), tr = new Trader({ market: a, broker: new Live(a), retry: 0 }); tr.configure({ robot: { buy: [{ k: 'drop', p: 5, d: 1 }], sell: { sl: 5 } }, coin: 'BTC', budget: 200, maxLoss: 100 }); tr.s.running = true; tr.s.last = Date.now(); await tr.buy(0); A.ok(tr.s.pos);
  m.price = 46000; m.down = true; await tr.tick(); A.ok(tr.s.pos, 'offline: still holding'); m.down = false; const f = m.fetch; let once = true; a.fetch = async (u, o) => { if (once && o && o.method === 'POST') { once = false; return { ok: false, status: 503, text: async () => 'busy' }; } return f(u, o); };
  await tr.tick(); A.ok(tr.s.pos && tr.s.pending === 'sl'); await tr.tick(); A.equal(tr.s.pos, null); A.equal(tr.s.trades[0].why, 'sl'); A.equal(m.orders.filter(x => x.side === 'SELL').length, 1);
});
test('a failing sale is not hammered: the next try waits', async () => {
  const m = mock(), a = api(m); let t = Date.now(); const tr = new Trader({ market: a, broker: new Live(a), now: () => t, retry: 30000 }); tr.configure({ robot: { buy: [{ k: 'drop', p: 5, d: 1 }], sell: { sl: 5 } }, coin: 'BTC', budget: 200, maxLoss: 100 }); tr.s.running = true; tr.s.last = t; await tr.buy(0);
  m.price = 46000; const f = m.fetch; let posts = 0; a.fetch = async (u, o) => { if (o && o.method === 'POST') { posts++; return { ok: false, status: 400, text: async () => '{"code":-1013,"msg":"Filter failure"}' }; } return f(u, o); };
  await tr.tick(); await tr.tick(); await tr.tick(); A.equal(posts, 1); t += 31000; await tr.tick(); A.equal(posts, 2); A.ok(tr.s.pos);
});
test('stop while holding: no new buys, still guards the coin, stops after selling; a second stop is immediate', async () => {
  const m = mock(), a = api(m), news = []; let t = Date.now(); const tr = new Trader({ market: a, broker: new Live(a), now: () => t, notify: e => news.push(e.k) }); tr.configure({ robot: { buy: [{ k: 'drop', p: 5, d: 1 }], sell: { sl: 5 } }, coin: 'BTC', budget: 200, maxLoss: 100 }); tr.s.running = true; tr.s.last = t; await tr.buy(0);
  tr.stop(); A.equal(tr.s.running, true); A.equal(tr.s.winding, true); m.price = 49000; await tr.tick(); A.ok(tr.s.pos, 'still holding above the stop');
  m.price = 46000; await tr.tick(); A.equal(tr.s.pos, null); A.equal(tr.s.running, false); A.equal(tr.s.winding, false); A.deepEqual(news, ['buy', 'sell']);
  tr.s.running = true; await tr.buy(0); tr.stop(); tr.stop(); A.equal(tr.s.running, false); A.ok(tr.s.pos, 'second stop leaves the coin');
});
test('news goes out as a well-formed e-mail', async t => {
  const net = require('net'), { send } = require('../lib/mail.js'); let got = '';
  const srv = net.createServer(c => { c.write('220 hi\r\n'); let data = false; c.on('data', d => { const s = String(d); got += s; if (data) { if (/\r\n\.\r\n$/.test(got)) { data = false; c.write('250 queued\r\n'); } return; } if (/^EHLO/.test(s)) c.write('250-x\r\n250 ok\r\n'); else if (/^DATA/.test(s)) { data = true; c.write('354 go\r\n'); } else if (/^QUIT/.test(s)) { c.write('221 bye\r\n'); c.end(); } else c.write(/^RCPT TO:<no@/.test(s) ? '550 no such user\r\n' : '250 ok\r\n'); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); t.after(() => srv.close()); const port = srv.address().port;
  await send({ port, from: 'robot@example.test', to: 'me@example.test', subject: 'BTC satıldı', text: 'Sonuç yüzde 3,2\n.tek nokta' });
  A.match(got, /MAIL FROM:<robot@example.test>/); A.match(got, /Subject: =\?UTF-8\?B\?/); A.equal(Buffer.from(/base64\r\n\r\n([\s\S]*?)\r\n\./.exec(got)[1].replace(/\s/g, ''), 'base64').toString(), 'Sonuç yüzde 3,2\n.tek nokta');
  await A.rejects(send({ port, from: 'robot@example.test', to: 'no@example.test', subject: 'x', text: 'y' }), /refused/); await A.rejects(send({ port, from: 'robot@example.test', to: 'a@b.c\r\nRCPT TO:<x@y.zz>', subject: 'x', text: 'y' }), /bad address/);
});
test('setup refuses nonsense', () => { const tr = new Trader({ market: {}, broker: {} }); for (const bad of [{ robot: {}, coin: 'BTC', budget: 100, maxLoss: 25 }, { robot: by('surfer'), coin: 'btc/usdt', budget: 100, maxLoss: 25 }, { robot: by('surfer'), coin: 'BTC', budget: 1, maxLoss: 25 }, { robot: by('surfer'), coin: 'BTC', budget: 100, maxLoss: 0 }]) A.throws(() => tr.configure(bad)); });
