const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const L = require('../bond.js');

// 只執行一起打的畫面與點擊流程，避免啟動瀏覽器儲存和雲端同步。
const source = readFileSync(require.resolve('../script.js'), 'utf8');
const play = source.slice(source.indexOf('const pillsJoined ='), source.indexOf('function renderTabs()'));
const day = '2026-11-08';

function playRound(previous) {
    // X 一場完成，Y 兩場完成。C 留在排程中，讓 A、B 完成後仍可手選出場。
    const accounts = ['A', 'B'];
    const members = ['X', 'Y'];
    let data = L.normalizeData({
        settings: { staminaPerGame: 60 },
        accounts: ['A', 'B', 'C'].map((id) => ({ ...L.makeAccount({ name: id, level: 1500 }), id })),
        roster: [{ id: 'p', members: [{ id: 'X', name: 'X', level: 1000 }, { id: 'Y', name: 'Y', level: 1250 }] }],
    }, day).data;
    for (let i = 0; i < previous; i++) {
        data = L.normalizeData(L.recordPlayTogether(data, accounts, members, day).data, day).data;
    }
    let button, message;
    const context = {
        L, data, today: () => day, playAccounts: null, playNext: accounts, playMembers: members,
        MAX_PLAY_MEMBERS: 3, accColor: () => '', accPill: () => '', icon: () => '',
        $: () => ({ replaceChildren() {} }),
        h(tag, props, ...children) {
            if (tag === 'button' && children.join('').includes('打完這場')) {
                button = { label: children.join(''), ...props };
            }
        },
        commit: (mutate) => mutate(),
        showToast: (text) => { message = text; },
    };
    const before = structuredClone(data);
    vm.runInNewContext(play + '\nrenderPlay();', context);
    assert.deepEqual(context.data, before);
    const preview = button;
    if (!preview.disabled) preview.onclick();
    return { preview, message };
}

test('第一場預告與記錄都是 4 段，保留達成提示', () => {
    const { preview, message } = playRound(0);
    assert.match(preview.label, /4 段/);
    assert.match(message, /\+4 段.*達成/);
    assert.doesNotMatch(message, /略過/);
});

test('第二場只預告及記錄 2 段，提示略過今天已完成的 2 段', () => {
    const { preview, message } = playRound(1);
    assert.match(preview.label, /2 段/);
    assert.match(message, /\+2 段（2 段今天已完成，已略過）/);
});

test('選取的組合今天全部已完成時預告 0 段，停用記錄', () => {
    const { preview } = playRound(2);
    assert.match(preview.label, /0 段/);
    assert.equal(preview.disabled, true);
});
