'use strict';
const crypto = require('crypto'), { ApiError } = require('./binance.js');
const uid = () => 'rb' + Date.now().toString(36) + crypto.randomBytes(5).toString('hex');

// Practice: real prices, no orders. Charges the same fee and a small slippage so results are not flattering.
class Paper {
  constructor(market, cost = { fee: 0.001, slip: 0.0005 }) { this.market = market; this.cost = cost; }
  async buy(symbol, quote) { if (quote < 5.25) throw new ApiError('too little', 'LOWFUNDS'); const p = await this.market.price(symbol) * (1 + this.cost.slip); return { qty: quote / p * (1 - this.cost.fee), quote, price: p }; }
  async sell(symbol, qty) { const p = await this.market.price(symbol) * (1 - this.cost.slip); return { qty, quote: qty * p * (1 - this.cost.fee), price: p }; }
}

// Real orders on the user's own Binance Spot account. Never spends more than it is given, never more than is free.
class Live {
  constructor(api) { this.api = api; }
  async buy(symbol, quote) {
    const f = await this.api.filters(symbol), a = await this.api.account(), spend = Math.floor(Math.min(quote, a.free[f.quote] || 0) * 100) / 100;
    if (!f.trading) throw new ApiError('trading is paused for ' + symbol, 'PAUSED');
    if (spend < f.minNotional * 1.05) throw new ApiError('not enough ' + f.quote, 'LOWFUNDS');
    return this.api.order({ symbol, side: 'BUY', quote: spend.toFixed(2), id: uid() });
  }
  async sell(symbol, qty) {
    const f = await this.api.filters(symbol), a = await this.api.account(), have = Math.min(qty, a.free[f.base] || 0), dec = Math.max(0, Math.round(-Math.log10(f.step))), q = Math.floor(have / f.step + 1e-9) * f.step;
    if (q < f.minQty || q * await this.api.price(symbol) < f.minNotional) throw new ApiError('too small to sell', 'DUST');
    return this.api.order({ symbol, side: 'SELL', qty: q.toFixed(dec), id: uid() });
  }
}
module.exports = { Paper, Live };
