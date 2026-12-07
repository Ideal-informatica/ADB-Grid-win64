'use strict';
const el = document.getElementById('log');
const add = (t) => { el.textContent += t + '\n'; el.scrollTop = el.scrollHeight; };
api.logHistory().then((l) => { el.textContent = l.length ? l.join('\n') + '\n' : ''; el.scrollTop = el.scrollHeight; });
api.onLog(add);
api.onLogClear(() => { el.textContent = ''; });
document.getElementById('logclear').addEventListener('click', () => api.clearLog());
document.getElementById('logcopy').addEventListener('click', () => navigator.clipboard.writeText(el.textContent));
