'use strict';
const assert = require('assert');
const { safeUrl, aboutData } = require('../src/about');

assert.strictEqual(safeUrl('https://exemplo.com/x'), 'https://exemplo.com/x');
assert.strictEqual(safeUrl('mailto:a@b.com'), 'mailto:a@b.com');
for (const bad of ['', null, undefined, 42, 'http://x.com', 'file:///C:/x', 'javascript:alert(1)', 'https://a.com/ b', 'https://a.com/"x']) {
  assert.strictEqual(safeUrl(bad), null, String(bad));
}
const d = aboutData();
assert.strictEqual(d.developer, 'Ismael Pereira');
assert.ok(d.brand && d.role && d.intro);
assert.deepStrictEqual(d.contacts.map((c) => c.url), ['https://t.me/idealinformatica', 'https://github.com/Ideal-informatica', 'https://t.me/IdealinformaticaSources', 'https://github.com/Ideal-informatica/ADB-Grid-win64']);   // só os canais oficiais
assert.ok(d.contacts.every((c) => safeUrl(c.url)));
console.log('about.test.js ok');
