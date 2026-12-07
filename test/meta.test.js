'use strict';
const assert = require('assert');
const { parseInstallTimes, parseUsageStats, parseDiskStats, parseSizes, parseStat, parseDu } = require('../src/parsers');

const it = parseInstallTimes(`  Package [com.whatsapp] (a1b2c3d):
    firstInstallTime=2026-05-19 11:24:55
    lastUpdateTime=2026-06-16 21:10:22
  Package [com.foo.bar] (ffee):
    firstInstallTime=2025-01-02 03:04:05
    lastUpdateTime=2025-01-02 03:04:05
Hidden system packages:
  Package [com.whatsapp] (zzz):
    firstInstallTime=1999-01-01 00:00:00
`);
assert.deepStrictEqual(it.get('com.whatsapp'), { installed: '2026-05-19 11:24:55', updated: '2026-06-16 21:10:22' });
assert.strictEqual(it.get('com.foo.bar').installed, '2025-01-02 03:04:05');

const us = parseUsageStats(`In-memory daily stats
  package=com.whatsapp totalTimeUsed="+1m" lastTimeUsed="2026-06-16 21:10:22" totalTimeVisible="+1m" lastTimeVisible="2026-06-16 21:10:22"
In-memory weekly stats
  package=com.whatsapp totalTimeUsed="+5m" lastTimeUsed="2026-06-18 08:00:00" totalTimeVisible="+5m"
  package=com.nunca.usado totalTimeUsed="+0s" lastTimeUsed="1970-01-01 00:00:00"
  package=com.numerico lastTimeUsed=1781000000000
`);
assert.strictEqual(us.get('com.whatsapp'), '2026-06-18 08:00:00');
assert.ok(!us.has('com.nunca.usado'));
assert.ok(/^20\d\d-/.test(us.get('com.numerico')));

const ds = parseDiskStats(`Latency: foo
App Size: 1
Package Names: ["com.a","com.b"]
App Sizes: [1000,2000]
App Data Sizes: [10,20]
Cache Sizes: [1,2]
`);
assert.deepStrictEqual(ds.get('com.a'), { app: 1000, data: 10, cache: 1 });
assert.deepStrictEqual(ds.get('com.b'), { app: 2000, data: 20, cache: 2 });
assert.strictEqual(parseDiskStats('nada').size, 0);

assert.strictEqual(parseSizes('1234 /data/app/x/base.apk\nlixo\n').get('/data/app/x/base.apk'), 1234);

const st = parseStat('regular file|2400000|-rw-rw----|660|u0_a123|media_rw|2026-06-16 21:10:22.000000000 +0000|2026-05-19 11:24:00.123456789 +0000|2026-05-19 11:24:00.000000000 +0000');
assert.deepStrictEqual([st.kind, st.dir, st.size, st.perms, st.octal, st.owner, st.group, st.modified], ['Arquivo', false, 2400000, '-rw-rw----', '660', 'u0_a123', 'media_rw', '2026-05-19 11:24:00']);
assert.strictEqual(parseStat('directory|4096|drwxrwx--x|771|u|g|a|b|c').dir, true);
assert.strictEqual(parseStat('lixo'), null);

assert.deepStrictEqual(parseDu('2048\t/sdcard/Silvia\n12\t/sdcard/outra pasta\n'), [{ kb: 2048, path: '/sdcard/Silvia' }, { kb: 12, path: '/sdcard/outra pasta' }]);
const { parseAppInfo } = require('../src/parsers');
const info = parseAppInfo(`Packages:
  Package [com.foo.bar] (abc123):
    userId=10123
    codePath=/data/app/~~x==/com.foo.bar-y==
    primaryCpuAbi=arm64-v8a
    versionCode=1234 minSdk=21 targetSdk=33
    versionName=1.2.3
    flags=[ HAS_CODE ALLOW_CLEAR_USER_DATA ]
    dataDir=/data/user/0/com.foo.bar
    firstInstallTime=2026-05-19 11:24:55
    lastUpdateTime=2026-06-16 21:10:22
    installerPackageName=com.android.vending
    requested permissions:
      android.permission.INTERNET
      android.permission.CAMERA
    install permissions:
      android.permission.INTERNET: granted=true
    User 0: ceDataInode=1 installed=true hidden=false suspended=false stopped=true notLaunched=false enabled=0 instant=false
      runtime permissions:
        android.permission.CAMERA: granted=true, flags=[ USER_SET]
`);
assert.deepStrictEqual([info.versionName, info.versionCode, info.minSdk, info.targetSdk, info.uid, info.installer, info.abi], ['1.2.3', '1234', '21', '33', '10123', 'com.android.vending', 'arm64-v8a']);
assert.deepStrictEqual([info.installed, info.codePath, info.dataDir, info.system, info.state, info.stopped, info.requested, info.granted],
  ['2026-05-19 11:24:55', '/data/app/~~x==/com.foo.bar-y==', '/data/user/0/com.foo.bar', false, 'Padrão (ativado)', true, 2, 2]);
console.log('meta OK');
