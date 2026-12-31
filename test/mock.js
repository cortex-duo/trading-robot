'use strict';
// A pretend Binance: checks signatures, keeps balances, fills market orders, can lose an answer on purpose.
const crypto = require('crypto');
const KEY = 'k'.repeat(40), SECRET = 's'.repeat(40);
function mock(o = {}) {
  const m = { price: o.price || 50000, free: { USDT: 1000, ...(o.free || {}) }, withdraw: !!o.withdraw, orders: [], posts: 0, drop: false, down: false, skew: 0, fail5: false, bnb: false, tests: 0 };
  const ok = v => ({ ok: true, status: 200, text: async () => JSON.stringify(v) }), bad = (code, msg, status = 400) => ({ ok: false, status, text: async () => JSON.stringify({ code, msg }) });
  m.fetch = async (url, opt = {}) => {
    if (m.down) throw new Error('fetch failed');
    const u = new URL(url), p = Object.fromEntries(u.searchParams), path = u.pathname, method = opt.method || 'GET';
    if (['/api/v3/account', '/api/v3/order', '/api/v3/order/test', '/sapi/v1/account/apiRestrictions'].includes(path)) {
      const sig = crypto.createHmac('sha256', SECRET).update(u.search.slice(1).replace(/&signature=.*$/, '')).digest('hex');
      if (m.skew && Math.abs(+p.timestamp - Date.now() - m.skew) > 1000) return bad(-1021, 'Timestamp for this request is outside of the recvWindow.');
      if ((opt.headers || {})['X-MBX-APIKEY'] !== KEY || p.signature !== sig || !p.timestamp) return bad(-2015, 'Invalid API-key, IP, or permissions for action.', 401);
    }
    if (path === '/api/v3/time') return ok({ serverTime: Date.now() + (m.skew || 1500) });
    if (path === '/api/v3/order/test' && method === 'POST') { m.tests++; return p.type === 'MARKET' && p.quoteOrderQty ? ok({}) : bad(-1102, 'bad order'); }
    if (path === '/api/v3/ticker/price') return ok({ symbol: p.symbol, price: String(m.price) });
    if (path === '/api/v3/klines') return ok(m.klines ? m.klines(p) : []);
    if (path === '/api/v3/exchangeInfo') return ok({ symbols: [{ symbol: p.symbol, status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT', filters: [{ filterType: 'LOT_SIZE', minQty: '0.00001000', stepSize: '0.00001000' }, { filterType: 'NOTIONAL', minNotional: '5.00000000' }] }] });
    if (path === '/api/v3/account') return ok({ canTrade: true, balances: Object.entries(m.free).map(([asset, v]) => ({ asset, free: v.toFixed(8), locked: '0' })) });
    if (path === '/sapi/v1/account/apiRestrictions') return ok({ ipRestrict: false, enableWithdrawals: m.withdraw, enableSpotAndMarginTrading: true, enableReading: true });
    if (path === '/api/v3/order' && method === 'GET') { const x = m.orders.find(q => q.clientOrderId === p.origClientOrderId); if (!x) return bad(-2013, 'Order does not exist.'); const { fills, ...rest } = x; return ok(rest); }
    if (path === '/api/v3/order' && method === 'POST') {
      m.posts++; if (p.type !== 'MARKET' || !p.newClientOrderId) return bad(-1102, 'bad order');
      let qty, quote, fills;
      if (p.side === 'BUY') {
        if (!/^\d+\.\d{2}$/.test(p.quoteOrderQty)) return bad(-1111, 'Precision is over the maximum defined for this asset.');
        if (+p.quoteOrderQty > m.free.USDT + 1e-9) return bad(-2010, 'Account has insufficient balance for requested action.');
        qty = Math.floor(+p.quoteOrderQty / m.price / 1e-5) * 1e-5; quote = qty * m.price; const fee = qty * 0.001;
        m.free.USDT -= quote; m.free.BTC = (m.free.BTC || 0) + qty - fee; if (m.bnb) { m.free.BTC += fee; fills = [{ price: String(m.price), qty: qty.toFixed(8), commission: '0.00010000', commissionAsset: 'BNB' }]; } else fills = [{ price: String(m.price), qty: qty.toFixed(8), commission: fee.toFixed(8), commissionAsset: 'BTC' }];
      } else {
        qty = +p.quantity; if (!/^\d+\.\d{5}$/.test(p.quantity)) return bad(-1013, 'Filter failure: LOT_SIZE');
        if (qty > (m.free.BTC || 0) + 1e-12) return bad(-2010, 'Account has insufficient balance for requested action.'); if (qty * m.price < 5) return bad(-1013, 'Filter failure: NOTIONAL');
        quote = qty * m.price; const fee = quote * 0.001; m.free.BTC -= qty; m.free.USDT += quote - fee; fills = [{ price: String(m.price), qty: qty.toFixed(8), commission: fee.toFixed(8), commissionAsset: 'USDT' }];
      }
      const x = { symbol: p.symbol, clientOrderId: p.newClientOrderId, side: p.side, type: 'MARKET', status: 'FILLED', executedQty: qty.toFixed(8), cummulativeQuoteQty: quote.toFixed(8), fills }; m.orders.push(x);
      if (m.drop) { m.drop = false; throw new Error('socket hang up'); }
      if (m.fail5) { m.fail5 = false; return { ok: false, status: 503, text: async () => JSON.stringify({ code: -1001, msg: 'Internal error; unable to process your request.' }) }; }
      return ok(x);
    }
    return bad(-1, 'unknown ' + path, 404);
  };
  return m;
}
module.exports = { mock, KEY, SECRET };
