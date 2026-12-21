// 2026-12-22 審查第 1 批：備份檢查、較新格式、空洞、轉移目標、快速組合先問、註記有變才寫（取 script.js 的實際程式碼）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const slot = require('../owned-slot.js');
const source = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8').replace(/\r\n/g, '\n');
const part = (a, b) => {
    const from = source.indexOf(a), to = source.indexOf(b, from);
    assert.ok(from >= 0 && to > from, a);
    return source.slice(from, to);
};
const v1 = (extra) => ({ characters: ['甲'], fruitAssignments: { 甲: ['速必', null, ''] }, fruitObtained: { 甲: [true] }, ...extra });

test('備份檢查：接受兩種格式與舊的已獲得寫法', () => {
    slot.assertBackup(v1());
    slot.assertBackup({ characters: [] });
    slot.assertBackup(v1({ fruitObtained: { 甲: { 0: true }, 乙: null } }));
    slot.assertBackup({ ...slot.empty('a_1'), units: ['u_1'], unitFruits: { u_1: ['速必'] } });
});

test('備份檢查：別的工具、壞掉的內容、較新的格式都拒絕', () => {
    for (const bad of [{ players: [], accounts: [] }, {}, v1({ characters: [{}] }), v1({ fruitAssignments: { 甲: '速必' } }), v1({ fruitAssignments: [] }),
        v1({ storageAssignments: { 乙: 1 } }), v1({ fruitObtained: { 甲: 'x' } }), v1({ bankAssignments: 'x' }), v1({ fruitCategories: { 同族: 'x' } }),
        { schema: 2, characters: [] }, { ...slot.empty('a_1'), schema: 3 }]) {
        assert.throws(() => slot.assertBackup(bad), JSON.stringify(bad));
    }
});

test('1.x 陣列中間的空洞補 null，不改原資料', () => {
    const holes = [];
    holes[2] = '同族加擊速';
    const data = { characters: ['甲'], fruitAssignments: { 甲: holes } };
    const packed = slot.pack(data);
    assert.deepEqual(packed.fruitAssignments['甲'], [null, null, '同族加擊速']);
    assert.ok(!(0 in holes));
    assert.ok(!('fruitObtained' in packed));
});

test('較新格式：套用時清空畫面並停止編輯，存檔不送出', () => {
    const code = part('    const newerBlocked', '    // 比對草稿與雲端內容時') + part('    function saveData()', '    function saveLocalChanges()');
    const ctx = { ownedSlot: slot, ownedStorageError: '', editRev: 0, cleared: 0,
        clearMemoryData() { ctx.cleared++; ctx.ownedStorageError = ''; }, normalizeData: assert.fail, resetHistory() {}, bootContext: null };
    vm.runInNewContext(code + '\napplyData({ schema: 3, units: ["u_1"] }); saveData();', ctx);
    assert.equal(ctx.ownedStorageError, slot.NEWER_FORMAT);
    assert.deepEqual([ctx.cleared, ctx.editRev], [1, 0]);
});

function transfer(targetType, target, slotIndex, state) {
    const alerts = [];
    const ctx = { state, alerts, commits: 0, editDisabled: () => false, customAlert: (text) => alerts.push(text), characterText: (id) => id,
        transferTargetSlots: new Map([[target, slotIndex]]), currentTransfer: { sourceType: 'bank', sourceIndex: 0, fruitName: '熱友' },
        DOM: { transferDestinationType: { value: targetType }, transferTargetSelect: { value: target }, fruitTransferModal: {} },
        toggleModal() {}, commit: () => ctx.commits++ };
    vm.runInNewContext(part('    function takeFruitFromSource(', '    // 持有某果實的所有庫存位置') + '\nperformTransfer();', ctx);
    return ctx;
}
const base = (extra) => ({ bankAssignments: ['熱友', ''], storageCharacters: ['乙'], storageAssignments: {}, fruitAssignments: { 甲: ['熱友'] }, fruitObtained: {}, ...extra });

test('轉移：目標還空著就搬，已被佔用或不再等這顆就不動', () => {
    for (const [type, target] of [['bank', '1'], ['storage', '乙'], ['main', '甲']]) {
        const ok = transfer(type, target, 0, base());
        assert.equal(ok.commits, 1, type);
        assert.equal(ok.state.bankAssignments[0], '');
    }
    for (const [type, target, extra] of [
        ['bank', '1', { bankAssignments: ['熱友', '將消'] }], ['storage', '乙', { storageAssignments: { 乙: ['將消'] } }],
        ['storage', '乙', { storageCharacters: [] }], ['main', '甲', { fruitAssignments: { 甲: ['將消'] } }], ['main', '甲', { fruitObtained: { 甲: [true] } }]]) {
        const state = base(extra), before = structuredClone(state);
        const ctx = transfer(type, target, 0, state);
        assert.equal(ctx.commits, 0);
        assert.deepEqual(ctx.state, before);
        assert.match(ctx.alerts[0], /目標已經有變動/);
    }
});

test('快速組合：已有分配先問，寫出會清掉的果實 4；取消就不套用', async () => {
    for (const [assigned, ok, applied, asked] of [[[], false, 1, 0], [['速必', '', '', '熱友'], false, 0, 1], [['速必'], true, 1, 1]]) {
        const messages = [];
        const ctx = { applied: 0, state: { fruitAssignments: { 甲: assigned } }, editDisabled: () => false, $: () => null, PRESETS: [{ fruits: ['a', 'b', 'c'] }],
            confirmEdit: async (text) => { messages.push(text); return ok; }, characterLabel: (name) => name, applyPreset: () => ctx.applied++,
            DOM: { presetCharacterSelect: { selectedIndex: 0 } } };
        await vm.runInNewContext(part('    async function runRowAction(', '    function updatePresetCharacterSelect(') + '\nrunRowAction("甲", "preset:0");', ctx);
        assert.deepEqual([ctx.applied, messages.length], [applied, asked]);
        assert.equal(messages.some((text) => text.includes('果實 4（熱友）也會清空')), assigned.length === 4);
    }
    assert.match(source, /\$\(btnId\)\.onclick = \(\) => runRowAction\(/);
});

function tagger(tags, results) {
    const calls = [];
    const ctx = { calls, pendingTagJobs: 0, tagNotice: '', tagFailed: new Set(), TAG_WAIT_MS: 3000, PRESETS: [{ tag: '同族' }, { tag: '戰型' }],
        ownedUnits: new Map([['u_1', { tags }]]), renderOwnedControls() {}, console: { warn() {} },
        updateOwned: async (edit, done, draw, options) => { calls.push(options); const ok = await results.shift(); if (ok) done(); else options.onError(new Error('x')); return ok; } };
    vm.runInNewContext(part('    // 目前的分配註記和應有的不同才需要寫', '    function renameDrawRecord('), ctx);
    return ctx;
}

test('註記沒變不寫；失敗留下提示，補上後清掉', async () => {
    const ctx = tagger(['限定', '同族'], [false, true]);
    assert.equal(await ctx.editOwnedTags([{ name: 'u_1', tag: '同族' }]), true);
    assert.equal(ctx.calls.length, 0);
    await ctx.editOwnedTags([{ name: 'u_1', tag: '戰型' }]);
    assert.equal(ctx.calls[0].releaseAfter, 3000);
    assert.match(ctx.tagNotice, /1 隻角色的註記沒有更新/);
    await ctx.editOwnedTags([{ name: 'u_1', tag: '戰型' }]);
    assert.equal(ctx.tagNotice, '');
});

test('前一筆註記還在背景更新時，改回原本的註記也要排隊寫', async () => {
    let finish;
    const ctx = tagger(['同族'], [new Promise((resolve) => { finish = resolve; }), true]);
    const first = ctx.editOwnedTags([{ name: 'u_1', tag: '戰型' }]);
    const second = ctx.editOwnedTags([{ name: 'u_1', tag: '同族' }]);
    finish(true);
    await Promise.all([first, second]);
    assert.equal(ctx.calls.length, 2);
    assert.equal(ctx.pendingTagJobs, 0);
});

test('刪除存檔：確認視窗開著時換了存檔就中止，沒換才刪', async () => {
    for (const switchAt of [1, 2, 0]) {
        let asked = 0;
        const deleted = [], alerts = [];
        const ctx = { slotList: ['default', 's2'], currentSlot: 's2', getSelectedSlotText: () => '存檔2', editContext: () => ctx.currentSlot + '|1',
            customConfirm: async () => { if (++asked === switchAt) ctx.currentSlot = 'default'; return true; }, customAlert: (text) => alerts.push(text),
            cloudActive: () => true, saveBlocked: false, savePromise: null, cancelPendingSave() {}, currentUser: { uid: 'u' },
            window: { firebaseModules: { deleteDoc: async (ref) => deleted.push(ref) } }, getCloudDocRef: (uid, id) => id,
            draftStore: { removeSlot() {} }, sessionStorage: { removeItem() {} }, getDataCacheKey: () => '', cloudSlotNames: {}, clearLocalSlotData() {},
            store: { set() {} }, readLocalSlotList: () => [], readJson: () => ({}), LOCAL_SLOT_LIST_KEY: '', LOCAL_SLOT_NAMES_KEY: '',
            persistSlotList: async () => true, changeSlotCore: async () => {} };
        await vm.runInNewContext(part('    async function deleteSlotFlow()', '\n    }\n') + '\n    }\ndeleteSlotFlow();', ctx);
        assert.deepEqual(deleted, switchAt ? [] : ['s2']);
        assert.match(alerts.at(-1), switchAt ? /沒有刪除任何存檔/ : /已刪除/);
    }
});

test('登出與接手草稿都不碰較新格式', async () => {
    const drafts = [{ pageId: 'old', slot: 'a', data: { schema: 3 } }, { pageId: 'old', slot: 'b', data: { schema: 2 } }];
    const ctx = { ownedSlot: slot, pageId: 'me', currentSlot: 'a', draftStore: { list: () => drafts }, claimPage: async () => true, isMyDraft: () => false };
    vm.runInNewContext(part('    async function collectDrafts(', '    const groupBySlot'), ctx);
    assert.deepEqual((await ctx.collectDrafts('u')).map((d) => d.slot), ['b']);
    assert.deepEqual((await ctx.findOrphanDrafts('u')).map((d) => d.slot), ['b']);
});
