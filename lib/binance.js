'use strict';
// Talks to Binance Spot. Prices come from the public data address; orders go to the trading address with the user's own key.
const crypto = require('crypto');
const PUBLIC = 'https://data-api.binance.vision', TRADE = 'https://api.binance.com', TESTNET = 'https://testnet.binance.vision';
const sleep = ms => new Promise(r => setTimeout(r, ms)), yes = v => String(v) === 'true';
class ApiError extends Error { constructor(message, code) { super(message); this.code = code; } }

function toData(rows) {
  const n = rows.length, d = { n, t: new Float64Array(n), o: new Float64Array(n), h: new Float64Array(n), l: new Float64Array(n), c: new Float64Array(n), memo: {} };
  rows.forEach((k, i) => { d.t[i] = k[0] / 36e5; d.o[i] = +k[1]; d.h[i] = +k[2]; d.l[i] = +k[3]; d.c[i] = +k[4]; });
  return d;
}

class Binance {
  constructor(o = {}) {
    this.key = o.key || ''; this.secret = o.secret || ''; this.testnet = !!o.testnet;
    this.tradeBase = o.tradeBase || (o.testnet ? TESTNET : TRADE); this.publicBase = o.publicBase || (o.testnet ? TESTNET : PUBLIC);
    this.fetch = o.fetch || fetch; this.now = o.now || Date.now; this.wait = o.wait ?? 3000; this.offset = 0; this.info = {};
  }
  async call(url, opt = {}) {
    if (this.now() < (this.paused || 0)) throw new ApiError('rate limit: waiting', 'LIMIT');
    let r, text; try { r = await this.fetch(url, { ...opt, signal: AbortSignal.timeout(12000) }); text = await r.text(); } catch (e) { throw new ApiError('no connection: ' + e.message, 'NET'); }
    let j; try { j = JSON.parse(text); } catch (e) { throw new ApiError('unreadable answer (' + r.status + ')', 'BAD'); }
    if (r.status === 429 || r.status === 418) { this.paused = this.now() + 1000 * Math.min(3600, Math.max(30, +r.headers?.get?.('retry-after') || 60)); throw new ApiError('rate limit', 'LIMIT'); }   // asked to slow down: nothing was carried out
    if (r.status >= 500) throw new ApiError('exchange error ' + r.status, 'BAD');   // Binance: on 5xx the outcome is unknown
    if (!r.ok || (j && j.code < 0)) throw new ApiError(j.msg || 'error ' + r.status, j.code || r.status);
    return j;
  }
  pub(path, p = {}) { return this.call(this.publicBase + path + '?' + new URLSearchParams(p)); }
  // A request refused because the clocks disagree (-1021) was not carried out: set the clock and send it once more.
  async signed(method, path, p = {}) {
    try { return await this.once(method, path, p); } catch (e) { if (e.code !== -1021) throw e; await this.sync(); return this.once(method, path, p); }
  }
  sign(query) { return crypto.createHmac('sha256', this.secret).update(query).digest('hex'); }
  async once(method, path, p = {}) {
    if (!this.key || !this.secret) throw new ApiError('no key', 'NOKEY');
    const q = new URLSearchParams({ ...p, recvWindow: 5000, timestamp: this.now() + this.offset }).toString(), sig = this.sign(q);
    return this.call(this.tradeBase + path + '?' + q + '&signature=' + sig, { method, headers: { 'X-MBX-APIKEY': this.key } });
  }
  async sync() { this.offset = (await this.call((this.key ? this.tradeBase : this.publicBase) + '/api/v3/time')).serverTime - this.now(); }
  // Asks Binance to check a signed order without carrying it out.
  async testOrder(symbol) { try { await this.signed('POST', '/api/v3/order/test', { symbol, side: 'BUY', type: 'MARKET', quoteOrderQty: '10.00' }); } catch (e) { if (e.code !== -2010) throw e; } }
  async price(symbol) { return +(await this.pub('/api/v3/ticker/price', { symbol })).price; }
  closed(rows) { const now = this.now() + this.offset; return rows.filter(k => k[6] < now); }
  // The newest n closed 4-hour candles.
  async candles(symbol, n = 1500) {
    let rows = [], end;
    while (rows.length < n + 1) { const p = { symbol, interval: '4h', limit: 1000 }; if (end) p.endTime = end; const j = await this.pub('/api/v3/klines', p); if (!j.length) break; rows = j.concat(rows); end = j[0][0] - 1; if (j.length < 1000) break; }
    return toData(this.closed(rows).slice(-n));
  }
  // Every closed 4-hour candle since the coin was listed.
  async history(symbol) {
    let rows = [], start = 0;
    for (;;) { const j = await this.pub('/api/v3/klines', { symbol, interval: '4h', limit: 1000, startTime: start }); rows = rows.concat(j); if (j.length < 1000) break; start = j[j.length - 1][0] + 1; }
    return this.closed(rows).map(k => [k[0], +k[1], +k[2], +k[3], +k[4]]);
  }
  async filters(symbol) {
    if (this.info[symbol]) return this.info[symbol];
    const s = (await this.pub('/api/v3/exchangeInfo', { symbol })).symbols[0], f = k => s.filters.find(x => x.filterType === k) || {}, no = f('NOTIONAL').minNotional ? f('NOTIONAL') : f('MIN_NOTIONAL');
    return this.info[symbol] = { base: s.baseAsset, quote: s.quoteAsset, trading: s.status === 'TRADING', step: +f('LOT_SIZE').stepSize || 1e-8, minQty: +f('LOT_SIZE').minQty || 0, minNotional: +no.minNotional || 5 };
  }
  async account() { const j = await this.signed('GET', '/api/v3/account', { omitZeroBalances: true }), free = {}; for (const b of j.balances || []) free[b.asset] = +b.free; return { canTrade: j.canTrade !== false, free }; }
  // What the key is allowed to do. null when it cannot be checked (the test network has no such address).
  async restrictions() {
    if (this.testnet) return null;
    try { const j = await this.signed('GET', '/sapi/v1/account/apiRestrictions'); return { withdraw: yes(j.enableWithdrawals), trade: yes(j.enableSpotAndMarginTrading), ip: yes(j.ipRestrict) }; }
    catch (e) { if (e.code === 'NET') throw e; return null; }
  }
  async find(symbol, id) { try { return await this.signed('GET', '/api/v3/order', { symbol, origClientOrderId: id }); } catch (e) { if (e.code === -2013) return null; throw e; } }
  // Market order. If the answer is lost on the way, it looks the order up by its id and never sends it twice.
  async order({ symbol, side, quote, qty, id }) {
    const p = { symbol, side, type: 'MARKET', newClientOrderId: id, newOrderRespType: 'FULL' }; if (quote != null) p.quoteOrderQty = quote; else p.quantity = qty;
    let j;
    try { j = await this.signed('POST', '/api/v3/order', p); }
    catch (e) {
      if (e.code !== 'NET' && e.code !== 'BAD') throw e;
      // Two looks, the second more than 5 s after sending: Binance refuses a request older than recvWindow, so "not there" is then final.
      j = undefined; for (const w of [this.wait, this.wait * 1.4]) { await sleep(w); try { j = await this.find(symbol, id); if (j) break; } catch (x) { j = undefined; } }
      if (j === undefined) throw new ApiError('order could not be confirmed', 'UNSURE');
      if (j === null) throw new ApiError('order did not reach the exchange', 'NET');
    }
    return this.fill(j, await this.filters(symbol));
  }
  fill(j, f) {
    let feeBase = 0, feeQuote = 0; const qty = +j.executedQty, quote = +j.cummulativeQuoteQty;
    for (const x of j.fills || []) { if (x.commissionAsset === f.base) feeBase += +x.commission; else if (x.commissionAsset === f.quote) feeQuote += +x.commission; }
    if (!j.fills) { if (j.side === 'BUY') feeBase = qty * 0.001; else feeQuote = quote * 0.001; }   // looked-up orders carry no fee detail: assume the standard fee
    if (!(qty > 0)) throw new ApiError('order was not filled (' + j.status + ')', 'NOFILL');
    return j.side === 'BUY' ? { qty: qty - feeBase, quote: quote + feeQuote, price: quote / qty, id: j.clientOrderId } : { qty, quote: quote - feeQuote, price: quote / qty, id: j.clientOrderId };
  }
}
module.exports = { Binance, ApiError, toData, PUBLIC, TRADE, TESTNET };
