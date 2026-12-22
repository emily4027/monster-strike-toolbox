// 回到分頁、換帳號途中、問併入時的雲端載入（取 script.js 的實際程式碼，搭配真的 sync.js）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../sync.js');
const source = fs.readFileSync(path.join(__dirname, '..', 'script.js'), 'utf8').replace(/\r\n/g, '\n');
const code = source.slice(source.indexOf('    async function loadFromCloudLocked('), source.indexOf('    // ---- 管理員 ----'));
const rec = (id, o) => ({ id, date: '2026-12-01', event: 'E' + id, account: 'A', pulls: 10, notes: '', tag: 'none', ...o });

function page({ signedOut = [], cloud, answer = () => true, onGet } = {}) {
    const map = new Map();
    const store = { get: (k) => map.get(k) ?? null, set: (k, v) => { map.set(k, v); return true; }, remove: (k) => map.delete(k), detachOwner() {} };
    if (signedOut.length) { map.set('gachaRecords', JSON.stringify(signedOut)); map.set('unsynced', '1'); }
    const log = { downloads: [], toasts: [], uploads: 0, gets: 0 };
    const tabState = S.createTabState({ store, sanitize: (l) => l });
    tabState.open();
    const ctx = {
        ...S, tabState, store, log, map, records: signedOut.map((r) => ({ ...r })), currentUser: { uid: 'u' }, isCloudMode: true, isCloudLoading: true,
        hasPendingCloudSave: false, saveTimeout: null, editingRecordId: null, formBaseline: {}, dateFilterDirty: false,
        syncStampPrefix: 'sync_stamp.', OLD_DATA_CACHE_PREFIX: 'x', TOAST_LONG_MS: 1, LOCAL_RECORDS_KEY: 'gachaRecords',
        window: { addEventListener() {}, getDoc: async () => { log.gets++; await onGet?.(ctx); return { exists: () => !!ctx.cloud, data: () => ctx.cloud }; } },
        document: { visibilityState: 'visible', querySelector: () => null, addEventListener() {} }, navigator: { onLine: true },
        sessionStorage: { removeItem() {} }, console: { log() {}, warn(...a) { log.warn = a; }, error() {} },
        cloneRecords: (l) => JSON.parse(JSON.stringify(l)), sanitizeRecords: (l) => ({ records: l }), getCloudDocRef: () => ({}),
        setRecords(l) { ctx.records = JSON.parse(JSON.stringify(l)); return 0; }, normalizeAllRecords() {}, renderAll() {}, resetFormState() {},
        saveData() { log.uploads++; }, saveToCloud() { log.uploads++; }, withCloudLock: (f) => f(), confirmUploadLocalRecords: () => answer(ctx),
        askAdoptLocal: async () => { ctx.log.loadingWhileAsked = ctx.isCloudLoading; const a = answer(ctx); return a === null ? null : a ? 'add' : 'cloud'; }, downloadJson: (d) => log.downloads.push(d), todayStamp: () => 't', showToast: (m) => log.toasts.push(m),
        updateCloudStatus() {}, displaySaveStatus() {}, saveResult: {}, reattachLocalRecords: () => false,
        hasUnsavedInput: () => false, readFormValues: () => ({}), ownedPage: { mergeSources: (list) => { if (list?.length) log.replaced = list; } },
        clearLocalCopyOfCloudRecords(uid) { log.cleared = uid; }, cloud
    };
    new Function('ctx', `with (ctx) { ${code}; ctx.load = loadFromCloudLocked; ctx.back = syncOnReturn; }`)(ctx);
    return ctx;
}
const doc = (records, version = 1) => ({ records, version, lastUpdated: null });

test('問要不要併入時別的分頁又記了一筆：三筆都在', async () => {
    const p = page({
        signedOut: [rec(1)], cloud: doc([rec(2)]),
        answer: (c) => { c.map.set('gachaRecords', JSON.stringify([rec(1), rec(3)])); return true; }
    });
    await p.load();
    assert.deepEqual(p.records.map((r) => r.id).sort(), [1, 2, 3]);
    assert.equal(p.log.uploads, 1);
    assert.equal(p.log.loadingWhileAsked, true);   // 等待回答期間不存檔
    assert.equal(p.log.downloads.length, 1);       // 補進去也先留一份備份
});

test('不併入：改用雲端並下載備份', async () => {
    const p = page({ signedOut: [rec(1)], cloud: doc([rec(2)]), answer: () => false });
    await p.load();
    assert.deepEqual(p.records.map((r) => r.id), [2]);
    assert.equal(p.log.downloads.length, 1);
});

test('回答之前登入帳號變了：什麼都不動', async () => {
    const p = page({ signedOut: [rec(1)], cloud: doc([rec(2)]), answer: (c) => { c.currentUser = { uid: 'other' }; return true; } });
    await p.load();
    assert.deepEqual(p.records.map((r) => r.id), [1]);
    assert.deepEqual([p.log.uploads, p.log.downloads.length], [0, 0]);
});

test('回到分頁：雲端有新版就換上，沒變不動，雲端文件不見也不重新上傳', async () => {
    const p = page({ cloud: doc([rec(2)]) });
    await p.load();
    p.cloud = doc([rec(2), rec(4)], 2);
    await p.back();
    assert.equal(p.log.warn, undefined);
    assert.deepEqual(p.records.map((r) => r.id), [2, 4]);
    await p.load({ background: true });
    p.cloud = null;
    await p.load({ background: true });
    assert.equal(p.records.length, 2);
    assert.equal(p.log.uploads, 0);
});

test('舊帳號讀取失敗，不關掉新帳號的雲端同步', async () => {
    const p = page({ cloud: doc([]), onGet: (c) => { c.currentUser = { uid: 'other' }; throw new Error('網路錯誤'); } });
    await p.load();
    assert.equal(p.isCloudMode, true);
    assert.equal(p.isCloudLoading, true);
});

test('兩台各記了同一筆：合併成一筆，並通知持有清單哪一筆被併掉', async () => {
    const same = { date: '2026-12-22', event: '同場', notes: '亞森' };
    const p = page({ signedOut: [rec(1, same)], cloud: doc([rec(2, same), rec(3)]) });
    await p.load();
    assert.deepEqual(p.records.map((r) => r.id).sort(), [2, 3]);   // 雲端那筆的編號不變
    assert.deepEqual(p.log.replaced, [{ from: 1, to: 2 }]);
});

test('換帳號後讀不到雲端：本機還是前一個帳號的紀錄就先備份清掉，同一個帳號不動', async () => {
    for (const owner of ['a', 'u']) {
        const p = page({ onGet: () => { throw new Error('網路錯誤'); } });
        p.map.set('last_uid', owner);
        p.tabState.open();
        await p.load();
        assert.equal(p.log.cleared, owner === 'a' ? 'a' : undefined);
        assert.equal(p.isCloudMode, false);
    }
});

test('只用雲端的：雲端有格式不對的紀錄時，這台的紀錄一樣先下載備份', async () => {
    const p = page({ signedOut: [rec(1)], cloud: doc([rec(2)]), answer: () => false });
    const keep = p.setRecords;
    p.setRecords = (l) => { keep(l); return 1; };   // 有 1 筆格式不對被略過
    await p.load();
    assert.ok(p.log.downloads.some((d) => d.length === 1 && d[0].id === 1), '這台的那筆');
    assert.equal(p.log.downloads.length, 2);
});

test('詢問視窗因為登入狀態變了被收掉：什麼都不動', async () => {
    const p = page({ signedOut: [rec(1)], cloud: doc([rec(2)]), answer: () => null });
    await p.load();
    assert.deepEqual([p.records.map((r) => r.id), p.log.uploads, p.log.downloads.length], [[1], 0, 0]);
});
