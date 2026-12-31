'use strict';
// Sends one plain e-mail through an SMTP server that accepts mail without a password (normally the one on this machine).
const net = require('net');
const ADDR = /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
function send({ host = '127.0.0.1', port = 25, from, to, subject, text }) {
  return new Promise((ok, no) => {
    if (!ADDR.test(from) || !ADDR.test(to)) return no(new Error('bad address'));
    const b64 = s => Buffer.from(s, 'utf8').toString('base64'), body = b64(text).replace(/(.{76})/g, '$1\r\n');
    const msg = ['From: Robot <' + from + '>', 'To: <' + to + '>', 'Subject: =?UTF-8?B?' + b64(String(subject).replace(/[\r\n]+/g, ' ').slice(0, 150)) + '?=', 'Date: ' + new Date().toUTCString().replace('GMT', '+0000'), 'Message-ID: <' + Date.now().toString(36) + Math.random().toString(36).slice(2) + '@' + from.split('@')[1] + '>', 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', body].join('\r\n');
    const steps = [[220, 'EHLO localhost'], [250, 'MAIL FROM:<' + from + '>'], [250, 'RCPT TO:<' + to + '>'], [250, 'DATA'], [354, msg + '\r\n.'], [250, 'QUIT'], [221, null]];
    const s = net.createConnection(port, host); let i = 0, buf = '', done = false; const end = e => { if (done) return; done = true; s.destroy(); e ? no(e) : ok(); };
    s.setTimeout(15000, () => end(new Error('mail server did not answer'))); s.on('error', end); s.on('close', () => end(i >= 6 ? null : new Error('mail server closed the connection')));
    s.on('data', d => {
      buf += d; let m;
      while ((m = /^(\d{3})([ -])[^\n]*\n/.exec(buf))) {
        buf = buf.slice(m[0].length); if (m[2] === '-') continue;            // a longer answer goes on
        const [want, next] = steps[i]; if (+m[1] !== want) return end(new Error('mail refused: ' + m[0].trim().slice(0, 120)));
        i++; if (next === null) return end(); s.write(next + '\r\n');
      }
    });
  });
}
module.exports = { send, ADDR };
