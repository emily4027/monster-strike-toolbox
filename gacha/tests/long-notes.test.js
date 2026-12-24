// 備註很長時頁面不能停住。放在有時限的子程序裡跑，太慢就算失敗
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

function runs(code) {
    const child = spawnSync(process.execPath, ['-e', code], { cwd: path.join(__dirname, '..'), timeout: 5000, encoding: 'utf8' });
    assert.equal(child.error?.code, undefined, '五秒內沒有算完');
    assert.equal(child.status, 0, child.stderr);
}
const notes = "const assert = require('node:assert/strict'); const N = require('./notes.js');";

test('數字、空白、乘號很長的備註也能很快算完', () => {
    runs(`${notes}
        const N1 = 400000;
        assert.equal(N.countCharacters('1'.repeat(N1) + '甲'), 1);
        assert.equal(N.formatCharacterString('亞森' + ' '.repeat(N1) + '尼奧', ''), '亞森、尼奧');
        assert.equal(N.formatCharacterString('亞森' + ' '.repeat(N1) + '*2', ''), '亞森*2');
        N.countCharacters('*'.repeat(N1) + '甲');`);
});

test('一筆備註有很多不同角色也能很快算完', () => {
    runs(`${notes}
        const names = Array.from({ length: 150000 }, (_, i) => '角' + i + '色');
        assert.equal(N.parseCharacterList(names.join('、'), '').length, names.length);`);
});

test('果實分配讀同樣的長備註也能很快算完', () => {
    runs(`const s = require('node:fs').readFileSync('../fruit-assign/script.js', 'utf8');
        const parse = new Function(s.slice(s.indexOf('// GACHA_PARSE_BEGIN'), s.indexOf('// GACHA_PARSE_END')) + ';return parseGachaCharacters;')();
        parse('1'.repeat(400000) + '甲');
        parse('*'.repeat(400000) + '甲');`);
});

test('數量的各種寫法：x 只認一個，名稱至少一個字', () => {
    const { parseCharacterList } = require('../notes.js');
    for (const [input, name, count] of [['赫拉X*2', '赫拉X', 2], ['赫拉X2隻', '赫拉', 2], ['亞森**3', '亞森', 3],
        ['亞森5', '亞森5', 1], ['亞森x2個', '亞森', 2], ['12隻', '1', 2]]) {
        assert.deepEqual(parseCharacterList(input, ''), [{ name, count }], input);
    }
});
