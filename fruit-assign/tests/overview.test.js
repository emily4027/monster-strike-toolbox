const test = require('node:test');
const assert = require('node:assert/strict');
const { slotCounts, progressText, summarize, stockTag, stockSub, emptyText } = require('../overview.js');

test('進度只計有分配的格子', () => {
    assert.deepEqual(slotCounts(['a', 'b', '', ''], [true, false], { b: 1 }, 4),
        { total: 2, got: 1, ready: 1, state: 'todo' });
});

test('空白及缺少陣列', () => {
    for (const args of [[[], [], {}], [undefined, undefined, undefined]]) {
        assert.deepEqual(slotCounts(...args, 4), { total: 0, got: 0, ready: 0, state: 'none' });
    }
});

test('已獲得的格子不算可搬入', () => {
    assert.deepEqual(slotCounts(['a'], [true], { a: 1 }, 4), { total: 1, got: 1, ready: 0, state: 'done' });
});

test('同一隻兩格選同一顆、庫存只有 1 顆：可搬入只算 1，也不改到傳入的庫存', () => {
    const stock = { a: 1 };
    assert.equal(slotCounts(['a', 'a'], [], stock, 4).ready, 1);
    assert.deepEqual(stock, { a: 1 });
});

test('進度文字', () => {
    const partial = { total: 3, got: 1, ready: 0 };
    assert.equal(progressText({ total: 0 }), '尚未分配');
    assert.equal(progressText(partial), '已獲得 1／3');
    assert.equal(progressText({ ...partial, ready: 1 }), '已獲得 1／3・可搬入 1');
    assert.equal(progressText({ total: 3, got: 3 }), '完成');
});

test('匿名範例的缺額、可搬入與庫存', () => {
    const order = ['同族加擊', '同族加命擊', '同族加擊速', '戰型加擊', '戰型加命擊', '戰型加擊速', '將消', '兵消', '速必'];
    const usage = Object.fromEntries(order.map((fruit, i) => [fruit, { total: 1, obtained: +[0, 1, 3].includes(i) }]));
    const stock = { '同族加命擊': 1, '戰型加命擊': 1, '同族加擊速': 1 };
    const { short, ready, ...totals } = summarize({ usage, stock, order });
    assert.deepEqual(totals, { lackTotal: 4, lackKinds: 4, readyTotal: 2, stockTotal: 3, needTotal: 6, assignedTotal: 9 });
    assert.deepEqual(short.map(r => r.fruit), ['戰型加擊速', '將消', '兵消', '速必']);
    assert.deepEqual(ready.map(r => r.fruit), ['同族加擊速', '戰型加命擊']);
});

test('三格等同一顆，缺兩顆且都可選為搬入目標', () => {
    const targets = ['甲', '乙', '丙'].map(char => ({ char, slot: 1 }));
    const { short, ready } = summarize({ usage: { a: { total: 3 } }, stock: { a: 1 }, neededSlots: { a: targets } });
    assert.equal(short[0].lack, 2);
    assert.equal(ready[0].count, 1);
    assert.deepEqual(short[0].targets, targets);
    assert.deepEqual(ready[0].targets, targets);
});

test('依缺額再依清單順序，未知果實排在同額最後', () => {
    const one = { total: 1 };
    const { short } = summarize({ usage: { x: one, b: one, c: { total: 3 }, a: one }, order: ['a', 'b', 'c'] });
    assert.deepEqual(short.map(r => [r.fruit, r.lack]), [['c', 3], ['a', 1], ['b', 1], ['x', 1]]);
});

test('無需求的庫存只算入總數', () => {
    const result = summarize({ stock: { a: 2 } });
    assert.equal(result.stockTotal, 2);
    assert.deepEqual(result.short, []);
    assert.deepEqual(result.ready, []);
});

test('庫存標籤及工作列', () => {
    const usage = { a: { total: 2 } };
    const lack = summarize({ usage });
    const enough = summarize({ usage, stock: { a: 2 } });
    const done = summarize({ usage: { a: { total: 1, obtained: 1 } } });
    assert.deepEqual(stockTag(lack), { text: '缺 1 種・共 2 顆', tone: 'danger' });
    assert.deepEqual(stockTag(enough), { text: '庫存夠補齊', tone: 'ok' });
    assert.deepEqual(stockTag(done), { text: '都拿到了', tone: 'ok' });
    assert.deepEqual(stockTag(summarize({})), { text: '尚無分配', tone: 'muted' });
    assert.deepEqual(stockSub(lack), { text: '缺 2 顆', tone: 'danger' });
    assert.deepEqual(stockSub(enough), { text: '可搬入 2 顆', tone: 'info' });
    assert.deepEqual(stockSub(done), { text: '共 0 顆', tone: 'muted' });
});

test('摘要空狀態', () => {
    assert.equal(emptyText({ needTotal: 1 }, 1), '');
    assert.equal(emptyText({}, 0), '還沒有主力角色。加入角色、選好果實後，這裡會列出還缺哪些，以及庫存裡哪些可以直接搬入。');
    assert.equal(emptyText({ assignedTotal: 0 }, 1), '還沒有替角色選果實。到「主力分配」選好後，這裡會列出還缺哪些。');
    assert.equal(emptyText({ assignedTotal: 1 }, 1), '分配的果實都拿到了，目前不缺。');
});

test('凍結的輸入仍可計算，結果不共用目標物件', () => {
    const usage = Object.freeze({ a: Object.freeze({ total: 2 }) });
    const stock = Object.freeze({ a: 1 });
    const neededSlots = Object.freeze({ a: Object.freeze([Object.freeze({ char: '甲', slot: 1 })]) });
    const result = summarize({ usage, stock, neededSlots });
    assert.notEqual(result.ready[0].targets[0], neededSlots.a[0]);
    assert.equal(result.lackTotal, 1);
});
