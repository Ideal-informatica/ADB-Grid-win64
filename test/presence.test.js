'use strict';
const assert = require('assert');
const { reconcile } = require('../src/presence');

const online = new Map([['usb', 'SM'], ['wifi', 'Redmi']]);
const missing = new Map();
const G = 12000;
const step = (list, t) => reconcile({ online, missing, now: new Map(list.map((s) => [s, 'x'])), t, graceMs: G });

// tudo presente: nada acontece
let r = step(['usb', 'wifi'], 0);
assert.deepStrictEqual([r.added, r.removed, r.reconnected, r.newlyMissing], [[], [], [], []]);

// queda de 6 s (servidor adb reiniciando): ninguém é removido e o retorno é avisado
r = step([], 2000);
assert.deepStrictEqual(r.newlyMissing, ['usb', 'wifi']);
assert.deepStrictEqual(r.removed, []);
r = step([], 6000);
assert.deepStrictEqual(r.removed, []);
r = step(['usb', 'wifi'], 8000);
assert.deepStrictEqual(r.reconnected, [{ serial: 'usb', secs: 6 }, { serial: 'wifi', secs: 6 }]);
assert.strictEqual(missing.size, 0);

// só o Wi-Fi some e não volta: removido depois da tolerância
r = step(['usb'], 10000);
assert.deepStrictEqual(r.newlyMissing, ['wifi']);
r = step(['usb'], 20000);
assert.deepStrictEqual(r.removed, []);
r = step(['usb'], 22001);
assert.deepStrictEqual(r.removed, ['wifi']);

// aparelho novo
online.delete('wifi');
r = step(['usb', 'novo'], 23000);
assert.deepStrictEqual(r.added, ['novo']);
console.log('presence OK');
