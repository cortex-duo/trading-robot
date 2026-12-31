'use strict';
// Starts the real server against the pretend exchange and walks through sign-in, keys and the switch to real money.
const test = require('node:test'), A = require('node:assert'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), { KEY, SECRET } = require('./mock.js');
const root = path.join(__dirname, '..'), sleep = ms => new Promise(r => setTimeout(r, ms));
async function boot(t, { withdraw = false, hosts = '' } = {}) {
  const fx = 9300 + Math.floor(Math.random() * 300), port = fx + 400, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'robot-srv-'));
  const ex = spawn(process.execPath, [path.join(__dirname, 'fake-exchange.js'), String(fx), withdraw ? 'withdraw' : ''], { stdio: 'ignore' });
  const bot = spawn(process.execPath, [path.join(root, 'bot.js')], { stdio: 'ignore', env: { ...process.env, DATA: dir, PORT: String(port), HOSTS: hosts, PUBLIC_BASE: 'http://127.0.0.1:' + fx, TRADE_BASE: 'http://127.0.0.1:' + fx } });
  t.after(() => { ex.kill(); bot.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = 'http://127.0.0.1:' + port; let key;
  for (let i = 0; i < 60; i++) { await sleep(150); try { key = fs.readFileSync(path.join(dir, 'access'), 'utf8').trim(); await fetch(base + '/'); break; } catch (e) {} }
  const call = async (name, body, headers = {}) => { const r = await fetch(base + '/api/' + name, { method: body ? 'POST' : 'GET', headers: { Cookie: 'robot=' + key, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
  return { base, key, dir, call };
}
test('the panel is shut without the key and opens with it, by link or by form', async t => {
  const s = await boot(t);
  A.equal((await fetch(s.base + '/')).status, 401); A.equal((await fetch(s.base + '/api/state')).status, 401); A.equal((await fetch(s.base + '/style.css')).status, 401);
  A.equal((await fetch(s.base + '/?k=nope', { redirect: 'manual' })).status, 403);
  const link = await fetch(s.base + '/?k=' + s.key, { redirect: 'manual' }); A.equal(link.status, 302); A.match(link.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/); A.doesNotMatch(link.headers.get('set-cookie'), /Secure/);
  const form = k => fetch(s.base + '/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-Proto': 'https', Origin: 'null' }, body: 'k=' + encodeURIComponent(k) });
  const ok = await form(s.key); A.equal(ok.status, 303); A.equal(ok.headers.get('location'), '/'); A.match(ok.headers.get('set-cookie'), /; Secure$/);
  A.equal((await form('http://x/?k=' + s.key)).headers.get('location'), '/'); A.equal((await form('wrong')).headers.get('location'), '/?wrong');
  A.equal((await s.call('state')).status, 200); A.equal(await new Promise(ok => require('http').get(s.base + '/api/state', { headers: { Host: 'evil.example', Cookie: 'robot=' + s.key } }, r => { r.resume(); ok(r.statusCode); })), 403);
  A.equal((await s.call('stop', {}, { Origin: 'https://evil.example' })).status, 403); A.equal((await s.call('stop', {}, { Origin: 'null' })).status, 403);
  for (let i = 0; i < 20; i++) await form('wrong' + i); A.equal((await form(s.key)).status, 429); A.equal((await s.call('state')).status, 200);
});
test('a key that can withdraw is refused and not kept', async t => {
  const s = await boot(t, { withdraw: true }), r = await s.call('keys', { key: KEY, secret: SECRET });
  A.equal(r.status, 400); A.equal(r.j.error, 'withdraw'); A.equal(fs.existsSync(path.join(s.dir, 'keys.json')), false); A.equal((await s.call('state')).j.hasKeys, false);
});
test('real money needs a good key, the word and a trial order; the secret never comes back', async t => {
  const s = await boot(t);
  A.equal((await s.call('mode', { mode: 'live', word: 'REAL' })).j.error, 'keys'); A.equal((await s.call('keys', { key: KEY, secret: SECRET + 'x' })).j.error, 'keybad');
  const k = await s.call('keys', { key: KEY, secret: SECRET }); A.equal(k.status, 200); A.equal(k.j.liveReady, true); A.equal(JSON.stringify(k.j).includes(SECRET), false);
  A.equal(fs.statSync(path.join(s.dir, 'keys.json')).mode & 0o777, 0o600);
  A.equal((await s.call('mode', { mode: 'live', word: 'yes' })).j.error, 'word'); A.equal((await s.call('mode', { mode: 'live', word: 'REAL' })).j.mode, 'live');
  await s.call('setup', { id: 'surfer', coin: 'BTC', budget: 5000, maxLoss: 25 }); A.equal((await s.call('start', {})).j.error, 'funds');
  await s.call('setup', { id: 'surfer', coin: 'BTC', budget: 300, maxLoss: 25 }); A.equal((await s.call('start', {})).j.s.running, true);
  A.equal((await s.call('forget', {})).j.error, 'busy'); await s.call('stop', {}); const f = await s.call('forget', {}); A.equal(f.j.mode, 'paper'); A.equal(f.j.hasKeys, false);
});
