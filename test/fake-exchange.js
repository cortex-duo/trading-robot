'use strict';
// A pretend Binance on a local port, for trying the real-money path without real money: node test/fake-exchange.js 9911 [withdraw]
const http = require('http'), { mock, KEY, SECRET } = require('./mock.js'), m = mock({ withdraw: process.argv[3] === 'withdraw' });
m.klines = () => { const t = Math.floor(Date.now() / 144e5) * 144e5; return [1, 0].map(k => [t - k * 144e5, '50000', '50500', '49500', '50000', '1', t - k * 144e5 + 144e5 - 1]); };
http.createServer(async (q, s) => { const r = await m.fetch('http://x' + q.url, { method: q.method, headers: { 'X-MBX-APIKEY': q.headers['x-mbx-apikey'] } }).catch(() => null); s.writeHead(r ? r.status : 502, { 'Content-Type': 'application/json' }); s.end(r ? await r.text() : '{}'); }).listen(+process.argv[2], '127.0.0.1', () => console.log('fake exchange on', process.argv[2], KEY, SECRET));
