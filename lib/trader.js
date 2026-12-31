'use strict';
// One robot, one coin, one position at a time. Decides when a 4-hour candle closes, watches the price in between.
const fs = require('fs'), C = require('../core.js');
const H4 = 144e5, QUIET = ['wait', 'hold', 'offline', 'error'];
const NEWS = ['buy', 'sell', 'brake', 'funds', 'unsure', 'badkey'];
const fresh = () => ({ setup: false, running: false, winding: false, halt: null, robot: null, coin: 'BTC', budget: 100, maxLoss: 25, bank: 100, pos: null, pending: null, last: null, price: null, checked: null, started: null, trades: [], log: [] });

class Trader {
  constructor({ file, market, broker, now = Date.now, retry = 30000, notify = null }) {
    this.retry = retry; this.notify = notify; this.file = file; this.market = market; this.broker = broker; this.now = now; this.busy = false; this.s = fresh();
    if (file) try { Object.assign(this.s, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) {}
  }
  save() { if (!this.file) return; fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.s), { mode: 0o600 }); fs.renameSync(this.file + '.tmp', this.file); }
  log(k, p = {}) {
    const L = this.s.log, top = L[0];
    if (top && top.k === k && QUIET.includes(k) && top.m === p.m) { top.t = this.now(); top.n = (top.n || 1) + 1; return; }
    L.unshift({ t: this.now(), k, ...p }); if (L.length > 200) L.length = 200;
    if (this.notify && NEWS.includes(k)) { try { this.notify(L[0], this.s); } catch (e) {} }
  }
  get symbol() { return this.s.coin + 'USDT'; }
  equity(price = this.s.price) { return this.s.bank + (this.s.pos ? this.s.pos.qty * (price || this.s.pos.price) : 0); }
  configure({ robot, coin, budget, maxLoss }) {
    const s = this.s, r = C.clean(robot);
    if (s.running || s.pos) throw new Error('busy'); if (!r) throw new Error('robot'); if (!/^[A-Z0-9]{2,10}$/.test(coin)) throw new Error('coin');
    if (!(budget >= 10 && budget <= 1e7)) throw new Error('budget'); if (!(maxLoss >= 5 && maxLoss <= 100)) throw new Error('maxloss');
    Object.assign(s, { robot: r, id: robot.id || null, coin, budget, maxLoss, bank: budget, setup: true, winding: false, halt: null, pending: null, trades: [], started: null, last: null });
    this.log('setup'); this.save();
  }
  // Starts from now on: a signal from a candle that closed before the start is not acted on.
  async start() {
    const s = this.s; if (!s.setup) throw new Error('setup'); if (s.running) return;
    const d = await this.market.candles(this.symbol, 2); s.last = d.t[d.n - 1] * 36e5;
    s.running = true; s.winding = false; s.halt = null; s.started = s.started || this.now(); this.log('start'); this.save();
  }
  // Stop with nothing held: stops. Stop while holding: no new buys, the robot keeps guarding what it holds and stops once that is sold.
  // Stop a second time: stops at once and leaves the coin unwatched.
  stop() {
    const s = this.s; if (!s.running) return;
    if (s.pos && !s.winding) { s.winding = true; this.log('winding'); } else this.off();
    this.save();
  }
  off() { this.s.running = false; this.s.winding = false; this.log('stop'); }
  async sellNow() { for (let i = 0; this.busy && i < 50; i++) await new Promise(r => setTimeout(r, 200)); if (this.busy) throw new Error('wait'); this.busy = true; try { await this.sell('manual'); if (!this.s.pos && this.s.running) this.off(); } finally { this.busy = false; this.save(); } }

  async tick() {
    const s = this.s; if (!s.running || this.busy) return; this.busy = true;
    try {
      let price; try { price = await this.market.price(this.symbol); } catch (e) { this.log('offline'); return; }
      s.price = price; s.checked = this.now();
      if (s.pos && s.pending && this.now() >= (s.retryAt || 0)) await this.sell(s.pending);
      if (s.running && this.now() >= s.last + 2 * H4 + 3000) {       // a new candle should have closed
        const d = await this.market.candles(this.symbol, 1500), i = d.n - 1, T = d.t[i] * 36e5;
        if (T > s.last) { s.last = T; await this.candle(d, i); }
      }
      if (s.running && s.pos && !s.pending) {   // a sale already waiting to be retried is not started twice
        const S = s.robot.sell, a = s.pos.price;
        if (S.sl != null && price <= a * (1 - S.sl / 100)) await this.sell('sl'); else if (S.tp != null && price >= a * (1 + S.tp / 100)) await this.sell('tp');
      }
      if (s.running && this.equity(price) < s.budget * (1 - s.maxLoss / 100)) { if (s.pos) await this.sell('brake'); if (!s.pos) { s.running = false; s.halt = 'brake'; this.log('brake'); } }
    } catch (e) { this.log('error', { m: String(e.message).slice(0, 140) }); }
    finally { this.busy = false; this.save(); }
  }
  async candle(d, i) {
    const s = this.s, R = s.robot;
    if (s.pos) {
      const S = R.sell, held = (d.t[i] * 36e5 - s.pos.candle) / H4 + 1;
      if (S.days != null && held >= S.days * C.DAY) await this.sell('days'); else if (S.rule && C.RULES[S.rule.k].f(d, S.rule, i)) await this.sell('rule'); else this.log('hold');
    } else if (s.winding) this.off(); else if (R.buy.every(x => C.RULES[x.k].f(d, x, i))) await this.buy(d.t[i] * 36e5 + H4); else this.log('wait');
  }
  halt(why) { this.s.running = false; this.s.halt = why; this.log(why); }
  async buy(candle) {
    const s = this.s;
    try { const o = await this.broker.buy(this.symbol, s.bank); s.bank = Math.max(0, s.bank - o.quote); s.pos = { qty: o.qty, cost: o.quote, price: o.price, t: this.now(), candle }; this.log('buy', { price: o.price, quote: o.quote, coin: s.coin }); }
    catch (e) { if (e.code === 'LOWFUNDS') this.halt('funds'); else if (e.code === 'UNSURE') this.halt('unsure'); else this.log('error', { m: String(e.message).slice(0, 140) }); }
  }
  async sell(why) {
    const s = this.s, p = s.pos; if (!p) return;
    try {
      const o = await this.broker.sell(this.symbol, p.qty), r = o.quote / p.cost - 1;
      s.bank += o.quote; s.trades.unshift({ in: p.t, out: this.now(), a: p.price, b: o.price, cost: p.cost, got: o.quote, r, why }); if (s.trades.length > 500) s.trades.length = 500;
      s.pos = null; s.pending = null; this.log('sell', { why, price: o.price, r, coin: s.coin, got: o.quote });
      if (s.winding && s.running) this.off();
    } catch (e) {
      if (e.code === 'DUST') { s.pos = null; s.pending = null; this.log('dust'); }
      else if (e.code === 'UNSURE') { s.pending = null; this.halt('unsure'); }
      else { s.pending = why; s.retryAt = this.now() + this.retry; this.log('error', { m: String(e.message).slice(0, 140) }); }   // tried again after a pause
    }
  }
}
module.exports = { Trader, H4 };
