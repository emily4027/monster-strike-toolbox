// 登入確認前鎖住會改資料的地方，收到結果、逾時或 10 秒沒回報才解鎖（取 script.js 的實際程式碼）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const script = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8').replace(/\r\n/g, '\n');
const code = script.slice(script.indexOf('    function lockEditing('), script.indexOf('    // 5. 存檔 / 讀取'));

function start(sdk) {
    const nodes = {}, timers = [];
    const ctx = {
        window: sdk ? { firebaseAuth: {}, onAuthStateChanged: (_, fn) => { ctx.report = fn; } } : {}, console: { error() {} },
        form: {}, importButton: {}, clearButton: {}, document: { querySelector: (s) => (nodes[s] = nodes[s] || {}) },
        setTimeout: (fn, ms) => timers.push([fn, ms]), currentUser: null, saveResult: {}, USER_CACHE_KEY: 'u', ownedPage: null,
        sessionStorage: { removeItem() {} }, renderAuthUI() {}, setAdminMode() {}, updateCloudStatus() {},
        logoutBtn: { addEventListener() {} }, loginBtn: {}, leftoverOwner: () => null, hideLeftover() {}, tabState: { setUser() {} }, sync: { detach() {} }, lastDirtyRetrySig: null,
    };
    vm.runInNewContext(code + '\nlockEditing(true); initFirebaseAuth();', ctx);
    const locked = () => [ctx.form, nodes['.history'], ctx.importButton, ctx.clearButton].map((el) => el.inert);
    return { ctx, timers, locked };
}
const ALL = [true, true, true, true], NONE = [false, false, false, false];

test('服務載入了但還沒回報：維持鎖住，回報後解鎖', async () => {
    const page = start(true);
    assert.deepEqual(page.locked(), ALL);
    await page.ctx.report(null);
    assert.deepEqual(page.locked(), NONE);
});

test('一直沒回報：10 秒後解鎖', () => {
    const page = start(true);
    assert.equal(page.timers[0][1], 10000);
    page.timers[0][0]();
    assert.deepEqual(page.locked(), NONE);
});

test('服務沒載入：5 秒逾時解鎖', () => {
    const page = start(false);
    for (let i = 0; i < 49; i++) page.timers.shift()[0]();
    assert.deepEqual(page.locked(), ALL);
    page.timers.shift()[0]();
    assert.deepEqual(page.locked(), NONE);
});
