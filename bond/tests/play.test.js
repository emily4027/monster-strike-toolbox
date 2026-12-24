const test = require('node:test');
const assert = require('node:assert/strict');
const screen = require('./play-dom');
const L = require('../bond.js');
const day = '2026-11-08';

function playRound(previous) {
    // X 一場完成，Y 兩場完成。C 留在排程中，讓 A、B 完成後仍可手選出場。
    const accounts = ['A', 'B'];
    const members = ['X', 'Y'];
    let data = L.normalizeData({
        settings: { staminaPerGame: 60 },
        accounts: ['A', 'B', 'C'].map((id) => ({ ...L.makeAccount({ name: id, level: 1500 }), id })),
        roster: [{ id: 'p', social: { platform: 'LINE', handle: '隊友' }, members: [{ id: 'X', name: 'X', level: 1000 }, { id: 'Y', name: 'Y', level: 1250 }] }],
    }, day).data;
    for (let i = 0; i < previous; i++) {
        data = L.normalizeData(L.recordPlayTogether(data, accounts, members, day).data, day).data;
    }
    const before = structuredClone(data);
    const ui = screen(data, members);
    ui.run('playNext = ["A", "B"]; renderPlay();');
    assert.deepEqual(ui.context.data, before);
    const button = ui.get('recordPlayBtn');
    const preview = { label: ui.get('playPreview').label, disabled: !!button.disabled };
    assert.equal(button.label, '＋ 打完這場');
    assert.equal(preview.disabled, previous === 2);
    if (!preview.disabled) button.click();
    return { preview, message: ui.context.message };
}

test('第一場預告與記錄都是 4 段，保留羈完提示', () => {
    const { preview, message } = playRound(0);
    assert.match(preview.label, /4 段/);
    assert.match(message, /\+4 段.*羈完：/);
    assert.doesNotMatch(message, /略過/);
});

test('第二場只預告及記錄 2 段，提示略過今天已羈完的 2 段', () => {
    const { preview, message } = playRound(1);
    assert.match(preview.label, /2 段/);
    assert.match(message, /\+2 段（2 段今天已羈完，已略過）/);
});

test('選取的組合今天全部已羈完時預告 0 段，停用記錄', () => {
    const { preview } = playRound(2);
    assert.match(preview.label, /0 段/);
    assert.equal(preview.disabled, true);
});

test('今天羈完的歷史紀錄沒有隊友名稱：名單照樣畫得出來', () => {
    const row = (id, more) => ({ id, name: id, level: 500, createdAt: 1, bonds: [], history: [], ...more });
    const { data } = L.normalizeData(L.sanitizeData({ settings: { staminaPerGame: 60 }, roster: [], accounts: [
        row('A', { history: [{ id: 'h1', partnerPlayerId: '不在名單', lastCompletedDate: '2026-11-08', endedAt: '2026-11-08' }] }), row('B')] }), '2026-11-08');
    const ui = screen(data, []);
    assert.ok(ui.find((el) => /未命名：已羈完/.test(el.textContent || '') || el.children?.some((c) => typeof c === 'string' && /未命名：已羈完/.test(c))));
});
