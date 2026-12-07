'use strict';
const assert = require('assert');
const { fitBounds } = require('../src/winstate');

const one = [{ x: 0, y: 0, width: 1920, height: 1040 }];
const two = [...one, { x: 1920, y: 0, width: 1920, height: 1040 }];

assert.deepStrictEqual(fitBounds(null, one), { width: 1400, height: 900 });
assert.deepStrictEqual(fitBounds({ x: 100, y: 50, width: 1000, height: 700 }, one), { x: 100, y: 50, width: 1000, height: 700 });
// janela estava no 2º monitor, que não existe mais: mantém o tamanho e deixa o sistema posicionar
assert.deepStrictEqual(fitBounds({ x: 2500, y: 100, width: 1000, height: 700 }, one), { width: 1000, height: 700 });
assert.deepStrictEqual(fitBounds({ x: 2500, y: 100, width: 1000, height: 700 }, two), { x: 2500, y: 100, width: 1000, height: 700 });
// só uma pontinha visível não conta
assert.strictEqual(fitBounds({ x: 1900, y: 100, width: 1000, height: 700 }, one).x, undefined);
// tamanhos absurdos voltam ao padrão
assert.deepStrictEqual(fitBounds({ x: 0, y: 0, width: 50, height: 20 }, one), { x: 0, y: 0, width: 1400, height: 900 });
assert.deepStrictEqual(fitBounds({ x: 'a', y: null, width: 'b', height: NaN }, one), { width: 1400, height: 900 });
console.log('winstate OK');
