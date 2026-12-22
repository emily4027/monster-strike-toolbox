// 登入服務逾時：確認前鎖住編輯區，逾時後換成本機存檔並解鎖（取 script.js 的實際程式碼）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8').replace(/\r\n/g, '\n');
const part = (a, b) => source.slice(source.indexOf(a), source.indexOf(b, source.indexOf(a)));
const lock = part('    function lockEditing(', '    // 登入狀態還沒確認 / 載入中');
const code = lock + part('    // 登入服務沒有回應：改用這台電腦', '    async function initApp()');

async function timeout(extra) {
    const main = {}, bar = {};
    const ctx = {
        main, bar, document: { querySelector: () => main }, $: () => bar, draftOk: true, status: '',
        window: { MSShared: { waitFor: async () => false, recoverLateLogin(check, blocked) { ctx.late += 1; ctx.blocked = blocked; } } }, console: { warn() {} },
        authSettled: false, hasSaveDuringLoad: false, bootContext: null, state: { characters: [] }, late: 0, loads: 0, alerts: 0,
        setupAuthListener() {}, renderAuthUI(user) { ctx.authUI = user; }, updateCloudStatus(_, text) { ctx.status = text; }, openOwnedStore() {}, renderAll() {}, updateTitle() {},
        editRev: 0, lateLocalRev: null, slotSource: 'local',
        useLocalSlotList() { ctx.slotSource = 'local'; }, restoreLastSlot() {}, renderSlotOptions() {},
        loadFromLocalStorage() { ctx.loads += 1; }, customAlert() { ctx.alerts += 1; }, ...extra,
    };
    vm.runInNewContext(code + '\nlockEditing(!bootContext); lockedAtStart = main.inert; waitForFirebase();', ctx);
    await new Promise(setImmediate);
    return ctx;
}

test('沒有快取：確認前鎖住，逾時後載入本機存檔並解鎖', async () => {
    const ctx = await timeout();
    assert.equal(ctx.lockedAtStart, true);
    assert.deepEqual([ctx.loads, ctx.late, ctx.main.inert, ctx.bar.inert, ctx.authSettled], [1, 1, false, false, true]);
});

test('畫面是快取內容（修改會寫成草稿）：不鎖，也不碰本機存檔', async () => {
    const ctx = await timeout({ bootContext: {}, state: { characters: [{}] } });
    assert.equal(ctx.lockedAtStart, false);
    assert.deepEqual([ctx.loads, ctx.late], [0, 1]);
});

test('晚到的提示不蓋掉「請下載備份」', async () => {
    const ctx = await timeout();
    ctx.blocked('重新整理');
    assert.equal(ctx.status, '重新整理');
    ctx.status = '本機儲存失敗，請下載備份';
    ctx.draftOk = false;
    ctx.blocked('重新整理');
    assert.equal(ctx.status, '本機儲存失敗，請下載備份');
});

test('本機存檔只在已確認未登入時顯示未登入，逾時或登入後讀取失敗保留離線提示', () => {
    const save = part('    function saveLocalChanges()', '    function scheduleSave(');
    for (const [authEpoch, currentUser, expected] of [
        [0, null, '僅存本機'], [1, null, '未登入・僅存本機'], [1, { uid: 'a' }, '僅存本機'],
    ]) {
        const ctx = { authEpoch, currentUser, isCloudMode: false, currentSlot: 'A', editRev: 1,
            saveToLocalStorage() {}, updateCloudStatus(_, text) { ctx.status = text; } };
        vm.runInNewContext(save + '\nsaveLocalChanges();', ctx);
        assert.equal(ctx.status, expected);
    }
});

test('登入服務載入了卻沒回報：10 秒後改用本機存檔；有快取只解鎖；已回報就不動', () => {
    const listener = part('    function setupAuthListener()', '    // 登入服務沒有回應：改用這台電腦');
    for (const [authEpoch, bootContext, expected] of [[0, null, ['local']], [0, {}, ['unlock']], [1, null, []]]) {
        const calls = [];
        const ctx = { authEpoch, bootContext, window: { onAuthStateChanged() {} }, setTimeout: (fn, ms) => { assert.equal(ms, 10000); ctx.fire = fn; },
            lockEditing: () => calls.push('unlock'), fallBackToLocal: () => calls.push('local') };
        vm.runInNewContext('var db, auth, envAppId;' + listener + '\nsetupAuthListener();', ctx);
        ctx.fire();
        assert.deepEqual(calls, expected);
    }
});

test('改用本機存檔時，快取的雲端清單換回本機清單', async () => {
    const ctx = await timeout({ slotSource: 'cloud' });
    assert.equal(ctx.slotSource, 'local');
    assert.equal(ctx.lateLocalRev, 0);
});
