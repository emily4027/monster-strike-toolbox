// 執行：node --test tests/
// 角色按鈕分組 (display.js pickerPoolGroups)：舊彈 (rerun) 併進同活動的主卡池
const test = require('node:test');
const assert = require('node:assert/strict');
const { pickerPoolGroups } = require('../display.js');

test('rerun 卡池併進主卡池，新角色在前、重複只留一個', () => {
    const groups = pickerPoolGroups([
        { pool: '咒術迴戰 第3彈', kind: 'collab', chars: ['甲', '乙'] },
        { pool: '咒術迴戰 第3彈・複刻 1', kind: 'collab', rerun: true, chars: ['丙', '乙'] },
        { pool: '咒術迴戰 第3彈・複刻 2', kind: 'collab', rerun: true, chars: ['丁'] },
    ]);
    assert.deepEqual(groups, [{ title: '合作：咒術迴戰 第3彈', kind: 'collab', chars: ['甲', '乙', '丙', '丁'] }]);
});

test('沒有 rerun 的同名複刻是獨立轉蛋，照舊自成一組', () => {
    const groups = pickerPoolGroups([
        { pool: '五等分的新娘（2026-12 複刻）', kind: 'collab', chars: ['甲'] },
        { pool: '怪物彈珠聖誕節×五等分的新娘', kind: 'collab', chars: ['乙'] },
    ]);
    assert.equal(groups.length, 2);
});

test('找不到主卡池的 rerun 自成一組；不同 kind 不互併；不改傳入資料', () => {
    const input = [
        { pool: '舊彈', kind: 'collab', rerun: true, chars: ['甲'] },
        { pool: '限定池', kind: 'limited', chars: ['乙'] },
        { pool: '主池', kind: 'collab', chars: ['丙'] },
    ];
    const before = JSON.stringify(input);
    const groups = pickerPoolGroups(input);
    assert.deepEqual(groups.map((g) => g.title), ['合作：舊彈', '限定：限定池', '合作：主池']);
    assert.equal(JSON.stringify(input), before);
    assert.deepEqual(pickerPoolGroups(undefined), []);
});
