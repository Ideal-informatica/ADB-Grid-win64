'use strict';
const assert = require('assert');
const { parseOverview } = require('../src/parsers');
const { exifInfo, rotationOf } = require('../src/exif');

const o = parseOverview(`##name
null
##brand
xiaomi
##model
Redmi Note 8
##serial
f9796891
##release
11
##sdk
30
##kernel
4.14.190-perf-gceaf914a4ae1-dirty
##platform
ginkgo
##abi
arm64-v8a
##cpus
8
##df
Filesystem     1K-blocks     Used Available Use% Mounted on
/dev/block/dm-4 48940000 40920000   7000000  86% /data
##mem
MemTotal:        3722044 kB
##wmsize
Physical size: 1080x2340
##wmdens
Physical density: 440
##font
0.8
##wifi
  mWifiInfo SSID: "Ideal Informatica", BSSID: aa:bb:cc:dd:ee:ff, MAC: fc:19:99:96:b7:e5, Supplicant state: COMPLETED, IP: /192.168.0.40, Link speed: 72Mbps
##ip
    inet 192.168.0.40/24 brd 192.168.0.255 scope global wlan0
##mac
fc:19:99:96:b7:e5
`);
assert.strictEqual(o.name, 'Redmi Note 8');
assert.strictEqual(o.android, 'Android 11 (API 30)');
assert.strictEqual(o.cpu, 'ginkgo 8 Núcleos (arm64-v8a)');
assert.strictEqual(o.storage, '40.92G / 48.94G');
assert.strictEqual(o.memory, '3.55G');
assert.strictEqual(o.physRes, '1080x2340 (440dpi)');
assert.strictEqual(o.fontScale, '0.8x');
assert.strictEqual(o.wifi, 'Ideal Informatica');
assert.strictEqual(o.ip, '192.168.0.40');
assert.strictEqual(o.mac, 'fc:19:99:96:b7:e5');

// JPEG com EXIF (little-endian): IFD0 com orientação 6 e IFD1 com miniatura
function makeJpeg() {
  const thumb = Buffer.from([0xff, 0xd8, 1, 2, 3, 4, 0xff, 0xd9]);
  const tiff = Buffer.alloc(8 + 2 + 12 + 4 + 2 + 24 + 4 + thumb.length);
  tiff.write('II', 0); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4);
  let p = 8; tiff.writeUInt16LE(1, p); p += 2;
  tiff.writeUInt16LE(0x0112, p); tiff.writeUInt16LE(3, p + 2); tiff.writeUInt32LE(1, p + 4); tiff.writeUInt16LE(6, p + 8); p += 12;
  tiff.writeUInt32LE(p + 4, p); p += 4;                                   // próximo IFD logo após
  tiff.writeUInt16LE(2, p); p += 2;
  const dataOff = p + 24 + 4;
  tiff.writeUInt16LE(0x0201, p); tiff.writeUInt16LE(4, p + 2); tiff.writeUInt32LE(1, p + 4); tiff.writeUInt32LE(dataOff, p + 8); p += 12;
  tiff.writeUInt16LE(0x0202, p); tiff.writeUInt16LE(4, p + 2); tiff.writeUInt32LE(1, p + 4); tiff.writeUInt32LE(thumb.length, p + 8); p += 12;
  tiff.writeUInt32LE(0, p); p += 4;
  thumb.copy(tiff, p);
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const hdr = Buffer.alloc(4); hdr.writeUInt16BE(0xffe1, 0); hdr.writeUInt16BE(app1.length + 2, 2);
  return { jpeg: Buffer.concat([Buffer.from([0xff, 0xd8]), hdr, app1, Buffer.from([0xff, 0xd9])]), thumb };
}
const { jpeg, thumb } = makeJpeg();
const info = exifInfo(jpeg);
assert.strictEqual(info.orientation, 6);
assert.ok(info.thumb && info.thumb.equals(thumb));
assert.strictEqual(rotationOf(info.orientation), 90);
assert.strictEqual(exifInfo(Buffer.from('não é jpeg, só texto qualquer')), null);
const { parseStatus } = require('../src/parsers');
const st = parseStatus(`  AC powered: false
  USB powered: true
  Wireless powered: false
  status: 2
  level: 100
  voltage: 4240
  temperature: 377
##focus
  mCurrentFocus=Window{4a1b2c u0 shorts.drama.video/com.yxcorp.gifshow.commercialization.feature.reward.RewardedAdKwaiActivity}
  mFocusedApp=ActivityRecord{9f u0 shorts.drama.video/.MainActivity t12}
`);
assert.strictEqual(st.battery.level, 100);
assert.strictEqual(st.battery.volt, '4.24');
assert.strictEqual(st.battery.temp, '37.7');
assert.strictEqual(st.battery.charging, true);
assert.strictEqual(st.activity.pkg, 'shorts.drama.video');
assert.strictEqual(st.activity.text, 'shorts.drama.video/com.yxcorp.gifshow.commercialization.feature.reward.RewardedAdKwaiActivity');
const st2 = parseStatus('level: 55\nvoltage: 3900\ntemperature: 300\nstatus: 3\nAC powered: false\n##focus\n  mCurrentFocus=null\n  mFocusedApp=ActivityRecord{1 u0 com.android.launcher/.Launcher t2}\n');
assert.strictEqual(st2.battery.charging, false);
assert.strictEqual(st2.activity.text, 'com.android.launcher/.Launcher');
assert.strictEqual(parseStatus('level: 1\n##focus\n  mCurrentFocus=Window{1 u0 com.google.android.apps.youtube.music/com.google.android.apps.youtube.music.activities.MusicActivity}\n').activity.text, 'com.google.android.apps.youtube.music/.activities.MusicActivity');
const st3 = parseStatus('level: 80\n##focus\n  mCurrentFocus=null\n##vol\n[cmd] volume is 7 in range [0..15]\n');
assert.deepStrictEqual(st3.volume, { level: 7, min: 0, max: 15, muted: false });
assert.strictEqual(parseStatus('level: 80\n##focus\n').volume, null);
// plano B do volume: dumpsys audio (quando `cmd media_session` não responde)
const st4 = parseStatus(`level: 70
##focus
  mCurrentFocus=null
##vol
Error: unknown command
##audio
- STREAM_MUSIC:
   Muted: false
   Min: 0
   Max: 15
   Current: 2 (speaker): 9, 4 (headset): 5, 40000000 (default): 15
   Devices: speaker
`);
assert.deepStrictEqual(st4.volume, { level: 9, min: 0, max: 15, muted: false });
assert.strictEqual(parseStatus('level: 1\n##vol\nVolume is 3 in range [0..15]\n').volume.level, 3);
console.log('overview+exif OK');
