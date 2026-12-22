// 讀不到雲端：保留畫面、停止編輯、重試；還原別的存檔的備份；重畫後放回焦點（取 script.js 的實際程式碼）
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
const holdCode = part('    // CLOUD_READ_BEGIN', '    // CLOUD_READ_END');

function screen(over = {}) {
    const ctx = { cloudReadFailed: null, isCloudLoading: false, editRev: 3, savedRev: 1, slotAttempts: [1], draftOk: true, bootContext: {}, currentSlot: 's1',
        slotDocBase: { slot: 's1', exists: true, version: 2 }, cloudSlotListSynced: true, dataOwnerUid: 'u', hasSaveDuringLoad: false, currentUser: { uid: 'u' },
        slotOpBusy: false, ownedBusy: false, migrationBusy: false, authEpoch: 1, shown: '畫面', cached: null, drafts: [], calls: [], console: { warn() {} },
        detachSave() {}, rescueUnsaved() {}, readCachedSlotData: () => ctx.cached, clearMemoryData: () => { ctx.shown = ''; }, applyData: (data) => { ctx.shown = data; },
        draftStore: { list: () => ctx.drafts }, updateCloudStatus() {}, renderOwnedControls() {}, renderAll: () => ctx.calls.push('render'),
        refreshOwnedStore: () => ctx.calls.push('roster'), handleUserLogin: async (user, epoch) => ctx.calls.push(`login ${user.uid} ${epoch}`),
        loadCloudSlot: async (id) => { ctx.calls.push('slot ' + id); return true; }, ...over };
    vm.runInNewContext(holdCode + '\nthis.cloudReadNotice = cloudReadNotice;', ctx);
    return ctx;
}

test('登入後讀不到：畫面是同一個帳號的內容就不動，版本基底作廢、清單不寫回', () => {
    const ctx = screen({ drafts: [{}] });
    ctx.holdCloudScreen('login', 'u');
    assert.equal(ctx.shown, '畫面');
    assert.deepEqual({ ...ctx.cloudReadFailed }, { kind: 'login', empty: false, broken: false, draft: true });
    assert.deepEqual([ctx.slotDocBase.slot, ctx.bootContext, ctx.savedRev, ctx.cloudSlotListSynced], [null, null, 3, false]);
    assert.match(ctx.cloudReadNotice(), /沒有不見.*先不能修改.*重試.*還沒上傳的修改也有留著/);
});

test('畫面不是這個帳號或這個存檔的：換成上次讀到的內容；沒有就標成空的，不拿本機資料頂替', () => {
    for (const [kind, over] of [['login', { dataOwnerUid: null }], ['login', { hasSaveDuringLoad: true }], ['slot', {}],
        ['login', { cloudReadFailed: { empty: true } }]]) {
        const cached = screen({ ...over, cached: '快取' });
        cached.holdCloudScreen(kind, 'u');
        assert.deepEqual([cached.shown, cached.cloudReadFailed.empty], ['快取', false]);
        const none = screen(over);
        none.holdCloudScreen(kind, 'u');
        assert.deepEqual([none.shown, none.cloudReadFailed.empty], ['', true]);
    }
    const broken = screen({ dataOwnerUid: null, cached: {}, applyData() { throw new Error('壞掉'); } });
    broken.holdCloudScreen('login', 'u');
    assert.equal(broken.cloudReadFailed.empty, true);
});

test('重試：登入失敗重跑登入流程，切換失敗只重讀那個存檔；忙碌中不重複', async () => {
    const login = screen({ cloudReadFailed: { kind: 'login' } });
    await login.retryCloudRead();
    assert.deepEqual(login.calls, ['login u 2', 'roster']);
    const one = screen({ cloudReadFailed: { kind: 'slot' } });
    await one.retryCloudRead();
    assert.deepEqual(one.calls, ['slot s1', 'render', 'roster']);
    assert.equal(one.slotOpBusy, false);
    for (const over of [{ cloudReadFailed: null }, { isCloudLoading: true }, { slotOpBusy: true }, { currentUser: null }]) {
        const idle = screen({ cloudReadFailed: { kind: 'login' }, ...over });
        await idle.retryCloudRead();
        assert.deepEqual(idle.calls, []);
    }
});

test('讀不到時：修改不存、不寫草稿、不送雲端，也不拿畫面上的名稱改存檔清單', async () => {
    const failed = { cloudReadFailed: { kind: 'login' }, newerBlocked: () => false };
    const save = { ...failed, editRev: 0, bootContext: null, writeCurrentDraft: assert.fail, scheduleSave: assert.fail, saveLocalChanges: assert.fail };
    vm.runInNewContext(part('    function saveData()', '    function saveLocalChanges()') + '\nsaveData();', save);
    assert.equal(save.editRev, 0);
    const send = { ...failed, cancelPendingSave() {}, cloudActive: () => true, saveBlocked: false, isCloudLoading: false, bootContext: null, hasUnsaved: () => true, writeToCloud: assert.fail };
    assert.equal(await vm.runInNewContext(part('    async function doSave()', '    // 切換存檔 / 新增存檔 / 登出前') + '\ndoSave();', send), 'idle');
    for (const over of [failed, { cloudReadFailed: null, isCloudLoading: true }]) {
        const ctx = { ...over, state: { recordName: '' }, DOM: {}, currentSlot: 's1', getSlotNameCache: assert.fail, setSlotNameCache: assert.fail, renderSlotOptions() {} };
        vm.runInNewContext(part('    function updateTitle()', '    function renderAll()') + '\nupdateTitle();', ctx);
    }
});

test('讀取某個存檔：成功就解鎖並記住版本；失敗就保留畫面；期間換帳號就停手', async () => {
    const run = async (getDoc, over = {}) => {
        const log = [];
        const ctx = { log, cloudReadFailed: { kind: 'slot' }, currentUser: { uid: 'u' }, authEpoch: 1, window: { firebaseModules: { getDoc: () => getDoc(ctx) } },
            getCloudDocRef: (uid, id) => id, rememberSlotDoc: (id, data) => log.push(`base ${id} ${data?.version}`), applyData: (data) => log.push('apply ' + data.version),
            cacheCloudData() {}, updateCloudStatus() {}, getSelectedSlotText: () => '', console: { error() {} }, holdCloudScreen: (kind, uid) => log.push(`hold ${kind} ${uid}`), ...over };
        const ok = await vm.runInNewContext(part('    async function loadCloudSlot(', '    // 切換存檔：先確認目前的修改已存好') + "\nloadCloudSlot('s2');", ctx);
        return { ok, log, ctx };
    };
    const good = await run(async () => ({ exists: () => true, data: () => ({ version: 5 }) }));
    assert.deepEqual([good.ok, good.log, good.ctx.cloudReadFailed, good.ctx.isCloudLoading], [true, ['base s2 5', 'apply 5'], null, false]);
    const bad = await run(async () => { throw new Error('unavailable'); });
    assert.deepEqual([bad.ok, bad.log, bad.ctx.isCloudLoading], [true, ['hold slot u'], false]);
    const moved = await run(async (ctx) => { ctx.authEpoch++; throw new Error('x'); });
    assert.deepEqual([moved.ok, moved.log], [false, []]);
});

test('備份的帳號綁在哪個存檔：目前存檔不讀雲端，其他存檔找得到，沒綁過是空的', async () => {
    let reads = 0;
    const ctx = { ownedSlot: slot, state: slot.empty('a_small'), currentSlot: 'small', slotLabelOf: () => '小號', ownedContext: {},
        readOwnedSlots: async () => { reads++; return [{ id: 'default', name: '大號', data: slot.empty('a_big') }, { id: 'small', name: '小號', data: slot.empty('a_small') }, { id: 'old', name: '舊', data: {} }]; } };
    vm.runInNewContext(part('    async function boundSlots(', '    async function importBackupFlow('), ctx);
    const ids = async (...list) => (await ctx.boundSlots(list)).map(({ id }) => id).join();
    assert.equal(await ids(slot.empty('a_small')), 'small');
    assert.equal(await ids({ characters: [] }), '');
    assert.equal(reads, 0);
    assert.equal(await ids(slot.empty('a_big')), 'default');
    assert.equal(await ids(slot.empty('a_none')), '');
    assert.equal(await ids(slot.empty('a_big'), slot.empty('a_small')), 'default,small');
});

test('重畫後焦點：同一格優先，不在了就同一隻角色，再不行就同一列', () => {
    const el = (key, extra) => ({ dataset: { focusKey: key }, closest: () => null, focus() { ctx.focused = key; }, ...extra });
    const body = {};
    const ctx = { focused: '', els: [], $: () => null, document: { body, activeElement: body, querySelectorAll: () => ctx.els } };
    vm.runInNewContext(part('    // FOCUS_KEEP_BEGIN', '    // FOCUS_KEEP_END'), ctx);
    const restore = (key, els) => {
        ctx.focused = '';
        ctx.els = els;
        ctx.noteFocus({ dataset: { focusKey: key }, closest: () => null });
        ctx.restoreFocus();
        return ctx.focused;
    };
    const row = [el('main/甲//menu'), el('main/甲/0/fruit'), el('main/甲/1/fruit'), el('main/甲/1/got')];
    assert.equal(restore('main/甲/1/got', row), 'main/甲/1/got');
    assert.equal(restore('main/甲/1/pull', row), 'main/甲/1/fruit');
    assert.equal(restore('main/甲/3/got', row), 'main/甲//menu');
    assert.equal(restore('main/乙/1/got', row), '');
    assert.equal(restore('main/甲/0/fruit', [el('main/甲/0/fruit', { disabled: true })]), '', '還在存檔時先不放');
    ctx.document.activeElement = { disabled: true };   // 剛被停用、瀏覽器還沒把焦點拿走
    ctx.restoreFocus();
    ctx.document.activeElement = body;
    ctx.els = row;
    ctx.restoreFocus();
    assert.equal(ctx.focused, 'main/甲/0/fruit', '存完重畫後放回');
    ctx.document.activeElement = {};
    assert.equal(restore('main/甲/0/fruit', row), '', '使用者已移到別處就不搶');
});
