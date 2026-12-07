'use strict';
const assert = require('assert');
const { parseLs, parsePkgList, normDir, shq, PKG_RE } = require('../src/parsers');

const ls = `total 56
drwxrwx--x  4 u0_a123 media_rw   3452 2026-11-20 10:21 Android
-rw-rw----  1 u0_a123 media_rw 123456 2026-11-20 10:21 foto de teste.jpg
lrwxrwxrwx  1 root    root         21 2026-01-01 00:00 sdcard -> /storage/self/primary
drwxrwx--x root sdcard_rw 2020-01-01 10:00 Antigo
-rw-rw---- root sdcard_rw 2020-01-01 10:00 sem_tamanho.txt
-rw-r--r-- 1 shell shell 55 Nov 20 10:21 busybox_style.txt
`;
const e = parseLs(ls);
assert.strictEqual(e.length, 6);
assert.deepStrictEqual([e[0].name, e[0].type, e[0].size], ['Android', 'd', 3452]);
assert.deepStrictEqual([e[1].name, e[1].size], ['foto de teste.jpg', 123456]);
assert.deepStrictEqual([e[2].name, e[2].type, e[2].target], ['sdcard', 'l', '/storage/self/primary']);
assert.deepStrictEqual([e[3].name, e[3].size], ['Antigo', null]);
assert.strictEqual(e[4].name, 'sem_tamanho.txt');
assert.strictEqual(e[5].name, 'busybox_style.txt');

const pk = parsePkgList('package:/data/app/~~x==/com.foo-1==/base.apk=com.foo\npackage:com.bar\nlixo\n');
assert.deepStrictEqual(pk, [{ pkg: 'com.foo', path: '/data/app/~~x==/com.foo-1==/base.apk' }, { pkg: 'com.bar', path: '' }]);

assert.strictEqual(normDir('/sdcard'), '/sdcard/');
assert.strictEqual(normDir('//sdcard/../sdcard/Download'), '/sdcard/Download/');
assert.strictEqual(normDir(''), '/sdcard/');
assert.strictEqual(shq("it's"), `'it'\\''s'`);
assert.ok(PKG_RE.test('com.google.android.apps.maps'));
assert.ok(!PKG_RE.test('com.foo; rm -rf /'));
console.log('parsers OK');
