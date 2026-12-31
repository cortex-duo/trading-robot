'use strict';
let lang = 'tr'; try { lang = localStorage.getItem('robot.lang') || ((navigator.language || 'tr').startsWith('tr') ? 'tr' : 'en'); } catch (e) {}
let T = TEXT[lang], S = null, sig = {};
const ui = { edit: false, pick: null, ask: false, rec: {}, busy: false, tab: 'log' };
const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loc = () => lang === 'tr' ? 'tr-TR' : 'en-US';
const money = v => v.toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtP = v => v.toLocaleString(loc(), { maximumFractionDigits: v >= 100 ? 2 : v >= 1 ? 4 : 6 });
const pct = r => (r >= 0 ? '+' : '−') + (lang === 'tr' ? '%' : '') + Math.abs(r * 100).toLocaleString(loc(), { maximumFractionDigits: Math.abs(r) >= 1 ? 0 : 1 }) + (lang === 'tr' ? '' : '%');
const when = t => new Date(t).toLocaleString(loc(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const tone = v => v > 0 ? 'up' : v < 0 ? 'down' : '';
function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = 'show' + (bad ? ' bad' : ''); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 4200); }
async function call(name, data) {
  if (ui.busy) return; ui.busy = true; document.body.classList.add('busy');
  try { const r = await fetch('/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data || {}) }), j = await r.json(); if (!r.ok) { toast((T.err[j.error] || j.error) + (j.detail ? ' (' + j.detail + ')' : ''), true); return false; } S = j; return true; }
  catch (e) { toast(T.err.net, true); return false; } finally { ui.busy = false; document.body.classList.remove('busy'); draw(true); }
}
async function poll() { try { const r = await fetch('/api/state'); if (r.status === 401) return location.reload(); S = await r.json(); document.body.classList.remove('lost'); draw(); } catch (e) { document.body.classList.add('lost'); } }
function record(id, coin) {
  const k = id + coin, v = ui.rec[k]; if (v) return v; ui.rec[k] = 'loading';
  fetch('/api/record?id=' + id + '&coin=' + coin).then(r => r.ok ? r.json() : Promise.reject()).then(j => { ui.rec[k] = j; draw(true); }).catch(() => { ui.rec[k] = 'fail'; draw(true); setTimeout(() => { delete ui.rec[k]; }, 15000); });
  return 'loading';
}
const says = r => T.rule[r.k](r);
function plain(r) { const s = r.sell, out = []; if (s.rule) out.push(says(s.rule)); if (s.tp != null) out.push(T.tp(s.tp)); if (s.sl != null) out.push(T.sl(s.sl)); if (s.days != null) out.push(T.days(s.days)); return { buy: r.buy.map(says).join(T.and), sell: out.join(T.or) }; }
const verdict = v => v.ret <= 0 ? ['bad', T.verdictBad] : v.beat !== null && v.beat < .95 ? ['mid', T.verdictLuck] : v.ret < v.hold ? ['mid', T.verdictLess] : ['good', T.verdictGood];
function spark(v) {
  const W = 320, H = 84, all = v.eq.concat(v.heq).map(x => Math.log(Math.max(x, 1e-6))), lo = Math.min(...all), hi = Math.max(...all), y = x => (H - 6 - (Math.log(Math.max(x, 1e-6)) - lo) / (hi - lo || 1) * (H - 12)).toFixed(1), line = a => a.map((x, i) => (i ? 'L' : 'M') + (i * W / (a.length - 1)).toFixed(1) + ' ' + y(x)).join('');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="h" d="${line(v.heq)}"/><path class="r" d="${line(v.eq)}"/></svg>`;
}
function recCard(id, coin) {
  const v = record(id, coin); if (v === 'loading') return `<div class="rec wait">${T.loading}</div>`; if (v === 'fail') return `<div class="rec wait">${T.recFail}</div>`;
  const [cls, word] = verdict(v);
  return `<div class="rec"><h3>${T.recTitle(coin, v.years.toFixed(1).replace('.', lang === 'tr' ? ',' : '.'))}</h3>
  <div class="vs"><div><span>${T.recRobot}</span><b class="${tone(v.ret)}">${pct(v.ret)}</b><small>${T.recDD} ${pct(-v.dd)}</small></div><div><span>${T.recHold}</span><b class="dim">${pct(v.hold)}</b><small>${T.recDD} ${pct(-v.hdd)}</small></div></div>
  ${spark(v)}<div class="key"><i class="r"></i>${T.recRobot}<i class="h"></i>${T.recHold}</div>
  <ul class="facts"><li>${T.recTrades}: <b>${v.trades}</b> (${v.wins} ${T.recWin})</li>${v.beat === null ? '' : `<li>${T.recLuck(Math.round(v.beat * 1000))}</li>`}<li>${T.recYears}: ${v.lastYears.map(y => `<span class="yr ${tone(y.r)}">${y.y} ${pct(y.r)}</span>`).join(' ')}</li></ul>
  <p class="verdict ${cls}">${word}</p><p class="warn">${T.warn}</p></div>`;
}
/* ---------- sections ---------- */
function head() { const live = S.mode === 'live'; return `<header><div class="in"><div class="title"><h1>${T.brand}</h1><p>${T.tag}</p></div><div class="r"><span class="mode ${live ? 'live' : 'paper'}">${live ? T.live : T.paper}</span><button class="lang" data-act="lang">${lang === 'tr' ? 'EN' : 'TR'}</button></div></div></header><p class="strip ${live ? 'live' : 'paper'}">${live ? T.liveLong : T.paperLong}${S.testnet ? ' · ' + T.testnet : ''}</p>`; }
function status() {
  const s = S.s, eq = S.equity, pl = eq - s.budget, min = S.next ? Math.max(0, Math.round((S.next - S.now) / 6e4)) : null, state = !s.setup ? 'notset' : s.running ? 'running' : 'stopped';
  if (!s.setup) return '';
  return `<section class="card status ${state}"><div class="top"><div><div class="pill"><i></i>${T[state]}</div><p class="pos">${s.pos ? T.inCoin(s.coin, fmtP(s.pos.price)) : T.inCash}</p></div>
  <div class="btns">${s.running ? `<button class="btn" data-act="stop">${s.winding ? T.stopNow : T.stop}</button>` : `<button class="btn go" data-act="start">${T.start}</button>`}${s.pos ? `<button class="btn ghost" data-act="sell">${T.sellNow}</button>` : ''}${!s.running && !s.pos ? `<button class="btn ghost" data-act="edit">${T.change}</button>` : ''}</div></div>
  ${s.halt ? `<p class="halt">${T.halt[s.halt]}</p>` : ''}${s.winding ? `<p class="halt amber wind">${T.winding}</p>` : ''}
  <div class="nums"><div><span>${T.value}</span><b>${money(eq)} <em>USDT</em></b><small>${T.since} ${money(s.budget)}</small></div><div><span>${T.profit}</span><b class="${tone(pl)}">${pl >= 0 ? '+' : '−'}${money(Math.abs(pl))} <em>USDT</em></b><small class="${tone(pl)}">${pct(pl / s.budget)}</small></div>
  <div><span>${s.coin} ${T.price}</span><b>${s.price ? fmtP(s.price) : '—'}</b><small>${s.checked ? when(s.checked) : ''}</small></div><div><span>${T.trades}</span><b>${s.trades.length}</b><small>${s.trades.filter(t => t.r > 0).length} ${T.recWin}</small></div></div>
  <div class="foot"><span>${min === null ? T.every : `<b>${T.nextCheck}:</b> ${T.inMin(min)}`}</span><span>${T.brakeAt(money(s.budget * (1 - s.maxLoss / 100)) + ' USDT')}</span></div></section>`;
}
function what() { const s = S.s; if (!s.setup || ui.edit) return ''; const p = plain(s.robot), n = s.id && T.robots[s.id]; return `<section class="card"><h2>${T.what}${n ? ` <span class="tagname">${n[0]} · ${s.coin}</span>` : ''}</h2><dl class="plain"><dt class="up">${T.buys}</dt><dd>${p.buy}.</dd><dt class="down">${T.sells}</dt><dd>${p.sell}.</dd></dl>${s.id ? recCard(s.id, s.coin) : ''}</section>`; }
function setup() {
  const s = S.s; if (s.setup && !ui.edit) return ''; const p = ui.pick || (ui.pick = { id: s.id || 'surfer', coin: s.coin || 'BTC', budget: s.budget || 100, maxLoss: s.maxLoss || 25 });
  return `<section class="card setup"><h2>${T.setupTitle}</h2><div class="cols"><div class="form">
  <h3>${T.step1}</h3><div class="robots">${S.robots.map(r => { const v = ui.rec[r.id + p.coin], n = T.robots[r.id]; return `<button class="robot ${r.id === p.id ? 'on' : ''}" data-pick="id" data-v="${r.id}"><b>${n[0]}</b><span>${n[1]}</span><em class="${v && v.ret !== undefined ? tone(v.ret) : ''}">${v && v.ret !== undefined ? pct(v.ret) : '…'}</em></button>`; }).join('')}</div>
  <h3>${T.step2}</h3><div class="chips">${S.coins.map(c => `<button class="chip ${c === p.coin ? 'on' : ''}" data-pick="coin" data-v="${c}">${c}</button>`).join('')}</div>
  <div class="two"><label><h3>${T.step3}</h3><span class="field"><input id="budget" inputmode="decimal" autocomplete="off" value="${esc(p.budget)}"><em>USDT</em></span><small>${T.budgetHelp}</small></label>
  <label><h3>${T.step4}</h3><span class="field"><input id="maxLoss" inputmode="decimal" autocomplete="off" value="${esc(p.maxLoss)}"><em>%</em></span><small>${T.lossHelp}</small></label></div>
  <div class="btns"><button class="btn go" data-act="save">${T.save}</button>${s.setup ? `<button class="btn ghost" data-act="noedit">${T.cancel}</button>` : ''}</div></div>
  <div class="side"><dl class="plain"><dt class="up">${T.buys}</dt><dd>${plain(S.robots.find(r => r.id === p.id)).buy}.</dd><dt class="down">${T.sells}</dt><dd>${plain(S.robots.find(r => r.id === p.id)).sell}.</dd></dl>${recCard(p.id, p.coin)}</div></div></section>`;
}
function logs() {
  const s = S.s; if (!s.setup && !s.log.length) return '';
  const line = e => { const t = T.log[e.k]; return `<li class="k-${esc(e.k)}"><time>${when(e.t)}</time><span>${esc(typeof t === 'function' ? t(e) : t || e.k)}${e.n > 1 ? `<em>${T.times(e.n)}</em>` : ''}</span></li>`; };
  const rows = s.trades.map(t => `<tr><td>${when(t.in)}<br><small>${fmtP(t.a)}</small></td><td>${when(t.out)}<br><small>${fmtP(t.b)}</small></td><td>${T.why[t.why] || esc(t.why)}</td><td class="${tone(t.r)}">${pct(t.r)}<br><small>${t.got - t.cost >= 0 ? '+' : '−'}${money(Math.abs(t.got - t.cost))}</small></td></tr>`).join('');
  return `<section class="card"><div class="tabs"><button class="${ui.tab === 'log' ? 'on' : ''}" data-tab="log">${T.logTitle}</button><button class="${ui.tab === 'trades' ? 'on' : ''}" data-tab="trades">${T.tradesTitle} (${s.trades.length})</button></div>
  ${ui.tab === 'log' ? (s.log.length ? `<ul class="log">${s.log.map(line).join('')}</ul>` : `<p class="empty">${T.empty}</p>`) : (rows ? `<div class="scroll"><table><thead><tr><th>${T.bought}</th><th>${T.sold}</th><th>${T.reason}</th><th>${T.result}</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<p class="empty">${T.empty}</p>`)}</section>`;
}
function conn() {
  const k = S.keyInfo, live = S.mode === 'live', idle = !S.s.running && !S.s.pos;
  let inner;
  if (!S.hasKeys) inner = `<p class="muted">${T.connNone}</p><ol class="steps">${T.connSteps.map(x => `<li>${x}</li>`).join('')}</ol><form id="keyform" autocomplete="off"><label>${T.key}<input id="key" autocomplete="off" spellcheck="false"></label><label>${T.secret}<input id="secret" type="password" autocomplete="new-password" spellcheck="false"></label><button class="btn" type="submit">${T.connect}</button><small>${T.keyNote}</small></form>`;
  else {
    const row = (name, val, cls) => `<li class="${cls}"><span>${name}</span><b>${val}</b></li>`;
    inner = `<p class="ok"><i></i>${T.connOk} · <code>${esc(S.keyHint)}</code></p>` + (k && k.ok ? `<ul class="checks">${row(T.chkTrade, k.canTrade ? T.yes : T.no, k.canTrade ? 'good' : 'bad')}${row(T.chkWd, k.withdraw === null ? T.unknown : k.withdraw ? T.on : T.off, k.withdraw === false ? 'good' : 'bad')}${row(T.chkIp, k.ip === null ? T.unknown : k.ip ? T.yes : T.ipOff, k.ip ? 'good' : 'mid')}${row(T.chkBal, money(k.usdt) + ' USDT', '')}</ul>` : `<p class="halt">${T.err.keybad}${k && k.error ? ' (' + esc(k.error) + ')' : ''}</p>`)
      + (ui.ask ? `<form id="liveform" class="ask"><p>${T.liveAsk(S.word)}</p><input id="word" autocomplete="off" autocapitalize="characters" spellcheck="false"><div class="btns"><button class="btn danger" type="submit">${T.confirm}</button><button class="btn ghost" type="button" data-act="noask">${T.cancel}</button></div></form>`
        : `<div class="btns">${live ? (idle ? `<button class="btn" data-act="paper">${T.goPaper}</button>` : '') : (S.liveReady && idle ? `<button class="btn danger" data-act="ask">${T.goLive}</button>` : '')}${idle || !live ? `<button class="btn ghost" data-act="forget">${T.forget}</button>` : ''}</div>${!live && !S.liveReady ? `<small>${T.liveNeeds}</small>` : ''}`);
  }
  const n = S.net, nrow = (name, host, x) => `<li class="${x.ok ? 'good' : 'bad'}"><span>${name} <code>${esc(host)}</code></span><b>${x.ok ? T.netOk : x.code === 451 ? T.net451 : T.netNo}</b></li>`;
  const nets = n ? `<ul class="checks net">${nrow(T.netData, n.dataHost, n.data)}${nrow(T.netTrade, n.tradeHost, n.trade)}</ul>${!n.data.ok ? `<p class="halt">${T.netBad}</p>` : !n.trade.ok ? `<p class="halt amber">${T.netWarn}</p>` : ''}` : '';
  const ml = S.mail ? `<p class="mailto">${T.mailTo} <b>${esc(S.mail.to)}</b>${S.mail.last && !S.mail.last.ok ? ` <span class="down">(${T.mailFail})</span>` : ''}</p>` : '';
  return `<section class="card conn"><h2>${T.connTitle}</h2>${nets}${inner}${ml}</section>`;
}
const PARTS = { head: [head, () => [S.mode, S.testnet]], status: [status, () => [S.s.setup, S.s.running, S.s.winding, S.s.halt, S.equity, S.s.price, S.s.pos, S.s.trades.length, S.next && Math.round((S.next - S.now) / 6e4), S.s.budget, S.s.maxLoss]], setup: [setup, () => [S.s.setup, ui.edit, ui.pick && ui.pick.id, ui.pick && ui.pick.coin, Object.keys(ui.rec).map(k => typeof ui.rec[k]).join()]], what: [what, () => [S.s.setup, ui.edit, S.s.id, S.s.coin, Object.keys(ui.rec).map(k => typeof ui.rec[k]).join()]], logs: [logs, () => [ui.tab, S.s.log.length, S.s.log[0], S.s.trades.length]], conn: [conn, () => [S.mail, S.net && [S.net.data, S.net.trade], S.hasKeys, S.keyInfo, S.mode, S.liveReady, ui.ask, S.s.running, !!S.s.pos]] };
function draw(force) {
  if (!S) return; const app = $('#app');
  if (!app.firstChild || force === 'all') { app.innerHTML = '<div id="p-head"></div><main><div id="p-setup"></div><div class="grid"><div class="stack"><div id="p-status"></div><div id="p-logs"></div></div><div class="stack"><div id="p-what"></div><div id="p-conn"></div></div></div></main>'; sig = {}; }
  document.documentElement.lang = lang; document.title = T.brand + ' · ' + (S.mode === 'live' ? T.live : T.paper);
  if (ui.pick && (!S.s.setup || ui.edit)) for (const r of S.robots) record(r.id, ui.pick.coin);
  for (const k in PARTS) { const s = lang + JSON.stringify(PARTS[k][1]()); if (sig[k] === s) continue; const el = $('#p-' + k), a = document.activeElement; if (k !== 'status' && k !== 'head' && a && el.contains(a) && /INPUT/.test(a.tagName) && force !== true) continue; sig[k] = s; el.innerHTML = PARTS[k][0](); }
  $('.grid').classList.toggle('solo', !S.s.setup && !S.s.log.length);
}
const keep = () => { const b = $('#budget'), m = $('#maxLoss'); if (b && ui.pick) { ui.pick.budget = b.value; ui.pick.maxLoss = m.value; } };
const num = v => { let s = String(v).replace(/\s/g, ''); if (lang === 'tr' && /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, ''); else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, ''); return +s.replace(',', '.'); };
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.pick) { keep(); ui.pick[b.dataset.pick] = b.dataset.v; return draw(true); }
  if (b.dataset.tab) { ui.tab = b.dataset.tab; return draw(true); }
  const a = b.dataset.act; if (!a) return;
  if (a === 'lang') { lang = lang === 'tr' ? 'en' : 'tr'; T = TEXT[lang]; try { localStorage.setItem('robot.lang', lang); } catch (x) {} keep(); return draw('all'); }
  if (a === 'edit') { ui.edit = true; ui.pick = null; return draw(true); }
  if (a === 'noedit') { ui.edit = false; return draw(true); }
  if (a === 'ask') { ui.ask = true; return draw(true); }
  if (a === 'noask') { ui.ask = false; return draw(true); }
  if (a === 'save') { keep(); const p = ui.pick; if (await call('setup', { id: p.id, coin: p.coin, budget: num(p.budget), maxLoss: num(p.maxLoss) })) { ui.edit = false; draw(true); window.scrollTo({ top: 0 }); } return; }
  if (a === 'paper') return call('mode', { mode: 'paper' });
  if (['start', 'stop', 'sell', 'forget'].includes(a)) return call(a);
});
document.addEventListener('submit', async e => {
  e.preventDefault();
  if (e.target.id === 'keyform') { const k = $('#key').value, s = $('#secret').value; $('#secret').value = ''; await call('keys', { key: k, secret: s }); }
  if (e.target.id === 'liveform') { if (await call('mode', { mode: 'live', word: $('#word').value.trim().toUpperCase() })) { ui.ask = false; ui.pick = null; draw(true); } }
});
poll(); setInterval(poll, 5000);
