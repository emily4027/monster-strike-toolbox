const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../../shared/owned.js');
const { createOwnedSync, mergeSources, detectRename, pendingRecords, pendingSummary, saveThenSync } = require('../owned-sync.js');
const { createStore } = require('../storage.js');

const record = (notes, fields = {}) => ({ id: 42, account: '主帳', tag: 'none', notes, ...fields });
const units = (data) => Object.values(data.units).flat();

test('改名偵測先套名稱修正，只接受同筆紀錄一增一減且隻數相同', () => {
    const fix = (name) => name === '錯名' ? '舊名' : name;
    assert.deepEqual(detectRename(record('舊名、錯名、亞森'), record('亞森*3'), fix), {
        rid: '42', oldName: '舊名', newName: '亞森', count: 2, remaining: 0, oldText: '舊名', newText: '亞森'
    });
    assert.equal(detectRename(record('錯名'), record('舊名'), fix), null);
    assert.equal(detectRename(record('舊名*2'), record('亞森')), null);
    assert.equal(detectRename(record('舊名、尼奧'), record('亞森*2')), null);
    assert.equal(detectRename(record('舊名*2'), record('亞森、尼奧')), null);
    assert.equal(detectRename(record('舊名'), record('亞森', { id: 43 })), null);
    assert.equal(detectRename(record('舊名'), record('亞森', { tag: 'orb' })), null);
});

function fixture(options = {}) {
    let sequence = 0;
    const stored = new Map();
    const storage = {
        getItem: (key) => stored.get(key) ?? null,
        setItem: (key, value) => {
            if (options.fail && key === O.LOCAL_KEY) throw new Error('容量不足');
            stored.set(key, value);
        }
    };
    const store = O.createLocalStore({ storage });
    const sync = createOwnedSync({
        owned: O, chooseAccount: () => ({ create: true }), confirmTrash: () => true,
        lookupCid: (name) => name === '亞森' ? 'c0012' : null,
        newId: (prefix) => O.makeId(prefix, (options.token || '') + ++sequence), now: () => 10, ...options
    });
    return { store, sync, records: createStore(() => storage) };
}

test('新增先儲存紀錄，再加入同名第 1、2 隻及查不到名冊的角色', async () => {
    const f = fixture();
    const entry = record('亞森、亞森、未知、無、11顆');
    await saveThenSync(() => {
        assert.equal(units(f.store.read()).length, 0);
        f.records.set('gachaRecords', JSON.stringify([entry]));
        return [entry];
    }, (after) => f.sync.apply(f.store, { after }));
    assert.deepEqual(JSON.parse(f.records.get('gachaRecords')), [entry]);
    assert.deepEqual(units(f.store.read()).map(({ name, cid, from }) => [name, cid, from]), [
        ['亞森', 'c0012', { rid: '42', name: '亞森', k: 1 }],
        ['亞森', 'c0012', { rid: '42', name: '亞森', k: 2 }],
        ['未知', null, { rid: '42', name: '未知', k: 1 }]
    ]);
});

test('重跑與兩分頁同時加入相同來源只建一次，寶珠略過', async () => {
    const f = fixture();
    const other = fixture({ token: 'other' });
    const after = [record('亞森*2'), record('寶珠*10', { id: 43, tag: 'orb' })];
    await Promise.all([f.sync.apply(f.store, { after }), other.sync.apply(f.store, { after })]);
    await f.sync.apply(f.store, { after });
    assert.equal(f.store.read().accounts.length, 1);
    assert.equal(units(f.store.read()).length, 2);
});

for (const confirmed of [true, false]) {
    test('刪除紀錄後依確認結果處理角色：' + confirmed, async () => {
        const counts = [];
        const f = fixture({ confirmTrash: (n) => { counts.push(n); return confirmed; } });
        const before = [record('亞森*2')];
        await f.sync.apply(f.store, { after: before });
        await f.sync.apply(f.store, { before, after: [] });
        assert.equal(counts.length, 1);
        assert.match(counts[0], /2 隻.*\n亞森、亞森\n持有帳號.*主帳/);
        assert.deepEqual(units(f.store.read()).map(({ state }) => state), Array(2).fill(confirmed ? 'trashed' : 'owned'));
    });
}

test('編輯紀錄時保留原來的角色，只詢問減少的角色並加入新增角色', async () => {
    const f = fixture();
    const before = [record('亞森*2')];
    await f.sync.apply(f.store, { after: before });
    await f.sync.apply(f.store, { before, after: [record('亞森、尼奧')] });
    assert.deepEqual(units(f.store.read()).map(({ from, state }) => [from.name, from.k, state]), [
        ['亞森', 1, 'owned'], ['亞森', 2, 'trashed'], ['尼奧', 1, 'owned']
    ]);
    await f.sync.apply(f.store, { after: before });
    assert.equal(units(f.store.read()).length, 3);
});

test('同意同步改名會接續新來源序號，保留其他帳號的角色、註記與垃圾桶狀態', async () => {
    const fix = (name) => name === '錯名' ? '舊名' : name;
    const f = fixture({
        confirmRename: () => true, renameName: fix,
        confirmTrash: () => assert.fail('改名不應詢問垃圾桶')
    });
    let base = O.addAccount(O.emptyRoster(), { id: 'a_main', name: '主帳', now: 1 });
    base = O.addAccount(base, { id: 'a_sub', name: '副帳', now: 1 });
    for (const [accountId, id, name, k] of [
        ['a_main', 'u_old1', '舊名', 1], ['a_sub', 'u_old2', '錯名', 1], ['a_main', 'u_target', '亞森', 8]
    ]) {
        base = O.addGachaUnits(base, accountId, [{ id, name, cid: null, from: { rid: '42', name, k } }], 2);
    }
    base = O.trashUnit(O.setUnitTags(base, 'a_sub', 'u_old2', ['同族'], 3), 'a_sub', 'u_old2', 4);
    await f.store.update(() => base);
    const change = { before: [record('舊名*2、亞森')], after: [record('亞森*3')], editedRecordId: 42 };
    await f.sync.apply(f.store, change);
    const result = f.store.read();
    await f.sync.apply(f.store, { ...change, before: change.after });
    assert.deepEqual(f.store.read(), result);
    assert.deepEqual(units(result).map(({ id, name, cid, state, tags, from }) => [id, name, cid, state, tags, from.k]), [
        ['u_old1', '亞森', 'c0012', 'owned', [], 9],
        ['u_target', '亞森', null, 'owned', [], 8],
        ['u_old2', '亞森', 'c0012', 'trashed', ['同族'], 10]
    ]);
    assert.deepEqual(pendingRecords(change.after, result), []);
});

test('部分改名只改減少的角色，選擇不同角色時沿用垃圾桶與新增流程', async () => {
    for (const accepted of [true, false]) {
        let trashPrompts = 0;
        const f = fixture({
            confirmRename: () => accepted, confirmTrash: () => { trashPrompts++; return true; }
        });
        const before = [record('舊名*2')];
        const after = [record('舊名、亞森')];
        await f.sync.apply(f.store, { after: before });
        const original = units(f.store.read());
        await f.sync.apply(f.store, { before, after, editedRecordId: 42 });
        const result = units(f.store.read());
        assert.deepEqual(result[0], original[0]);
        assert.equal(result[1].id, original[1].id);
        assert.equal(result[1].name, accepted ? '亞森' : '舊名');
        assert.equal(result[1].state, accepted ? 'owned' : 'trashed');
        assert.equal(result.length, accepted ? 2 : 3);
        assert.equal(trashPrompts, accepted ? 0 : 1);
        assert.deepEqual(pendingRecords(after, f.store.read()), []);
    }
});

test('舊名全數改名時，只改紀錄對應的兩隻，保留額外的垃圾桶角色', async () => {
    const f = fixture({ confirmRename: () => true });
    await f.sync.apply(f.store, { after: [record('舊名*3')] });
    const accountId = f.store.read().accounts[0].id;
    const first = units(f.store.read())[0];
    await f.store.update((data) => O.trashUnit(data, accountId, first.id, 3));
    const extra = units(f.store.read())[0];
    await f.sync.apply(f.store, { before: [record('舊名*2')], after: [record('新名*2')], editedRecordId: 42 });
    const result = units(f.store.read());
    assert.equal(result.length, 3);
    assert.deepEqual(result[0], extra);
    assert.deepEqual(result.slice(1).map(({ name, state, from }) => [name, state, from.name, from.k]), [
        ['新名', 'owned', '新名', 1], ['新名', 'owned', '新名', 2]
    ]);
});

test('持有清單沒有同一筆紀錄的舊名角色時，不詢問改名並照常新增', async () => {
    const f = fixture({ confirmRename: () => assert.fail('沒有對應角色不應詢問改名') });
    await f.sync.apply(f.store, { after: [record('舊名', { id: 43 }), record('別的角色')] });
    await f.sync.apply(f.store, { before: [record('舊名')], after: [record('新名')], editedRecordId: 42 });
    assert.deepEqual(units(f.store.read()).map(({ from }) => [from.rid, from.name]), [
        ['43', '舊名'], ['42', '別的角色'], ['42', '新名']
    ]);
});

test('已有同一修正名稱時接續來源序號，寫入這次增加的原名', async () => {
    const fix = (name) => name === '新別名' ? '亞森' : name;
    const f = fixture({ confirmRename: () => true, renameName: fix });
    const before = [record('舊名、亞森*2')];
    await f.sync.apply(f.store, { after: before });
    const after = [record('亞森*2、新別名')];
    await f.sync.apply(f.store, { before, after, editedRecordId: 42 });
    const result = units(f.store.read()).find(({ name }) => name === '新別名');
    assert.equal(result.cid, 'c0012');
    assert.deepEqual(result.from, { rid: '42', name: '新別名', k: 3 });
    assert.deepEqual(pendingRecords(after, f.store.read(), fix), []);
});

test('第一次選既有帳號，改名後更新對應且維持持有帳號名稱', async () => {
    const choices = [];
    const f = fixture({ chooseAccount: (name, accounts) => {
        choices.push(name);
        return { accountId: accounts[0].id };
    } });
    await f.store.update((data) => O.addAccount(data, { id: 'a_existing', name: '第一個帳號', now: 1 }));
    const before = [record('亞森')];
    await f.sync.apply(f.store, { after: before });
    await f.sync.apply(f.store, {
        before, after: [record('亞森、尼奧', { account: '主帳改名' })],
        accountChange: { id: 42, oldName: '主帳', newName: '主帳改名', oldNameStillUsed: false, targetExists: false }
    });
    assert.deepEqual(choices, ['主帳']);
    assert.deepEqual(f.store.read().accounts[0], {
        id: 'a_existing', name: '第一個帳號', gachaNames: ['主帳改名'], order: 0, state: 'owned', updatedAt: 10
    });
    assert.equal(f.store.read().units.a_existing.length, 2);
});

test('持有清單寫入失敗，抽卡紀錄仍保存且可補加入', async () => {
    const f = fixture({ fail: true });
    const entry = record('亞森');
    await assert.rejects(saveThenSync(() => {
        f.records.set('gachaRecords', JSON.stringify([entry]));
        return [entry];
    }, (after) => f.sync.apply(f.store, { after })), /容量不足/);
    assert.deepEqual(JSON.parse(f.records.get('gachaRecords')), [entry]);
    assert.deepEqual(pendingRecords([entry], f.store.read()), [entry]);
});

test('舊紀錄一次加入可重跑，取消某帳號時只保留該帳號的待加入', async () => {
    const f = fixture({ chooseAccount: (name) => name === '先略過' ? null : { create: true } });
    const old = [record('亞森*2'), record('尼奧', { id: 43 }), record('亞森', { id: 44, account: '先略過' })];
    await f.sync.apply(f.store, { after: old });
    await f.sync.apply(f.store, { after: old });
    assert.deepEqual(pendingRecords(old, f.store.read()), [old[2]]);
    assert.deepEqual(f.store.read().accounts[0].gachaNames, ['主帳']);
    assert.equal(units(f.store.read()).length, 3);
});

test('在單筆編輯中另取帳號名，舊名仍有紀錄就詢問新帳號對應', async () => {
    const choices = [];
    const f = fixture({ chooseAccount: (name) => { choices.push(name); return { create: true }; } });
    const before = [record('亞森')];
    await f.sync.apply(f.store, { after: before });
    await f.sync.apply(f.store, {
        before, after: [record('亞森', { account: '主帳改名' })],
        accountChange: { id: 42, oldName: '主帳', newName: '主帳改名', oldNameStillUsed: true, targetExists: false }
    });
    assert.deepEqual(choices, ['主帳', '主帳改名']);
    assert.deepEqual(f.store.read().accounts.map(({ gachaNames }) => gachaNames), [['主帳'], ['主帳改名']]);
    assert.equal(units(f.store.read()).length, 1);
});

test('異常的大量角色先保留待加入，持有清單不寫入半筆', async () => {
    const f = fixture();
    const entry = record('亞森*99999999');
    await assert.rejects(f.sync.apply(f.store, { after: [entry] }), /角色數量過大/);
    assert.equal(f.store.read().accounts.length, 0);
    assert.deepEqual(pendingRecords([entry], f.store.read()), [entry]);
});

test('抽卡紀錄未存成功時略過持有清單更新', () => {
    let called = false;
    saveThenSync(() => null, () => { called = true; });
    assert.equal(called, false);
});

test('舊名合併後依角色數量比對，補建從最大序號接續', async () => {
    const renameName = (name) => ['舊甲', '舊乙'].includes(name) ? '新角' : name;
    const f = fixture({ renameName });
    let data = O.addAccount(O.emptyRoster(), { id: 'a_old', name: '原持有帳號', now: 1 });
    data = O.addGachaUnits(data, 'a_old', ['舊甲', '舊乙'].map((name, i) => ({
        id: 'u_old' + i, name, cid: null, from: { rid: '42', name, k: 5 }
    })), 2);
    await f.store.update(() => data);
    const before = [record('新角*2')];
    assert.deepEqual(pendingRecords(before, data, renameName), []);
    await f.sync.apply(f.store, { after: before });
    assert.deepEqual(f.store.read(), data);
    await f.sync.apply(f.store, { before, after: [record('新角*3')] });
    assert.deepEqual(units(f.store.read()).map(({ name, from }) => [name, from.name, from.k]), [
        ['舊甲', '舊甲', 5], ['舊乙', '舊乙', 5], ['新角', '新角', 6]
    ]);
});

test('改回原數量會逐隻還原同來源的角色，保留識別字與註記', async () => {
    const f = fixture();
    const full = [record('亞森*3')];
    const reduced = [record('亞森')];
    const partial = [record('亞森*2')];
    await f.sync.apply(f.store, { after: full });
    const accountId = f.store.read().accounts[0].id;
    const { id } = units(f.store.read())[1];
    await f.store.update((data) => O.setUnitTags(data, accountId, id, ['同族'], 10));
    const original = units(f.store.read());
    await f.sync.apply(f.store, { before: full, after: reduced });
    assert.deepEqual(units(f.store.read()).map(({ state }) => state), ['owned', 'trashed', 'trashed']);
    await f.sync.apply(f.store, { before: reduced, after: partial });
    assert.deepEqual(units(f.store.read()).map(({ state }) => state), ['owned', 'owned', 'trashed']);
    await f.sync.apply(f.store, { before: partial, after: full });
    assert.deepEqual(units(f.store.read()), original);
    const empty = [record('無')];
    await f.sync.apply(f.store, { before: full, after: empty });
    assert.ok(units(f.store.read()).every(({ state }) => state === 'trashed'));
    await f.sync.apply(f.store, { before: empty, after: full });
    assert.deepEqual(units(f.store.read()), original);
});

test('同名對應依持有數量、order、id 決定，排除垃圾桶帳號及角色', async () => {
    const f = fixture({ chooseAccount: () => assert.fail('已有對應') });
    let data = O.emptyRoster();
    for (const id of ['a_empty', 'a_z', 'a_b', 'a_a']) {
        data = O.addAccount(data, { id, name: id, now: 1 });
        data.accounts.at(-1).gachaNames = ['主帳'];
        data = O.addUnit(data, id, { id: 'u_' + id, name: '舊角色', now: 2 });
    }
    data.units.a_empty[0].state = 'trashed';
    data.accounts.at(-1).order = 2;
    await f.store.update(() => data);
    await f.sync.apply(f.store, { after: [record('亞森')] });
    assert.deepEqual(f.store.read().units.a_z.map(({ name }) => name), ['舊角色', '亞森']);
    await f.store.update((latest) => O.trashAccount(latest, 'a_z', 3));
    await f.sync.apply(f.store, { after: [record('尼奧', { id: 43 })] });
    assert.deepEqual(f.store.read().units.a_a.map(({ name }) => name), ['舊角色', '尼奧']);
});

test('排除抽卡描述及問號，保留帶數字或含相同字的角色名', async () => {
    const f = fixture();
    await f.sync.apply(f.store, {
        after: [record('10連、１０連、N連、保底、石、50石、？？…、?、??抽、無、2B、石田雨龍、寶石、尼奧')]
    });
    assert.deepEqual(units(f.store.read()).map(({ name }) => name), ['2B', '石田雨龍', '寶石', '尼奧']);
});

test('先略過後，同帳號自動加入不重問，按一次加入才再問', async () => {
    const choices = [];
    const f = fixture({ chooseAccount: (name) => {
        choices.push(name);
        return choices.length === 1 ? null : { create: true };
    } });
    const first = record('亞森');
    const second = record('尼奧', { id: 43 });
    await f.sync.apply(f.store, { after: [first] });
    await f.sync.apply(f.store, { after: [second] });
    assert.deepEqual(choices, ['主帳']);
    assert.deepEqual(pendingRecords([first, second], f.store.read()), [first, second]);
    await f.sync.apply(f.store, { after: [first, second], manual: true });
    assert.deepEqual(choices, ['主帳', '主帳']);
    assert.deepEqual(pendingRecords([first, second], f.store.read()), []);
});

test('刪光確認最多列五隻角色及總數，並列持有帳號名稱', async () => {
    const f = fixture({ confirmTrash: (message) => {
        assert.match(message, /亞森、貝塔、伽瑪、德爾塔、艾普西隆等 6 隻/);
        assert.doesNotMatch(message, /澤塔/);
        assert.match(message, /持有帳號.*主帳.*副帳/);
        return false;
    } });
    const before = [record('亞森、貝塔、伽瑪、德爾塔、艾普西隆'), record('澤塔', { id: 43, account: '副帳' })];
    await f.sync.apply(f.store, { after: before });
    await f.sync.apply(f.store, { before, add: false });
    assert.ok(units(f.store.read()).every(({ state }) => state === 'owned'));
});


function pageFixture(initial, held, { file, fixes, signedIn = false, failLocal = false, failCloud = false,
    display = require('../display.js'), pickerPools, narrow = false, tweak = () => {}, answer = () => true } = {}) {
    const fs = require('node:fs');
    const vm = require('node:vm');
    const pools = require('../../../monster-strike-gacha-data/pools.js');
    const writes = [];
    const prompts = [];
    const elements = new Map();
    const listeners = new Map();
    const storage = new Map([[O.LOCAL_KEY, JSON.stringify(held)], ['gachaRecords', JSON.stringify(initial)]]);
    let cloudData = { records: initial, version: 1 };
    let dialogs = 0;
    let sequence = 0;
    const document = {
        body: { classList: { toggle() {} } },
        addEventListener(event, listener) { listener(); },
        createElement: () => ({ style: {}, dataset: {}, children: [], setAttribute() {}, click() {},
            appendChild(child) { this.children.push(child); }, classList: { add() {} } }),
        createDocumentFragment: () => ({ rows: [], appendChild(row) { this.rows.push(row); } }),
        querySelector: () => ({}),
        querySelectorAll: () => [],
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, {
                style: {}, options: [], parentElement: {}, value: '', validity: { badInput: false }, focus() {},
                setAttribute(key, value) { this[key] = value; },
                removeAttribute(key) { delete this[key]; },
                querySelector: () => ({}),
                appendChild(item) { this.options.push(...(item.rows || [item])); },
                reset() {
                    for (const field of ['notes', 'pulls', 'date', 'event-end-date']) document.getElementById(field).value = '';
                },
                classList: {
                    add() {}, remove() {},
                    toggle(key, value) { this[key] = value; },
                    contains(key) { return !!this[key]; }
                },
                closest: () => ({ style: {} }),
                replaceChildren(...options) { this.options = options; this.value = options[0]?.value; },
                addEventListener(event, listener) { this[event] = listener; },
                showModal() { dialogs++; }
            });
            return elements.get(id);
        }
    };
    const downloads = [];
    const context = vm.createContext({
        document, MSOwned: O, CharacterPools: pickerPools ? { ...pools, poolsForEvent: () => pickerPools } : pools,
        GachaDisplay: display,
        GachaOwnedSync: require('../owned-sync.js'), GachaNotes: require('../notes.js'),
        GachaStorage: require('../storage.js'),
        GachaSync: require('../sync.js'),
        GachaUndoDelete: require('../undo-delete.js'),
        localStorage: {
            getItem: (key) => storage.get(key) ?? null,
            setItem(key, value) {
                if (failLocal && key === 'gachaRecords') throw new Error('本機已滿');
                storage.set(key, value);
                if (key === 'gachaRecords') writes.push(JSON.parse(value));
            },
            removeItem: (key) => storage.delete(key)
        },
        doc() { return {}; },
        async getDoc() {   // 真的 Firestore 讀回來的時間有 toMillis
            const { lastUpdated } = cloudData;
            return { exists: () => true, data: () => ({ ...cloudData, lastUpdated: lastUpdated && { toMillis: () => Date.parse(lastUpdated) } }) };
        },
        async runTransaction(_db, work) {
            if (failCloud) throw new Error('無法同步');
            return work({
                async get() { return { exists: () => true, data: () => cloudData }; },
                set(_ref, value) { cloudData = JSON.parse(JSON.stringify(value)); }
            });
        },
        matchMedia: (query) => ({ matches: query.includes(narrow ? 'max-width' : 'min-width') }), navigator: {}, crypto: { randomUUID: () => 'new' + ++sequence },
        addEventListener(event, listener) { listeners.set(event, listener); },
        removeEventListener(event, listener) { if (listeners.get(event) === listener) listeners.delete(event); },
        setTimeout() {}, clearTimeout() {}, scrollTo() {},
        Blob: class { constructor(parts) { downloads.push(JSON.parse(parts.join(''))); } }, URL: { createObjectURL: () => 'blob:', revokeObjectURL() {} },
        confirm(message) { prompts.push(message); return answer(message); },
        Option: function (label, value, defaultSelected, selected) { Object.assign(this, { label, value, selected }); },
        FileReader: class {
            readAsText() { this.onload({ target: { result: JSON.stringify(file) } }); }
        },
        initial: JSON.stringify(initial), fixes, signedIn
    });
    if (signedIn) {
        const store = O.createLocalStore({ storage: context.localStorage });
        context.MSOwned = { ...O, createCloudStore: () => ({ ...store, importLocal: store.read }) };
    }
    context.window = context;
    vm.runInContext(fs.readFileSync(require.resolve('../../shared/sync-doc.js'), 'utf8'), context);
    // 真的存檔流程；只有登入時的第一次載入略過 (初始狀態由下面直接放好)
    const { create, withTimeout } = context.MSSync;
    let loaded = false;
    context.MSSync = { withTimeout, create: (tool) => create({ ...tool, load(ctx) {
        if (loaded) return tool.load(ctx);
        loaded = true;
        ctx.ready();
    } }) };
    tweak(context);
    vm.runInContext(fs.readFileSync(require.resolve('../owned-page.js'), 'utf8'), context);
    const script = fs.readFileSync(require.resolve('../script.js'), 'utf8');
    // 保留實際存檔、事件與持有同步，略過無關的登入啟動和畫面渲染。
    const boot = /    store\.migrate\(\);\s*checkAuthCache\(\);\s*bindEvents\(\);\s*init\(\);/;
    assert.match(script, boot);
    vm.runInContext(script.replace(boot, `
        records = JSON.parse(window.initial);
        tabState.open();
        characterNameFixes = window.fixes;
        const renderPage = renderAll;
        renderAll = () => {};
        updateCloudStatus = () => {};
        if (window.signedIn) {
            currentUser = { uid: '測試' };
            tabState.replaceForCloud(currentUser.uid, records, records, { version: 1, updatedAt: null }, false);
            sync.attach(currentUser.uid);
        }
        ownedPage.open(currentUser);
        bindDataEvents();
        bindFormEvents();
        bindFilterEvents();
        layoutColumns = () => {};
        window.controls = {
            hasUnsavedInput,
            editingId: () => editingRecordId,
            enableRender() { renderAll = renderPage; },
            show(account = null, date = 'all', tags = []) {
                accountFilter.selectedIndex = account === null ? 0 : 1;
                accountFilter.value = account ?? 'all';
                dateFilter.value = date;
                dateFilterDirty = false;
                document.querySelectorAll = () => tags.map((value) => ({ value }));
                renderPage();
            },
            flush: () => ownedPage.refresh(),
            pending: () => [...ownedPage.pendingIds(records, '全部帳號')],
            upload: () => sync.flush(),
            edit(id, name, notes) {
                const record = records.find((row) => row.id === id);
                globalEditMode = editMode = isAddingNewAccount = true;
                editingRecordId = id;
                editingAccountOriginal = record.account;
                editEventName = record.event;
                accountInput.value = name;
                eventInput.value = record.event;
                dateInput.value = record.date;
                notesInput.value = notes ?? record.notes;
                tagSelect.value = record.tag;
                pullsInput.value = record.pulls;
                handleFormSubmit({ preventDefault() {} });
            }
        };
    `), context);
    return {
        ...context.controls, writes, prompts, elements, listeners, get dialogs() { return dialogs; },
        held: () => JSON.parse(storage.get(O.LOCAL_KEY)),
        setHeld: (data) => storage.set(O.LOCAL_KEY, JSON.stringify(data)),
        cloud: () => cloudData,
        setCloudRecords(list) { cloudData = { records: list, version: cloudData.version + 1 }; },
        setOtherTabRecords(list) { storage.set('gachaRecords', JSON.stringify(list)); },
        downloads,
        importFile() { elements.get('import-file-input').change({ target: { files: [{ name: '備份.json' }] } }); },
        closeDialog(value, id = 'owned-account-dialog') {
            const dialog = elements.get(id);
            dialog.returnValue = value;
            dialog.close();
        }
    };
}

const savedRecord = (notes, fields) => ({ ...record(notes, {
    event: '活動', date: '2026-12-07', pulls: 10, ...fields
}) });

test('未儲存判斷：載入與還原不提醒，清空原值、輸入 0 抽、無效輸入都提醒', () => {
    const { hasUnsavedInput } = pageFixture([], O.emptyRoster());
    const baseline = { date: '2026-12-07', endDate: '', account: '主帳', event: '活動', notes: '', tag: 'none', pulls: '' };
    assert.equal(hasUnsavedInput(baseline, { ...baseline }), false);
    for (const change of [{ date: '' }, { account: '副帳' }, { event: '新活動' }, { notes: '亞森' },
        { tag: 'free' }, { pulls: '0' }, { endDate: '2026-12-08' }, { badInput: true }]) {
        assert.equal(hasUnsavedInput(baseline, { ...baseline, ...change }), true);
    }
    assert.equal(hasUnsavedInput({ ...baseline, pulls: '0' }, baseline), true);
});

test('離開編輯：未修改直接離開，取消或 Esc 保留輸入，放棄才離開', () => {
    const page = pageFixture([], O.emptyRoster());
    const toggle = page.elements.get('mode-toggle-btn');
    const notes = page.elements.get('notes');
    toggle.click();
    toggle.click();
    assert.equal(page.dialogs, 0);
    assert.equal(toggle['aria-expanded'], 'false');
    toggle.click();
    notes.value = '亞森*2';
    for (const choice of ['cancel', '']) {
        toggle.click();
        page.closeDialog(choice, 'discard-dialog');
        assert.equal(toggle['aria-expanded'], 'true');
        assert.equal(notes.value, '亞森*2');
    }
    toggle.click();
    page.closeDialog('discard', 'discard-dialog');
    assert.equal(toggle['aria-expanded'], 'false');
    assert.equal(notes.value, '');
    assert.equal(page.writes.length, 0);
});

test('歷史載入的 0 抽與儲存後保留的帳號都是乾淨狀態，改動內容才攔截離開', async () => {
    const page = pageFixture([savedRecord('', { pulls: 0 })], O.emptyRoster());
    await page.flush();
    const el = (id) => page.elements.get(id);
    const toggle = () => el('mode-toggle-btn').click();
    const openRecord = () => el('history-table-body').click({
        target: { closest: (selector) => selector === '.btn-warning' ? { getAttribute: () => '42' } : null }
    });
    toggle();
    openRecord();
    toggle();
    assert.equal(page.dialogs, 0);
    toggle();
    openRecord();
    el('pulls').value = '20';
    toggle();
    assert.equal(page.dialogs, 1);
    page.closeDialog('cancel', 'discard-dialog');
    el('gacha-form').submit({ preventDefault() {} });
    assert.equal(page.writes.at(-1)[0].pulls, 20);
    assert.equal(el('account-select').value, '主帳');
    toggle();
    assert.equal(page.dialogs, 1);
    assert.equal(el('mode-toggle-btn')['aria-expanded'], 'false');
});

function editingPage(options) {
    const page = pageFixture([
        savedRecord('亞森', { pulls: 30 }),
        savedRecord('三途', { id: 43, account: '副帳', pulls: 80, tag: 'honke', date: '2026-12-08' }),
        savedRecord('', { id: 44, event: '另一活動' })
    ], O.emptyRoster(), options);
    const el = (id) => page.elements.get(id);
    const row = (id, selector = '.btn-warning') => el('history-table-body').click({
        target: { closest: (s) => s === selector ? { getAttribute: () => String(id) } : null }
    });
    const change = (id, value) => {
        el(id).value = value;
        el(id).change();
        el('gacha-form').change();
    };
    el('mode-toggle-btn').click();
    return { page, el, row, change, close: (value) => page.closeDialog(value, 'discard-dialog') };
}

test('編輯切帳號取消保留草稿，放棄後載入目標全部欄位與 ID，直接儲存不覆寫', () => {
    const { page, el, row, change, close } = editingPage();
    row(42);
    el('event-input').value = '未存改名';
    el('pulls').value = '50';
    change('account-select', '副帳');
    close('cancel');
    assert.equal(el('account-select').value, '主帳');
    assert.equal(page.editingId(), 42);
    assert.equal(el('pulls').value, '50');
    change('account-select', '副帳');
    close('discard');
    assert.equal(page.editingId(), 43);
    assert.equal(el('event-input').value, '活動');
    assert.equal(el('notes').value, '三途');
    assert.equal(el('tag-select').value, 'honke');
    assert.equal(el('date').value, '2026-12-08');
    assert.equal(el('pulls').value, 80);
    el('gacha-form').submit({ preventDefault() {} });
    assert.deepEqual(page.writes.at(-1).map((r) => r.pulls), [30, 80, 10]);
});

test('單筆切全部再切副帳會恢復抽數和角色，無紀錄的帳號不沿用舊值', () => {
    const { page, el, row, change } = editingPage();
    row(42);
    change('account-select', '--batch--');
    assert.equal(page.editingId(), null);
    for (const id of ['pulls', 'notes']) assert.equal(el(id).disabled, true);
    change('account-select', '副帳');
    for (const id of ['pulls', 'notes']) assert.equal(el(id).disabled, false);
    assert.equal(el('pulls').value, 80);
    row(44);
    change('account-select', '--batch--');
    change('account-select', '副帳');
    assert.equal(page.editingId(), null);
    for (const id of ['pulls', 'notes', 'date']) assert.equal(el(id).value, '');
    assert.equal(page.dialogs, 0);
});

test('從歷史紀錄修改時，下拉改選沒有這個活動的帳號＝把這筆搬過去，不會多一筆', () => {
    const { page, el, row, change } = editingPage();
    row(44);
    change('account-select', '副帳');
    assert.equal(page.editingId(), 44);
    assert.equal(el('pulls').value, 10);
    assert.match(el('toast-message').textContent, /從「主帳」搬到「副帳」/);
    assert.equal(page.dialogs, 0);
    el('gacha-form').submit({ preventDefault() {} });
    assert.equal(page.writes.at(-1).length, 3);
    assert.equal(page.writes.at(-1).find(({ id }) => id === 44).account, '副帳');
});

test('批次改活動名稱只改名稱，各帳號原本的日期與標籤留著；有改日期才一起改', () => {
    const { page, el, row, change } = editingPage();
    row(42);
    change('account-select', '--batch--');
    el('event-input').value = '新活動名';
    el('gacha-form').submit({ preventDefault() {} });
    assert.deepEqual(page.writes.at(-1).slice(0, 2).map(({ event, date, tag }) => [event, date, tag]),
        [['新活動名', '2026-12-07', page.writes[0][0].tag], ['新活動名', '2026-12-08', 'honke']]);
    row(42);
    change('account-select', '--batch--');
    el('date').value = '2026-12-09';
    el('gacha-form').submit({ preventDefault() {} });
    assert.deepEqual(page.writes.at(-1).slice(0, 2).map(({ date }) => date), ['2026-12-09', '2026-12-09']);
    assert.equal(page.writes.at(-1)[1].tag, 'honke');
});

test('刪除前寫出是哪一筆', () => {
    const { page, row } = editingPage({ answer: () => false });
    row(43, '.btn-danger');
    assert.match(page.prompts[0], /2026-12-08　活動\n副帳　80 抽\n三途/);
    assert.equal(page.writes.length, 0);
});

test('改統計篩選不會清掉表單已選的活動；下拉選單新的月份在上面、同月新的日期在上面', () => {
    const page = pageFixture([
        savedRecord('', { event: '2026-12月 甲', date: '2026-12-01' }),
        savedRecord('', { id: 43, event: '2026-12月 乙', date: '2026-12-20' }),
        savedRecord('', { id: 44, event: '2026-11月 丙', date: '2026-11-15' })
    ], O.emptyRoster());
    const el = (id) => page.elements.get(id);
    const listed = () => el('event-select').options.flatMap((o) => o.rows || [o]).map(({ value }) => value);
    page.enableRender();
    el('mode-toggle-btn').click();
    el('event-select').options = [];
    page.show();
    assert.deepEqual(listed(), ['', '--new--', '2026-12月 乙', '2026-12月 甲', '2026-11月 丙']);
    el('event-select').value = '2026-12月 甲';
    el('event-select').change();
    el('notes').value = '草稿';
    el('date-filter').value = '2026-11';
    el('event-select').options = [];
    el('date-filter').change();
    assert.deepEqual(listed(), ['', '--new--', '2026-12月 甲', '2026-11月 丙']);
    assert.equal(el('event-select').value, '2026-12月 甲');
    assert.equal(el('notes').value, '草稿');
});

const historyRows = (el) => el('history-table-body').options[0]?.rows || [];
const undoButton = (el) => el('history-table-body').click({ target: { closest: (s) => s === '#undo-delete-btn' ? {} : null } });
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(setImmediate); };

test('刪除後在原位置留一列可復原，紀錄與一起丟掉的角色都回來；拒絕丟角色時角色不動', async () => {
    for (const trash of [true, false]) {
        const { page, el, row } = editingPage({ answer: (message) => trash || !message.includes('垃圾桶') });
        page.enableRender();
        await page.flush();
        page.edit(44, '主帳', '亞森*2');
        await settle();
        page.closeDialog('apply');
        await settle();
        const count = (want) => Object.values(page.held().units).flat().filter(({ state }) => state === want).length;
        assert.equal(count('owned'), 2);
        const before = page.writes.at(-1);
        row(44, '.btn-danger');
        assert.ok(historyRows(el).some((r) => r.className === 'deleted-row' && r.innerHTML.includes('另一活動（主帳）')));
        await settle();
        assert.equal(count('trashed'), trash ? 2 : 0);
        undoButton(el);
        await settle();
        assert.deepEqual(page.writes.at(-1), before);
        assert.equal(count('owned'), 2);
        assert.ok(historyRows(el).every((r) => r.className !== 'deleted-row'));
    }
});

test('刪除後別的分頁改過資料：按復原不寫入，也收掉復原列', async () => {
    const { page, el, row } = editingPage();
    page.enableRender();
    await page.flush();
    row(42, '.btn-danger');
    await settle();
    const writes = page.writes.length;
    page.setOtherTabRecords([...page.writes.at(-1).filter(({ id }) => id !== 43), savedRecord('三途', { id: 43, account: '副帳', pulls: 90 })]);
    undoButton(el);
    await settle();
    assert.equal(page.writes.length, writes);
    assert.match(el('toast-message').textContent, /又改過，沒有復原/);
    assert.ok(historyRows(el).every((r) => r.className !== 'deleted-row'));
});

test('已登入：刪除已上傳、別台又改過雲端時不復原；沒改過就寫回雲端', async () => {
    for (const changed of [true, false]) {
        const { page, el, row } = editingPage({ signedIn: true });
        page.enableRender();
        await page.flush();
        row(42, '.btn-danger');
        await settle();
        await page.upload();
        assert.deepEqual(page.cloud().records.map(({ id }) => id), [43, 44]);
        if (changed) page.setCloudRecords([savedRecord('別台', { id: 42 }), ...page.cloud().records]);
        undoButton(el);
        await settle();
        await page.upload();
        const back = page.cloud().records.find(({ id }) => id === 42);
        assert.equal(back.notes, changed ? '別台' : '亞森');
        if (changed) assert.match(el('toast-message').textContent, /沒有復原/);
    }
});

test('離線時新增又刪掉、還沒上傳的那筆，不連網也能復原', async () => {
    let offline = false;
    const { page, el, row, change } = editingPage({ signedIn: true, tweak(context) {
        for (const name of ['getDoc', 'runTransaction']) {
            const original = context[name];
            context[name] = async (...args) => { if (offline) throw new Error('offline'); return original(...args); };
        }
    } });
    page.enableRender();
    await page.flush();
    offline = true;
    change('event-select', '另一活動');
    change('account-select', '副帳');
    el('pulls').value = '7';
    el('gacha-form').submit({ preventDefault() {} });
    await settle();
    await page.upload();
    const added = page.writes.at(-1).at(-1);
    row(added.id, '.btn-danger');
    await settle();
    await page.upload();
    assert.ok(!page.writes.at(-1).some(({ id }) => id === added.id));
    undoButton(el);
    await settle();
    assert.deepEqual(page.writes.at(-1).find(({ id }) => id === added.id), added);
});

test('復原等雲端時又刪了另一筆：後刪的那筆仍可復原', async () => {
    let gate = null, release;
    const { page, el, row } = editingPage({ signedIn: true, tweak(context) {
        const original = context.getDoc;
        context.getDoc = async (...args) => { if (gate) await gate; return original(...args); };
    } });
    page.enableRender();
    await page.flush();
    row(42, '.btn-danger');
    await settle();
    await page.upload();
    gate = new Promise((resolve) => { release = resolve; });
    undoButton(el);
    await settle();
    row(44, '.btn-danger');
    await settle();
    gate = null;
    release();
    await settle();
    undoButton(el);
    await settle();
    assert.ok(page.writes.at(-1).some(({ id }) => id === 44));
});

test('新增後留下的日期和標籤不帶到別的活動；自己填的日期照留', async () => {
    const { page, el, change } = editingPage();
    page.enableRender();
    page.show();
    change('event-select', '活動');
    change('account-select', '副帳');
    el('date').value = '2026-11-03';
    el('tag-select').value = 'collab';
    el('pulls').value = '5';
    el('gacha-form').submit({ preventDefault() {} });
    await settle();
    assert.equal(el('date').value, '2026-11-03');
    const other = page.writes.at(-1).find(({ event }) => event === '另一活動');
    change('event-select', '另一活動');
    assert.equal(el('date').value, other.date);
    assert.equal(el('tag-select').value, other.tag || 'none');
    el('date').value = '2026-10-01';
    change('event-select', '活動');
    assert.equal(el('date').value, '2026-10-01');
});

test('手機先列最近 30 筆，按「顯示更多」加倍，改篩選回到 30 筆；電腦全部列出', () => {
    const list = Array.from({ length: 100 }, (_, i) => savedRecord('', { id: i + 1, event: '活動' + i }));
    for (const narrow of [true, false]) {
        const page = pageFixture(list, O.emptyRoster(), { narrow });
        const el = (id) => page.elements.get(id);
        page.enableRender();
        page.show();
        assert.equal(historyRows(el).length, narrow ? 30 : 100);
        assert.equal(el('history-more').hidden, !narrow);
        if (!narrow) continue;
        assert.equal(el('history-more').textContent, '顯示更多（還有 70 筆）');
        el('history-more').click();
        assert.equal(historyRows(el).length, 60);
        el('history-more').click();
        assert.equal(historyRows(el).length, 100);
        assert.equal(el('history-more').hidden, true);
        el('account-filter').change();
        assert.equal(historyRows(el).length, 30);
    }
});

test('選「新增」就換成輸入框，已填的抽數和角色留著；沒有任何帳號時直接是輸入框', () => {
    const { page, el, change } = editingPage();
    assert.notEqual(el('account-input-group').style.display, 'block');
    el('pulls').value = '30';
    el('notes').value = '亞森';
    change('account-select', '--new--');
    assert.equal(el('account-input-group').style.display, 'block');
    change('event-select', '--new--');
    assert.equal(el('event-input-group').style.display, 'block');
    assert.deepEqual([el('pulls').value, el('notes').value, page.dialogs], ['30', '亞森', 0]);
    const empty = pageFixture([], O.emptyRoster());
    empty.elements.get('mode-toggle-btn').click();
    assert.equal(empty.elements.get('account-input-group').style.display, 'block');
    assert.equal(empty.dialogs, 0);
});

test('新增紀錄後活動、日期、標籤留著給下一個帳號用，抽數與角色清空且不算未儲存', () => {
    const { page, el, change } = editingPage();
    page.enableRender();
    page.show();
    change('event-select', '另一活動');
    change('account-select', '副帳');
    el('date').value = '2026-12-05';
    el('tag-select').value = 'honke';
    el('pulls-add-btn').click();
    el('pulls-add-btn').click();
    el('notes').value = '尼奧';
    el('gacha-form').submit({ preventDefault() {} });
    const saved = page.writes.at(-1).at(-1);
    assert.deepEqual([saved.event, saved.account, saved.pulls], ['另一活動', '副帳', 20]);
    assert.deepEqual(['event-select', 'date', 'tag-select', 'pulls', 'notes'].map((id) => el(id).value), ['另一活動', '2026-12-05', 'honke', '', '']);
    el('mode-toggle-btn').click();
    assert.equal(page.dialogs, 0);
});

test('刪除其他列保留草稿，改列、刪除本列及取消編輯均先確認，未存才攔截關頁', () => {
    const { page, el, row, close } = editingPage();
    page.enableRender();
    page.show();
    row(42);
    assert.equal(page.listeners.has('beforeunload'), false);
    el('notes').value = '草稿';
    el('gacha-form').input();
    const event = { preventDefault() { this.prevented = true; } };
    page.listeners.get('beforeunload')(event);
    assert.ok(event.prevented);
    row(44, '.btn-danger');
    assert.deepEqual(page.writes.at(-1).map((r) => r.id), [42, 43]);
    assert.equal(page.dialogs, 0);
    for (const action of [() => row(43), () => row(42, '.btn-danger'),
        () => el('cancel-edit-btn').click({ preventDefault() {} }), () => el('cancel-new-event').click()]) {
        const dialogs = page.dialogs;
        action();
        assert.equal(page.dialogs, dialogs + 1);
        close('cancel');
        assert.equal(el('notes').value, '草稿');
        assert.equal(page.editingId(), 42);
    }
    row(43);
    close('discard');
    assert.equal(el('notes').value, '三途');
    assert.equal(page.listeners.has('beforeunload'), false);
});

test('刪除活動最後一筆仍保留新增草稿的活動與帳號選項', () => {
    const { page, el, row, change } = editingPage();
    page.enableRender();
    page.show();
    change('event-select', '另一活動');
    change('account-select', '副帳');
    el('notes').value = '草稿';
    row(44, '.btn-danger');
    assert.equal(el('event-select').value, '另一活動');
    assert.equal(el('account-select').value, '副帳');
    assert.equal(el('notes').value, '草稿');
    assert.equal(page.dialogs, 0);
});

test('換活動不問且保留草稿，只選活動與帳號就按鉛筆不誤報；真的會清掉輸入時才問', () => {
    const { page, el, change, close } = editingPage();
    change('account-select', '副帳');
    change('event-select', '活動');
    el('edit-event-btn').click();
    assert.equal(page.dialogs, 0);
    el('cancel-edit-btn').click({ preventDefault() {} });
    change('event-select', '活動');
    el('notes').value = '草稿';
    change('event-select', '另一活動');
    assert.equal(page.dialogs, 0);
    assert.equal(el('notes').value, '草稿');
    assert.equal(el('event-select').value, '另一活動');
    el('edit-event-btn').click();
    close('cancel');
    assert.equal(el('notes').value, '草稿');
    el('edit-event-btn').click();
    close('discard');
    assert.equal(el('account-select').value, '--batch--');
    change('account-select', '主帳');
    el('edit-account-btn').click();
    el('account-input').value = '新名';
    el('cancel-new-account').click();
    close('cancel');
    assert.equal(el('account-input').value, '新名');
    el('cancel-new-account').click();
    close('discard');
    assert.equal(el('account-select').value, '主帳');
    assert.equal(page.editingId(), 44);
});

test('舊版或缺少 display.js 時逐卡池顯示角色', () => {
    for (const display of [null, { createNameDisplay: require('../display.js').createNameDisplay }]) {
        const { row, el } = editingPage({ display, pickerPools: [
            { pool: '新彈', kind: 'collab', chars: ['甲'] },
            { pool: '舊彈', kind: 'collab', chars: ['乙'], rerun: true }
        ] });
        row(42);
        const groups = el('char-picker').options;
        assert.deepEqual(Array.from(groups, (g) => g.children[0].textContent), ['合作：新彈', '合作：舊彈']);
        assert.deepEqual(Array.from(groups, (g) => g.children[1].children[0].dataset.name), ['甲', '乙']);
    }
});

test('歷史操作的無障礙名稱含動作、活動與帳號並跳脫引號', () => {
    const page = pageFixture([savedRecord('', { event: '活動"甲', account: '<主帳>' })], O.emptyRoster());
    page.show();
    const html = page.elements.get('history-table-body').options[0].rows[0].innerHTML;
    for (const action of ['修改', '刪除']) assert.ok(html.includes('aria-label="' + action + '活動&quot;甲（&lt;主帳&gt;）"'));
});

test('批次摘要只算尚缺的隻數，套用更名、排除寶珠、非角色與已入垃圾桶的來源', async () => {
    const f = fixture();
    await f.sync.apply(f.store, { after: [record('亞森')] });
    const held = f.store.read();
    const trashed = O.trashUnit(held, held.accounts[0].id, units(held)[0].id, 20);
    const list = [
        record('舊名*2、尼奧'), record('三途*2', { id: 43, account: '副帳' }),
        record('亞森', { id: 44, account: '副帳' }), record('11顆、無、保底', { id: 45 }),
        record('亞森*3', { id: 46, tag: 'orb' })
    ];
    const rename = (name) => name === '舊名' ? '亞森' : name;
    const summary = pendingSummary(list, trashed, rename);
    assert.deepEqual(summary.records, pendingRecords(list, trashed, rename));
    assert.deepEqual([...summary.accounts], [['主帳', 1], ['副帳', 2]]);
    assert.equal(summary.total, 5);
});

test('批次確認與歷史共用帳號、月份和多選標籤，取消不寫入，確認不碰篩選外紀錄', async () => {
    const list = [
        savedRecord('三途*2', { account: '帳號A', tag: 'honke' }),
        savedRecord('亞森', { id: 43, account: '帳號B', tag: 'honke' }),
        savedRecord('莉莉', { id: 44, account: '帳號A', tag: 'free' }),
        savedRecord('尼奧', { id: 45, account: '帳號A', tag: 'collab', date: '2026-11-11' }),
        savedRecord('盧涅桑絲', { id: 46, account: '帳號A', tag: 'collab', date: '2026-12-11' })
    ];
    const page = pageFixture(list, O.emptyRoster());
    await page.flush();
    const el = (id) => page.elements.get(id);
    page.show('帳號A', '2026-12', ['honke', 'collab']);
    const rows = el('history-table-body').options[0].rows;
    assert.equal(rows.length, 2);
    assert.match(rows[0].innerHTML, /2026-12-11[\s\S]*帳號A[\s\S]*data-id="46"/);
    assert.equal(el('total-pulls').textContent, '20');
    assert.equal(el('total-characters').textContent, '3');
    assert.equal(el('average-pulls').textContent, '6.7');
    const cancelled = el('owned-add-pending').click();
    assert.match(el('owned-batch-scope').textContent, /帳號A.*2026\/12.*本家、合作/);
    assert.match(el('owned-batch-total').textContent, /2 筆.*3 隻/);
    assert.match(el('owned-batch-accounts').options[0].textContent, /帳號A.*2 筆/);
    page.closeDialog('cancel', 'owned-batch-dialog');
    await cancelled;
    assert.equal(units(page.held()).length, 0);
    const confirmed = el('owned-add-pending').click();
    page.closeDialog('apply', 'owned-batch-dialog');
    await new Promise(setImmediate);
    page.closeDialog('apply');
    await confirmed;
    assert.deepEqual(units(page.held()).map((unit) => unit.from.rid), ['42', '42', '46']);
    assert.match(el('toast-message').textContent, /2 筆.*都已加入持有清單/);
    assert.equal(el('owned-add-pending').hidden, true);
    assert.deepEqual(Array.from(page.pending()), [43, 44, 45]);
    assert.equal(page.writes.length, 0);
});

test('帳號名為 all 時只預覽該帳號，不會擴大到全部帳號', async () => {
    const page = pageFixture([savedRecord('亞森', { account: 'all' }), savedRecord('三途*2', { id: 43 })], O.emptyRoster());
    await page.flush();
    page.show('all');
    const action = page.elements.get('owned-add-pending').click();
    assert.match(page.elements.get('owned-batch-total').textContent, /1 筆.*1 隻/);
    page.closeDialog('cancel', 'owned-batch-dialog');
    await action;
});

test('確認後逐帳號選擇，略過的帳號不寫入並回報剩餘隻數', async () => {
    const page = pageFixture([savedRecord('亞森'), savedRecord('三途*2', { account: '副帳', id: 43 })], O.emptyRoster());
    await page.flush();
    page.show();
    const action = page.elements.get('owned-add-pending').click();
    page.closeDialog('apply', 'owned-batch-dialog');
    await new Promise(setImmediate);
    page.closeDialog('apply');
    await new Promise(setImmediate);
    page.closeDialog('cancel');
    await action;
    assert.deepEqual(units(page.held()).map((unit) => unit.from.rid), ['42']);
    assert.match(page.elements.get('toast-message').textContent, /1 筆、2 隻角色待加入/);
});

test('確認期間持有數量已變，停止批次，不用舊預覽寫入', async () => {
    const page = pageFixture([savedRecord('亞森*2')], O.emptyRoster());
    await page.flush();
    page.show();
    const action = page.elements.get('owned-add-pending').click();
    const other = fixture();
    await other.sync.apply(other.store, { after: [savedRecord('亞森')] });
    page.setHeld(other.store.read());
    page.closeDialog('apply', 'owned-batch-dialog');
    await action;
    assert.match(page.elements.get('owned-notice').textContent, /重新確認/);
    assert.equal(units(page.held()).length, 1);
});

test('選擇持有帳號期間缺額從兩隻變三隻，拒絕寫入並要求重新預覽', async () => {
    const other = fixture();
    await other.sync.apply(other.store, { after: [record('亞森', { account: '其他帳號' })] });
    const page = pageFixture([savedRecord('亞森*3')], other.store.read());
    await page.flush();
    page.show();
    const action = page.elements.get('owned-add-pending').click();
    assert.match(page.elements.get('owned-batch-total').textContent, /2 隻/);
    page.closeDialog('apply', 'owned-batch-dialog');
    await new Promise(setImmediate);
    page.setHeld(O.emptyRoster());
    page.closeDialog('apply');
    await action;
    assert.match(page.elements.get('owned-notice').textContent, /重新預覽/);
    assert.deepEqual(page.held(), O.emptyRoster());
    await new Promise(setImmediate);
    const preview = page.elements.get('owned-add-pending').click();
    assert.match(page.elements.get('owned-batch-total').textContent, /3 隻/);
    page.closeDialog('cancel', 'owned-batch-dialog');
    await preview;
});

test('交易重試即使總數相同也核對來源與角色，缺額歸零同樣停止', async () => {
    const after = [record('亞森、三途'), record('亞森', { id: 43 })];
    const original = fixture();
    await original.sync.apply(original.store, { after: [record('亞森')] });
    const base = original.store.read();
    const confirmedMissing = pendingSummary(after, base).missing;
    for (const changed of [[record('三途')], [record('亞森', { id: 43 })], after]) {
        const other = fixture();
        await other.sync.apply(other.store, { after: changed });
        let retried = false;
        const store = {
            read: () => base,
            update(edit) {
                assert.equal(units(edit(base)).length, 3);
                retried = true;
                return edit(other.store.read());
            }
        };
        await assert.rejects(original.sync.apply(store, { after, manual: true, confirmedMissing }), /重新預覽/);
        assert.ok(retried);
    }
});

test('手機活動、帳號明細與歷史表格均解除內層捲動', () => {
    const css = require('node:fs').readFileSync(require.resolve('../style.css'), 'utf8');
    const mobile = css.split('@media (max-width: 767.98px) {')[1].split('@media')[0];
    assert.match(mobile, /#account-stats-content,\s*#event-stats-content,\s*\.history \.table-responsive\s*\{\s*max-height: none;\s*overflow: visible;/);
    assert.doesNotMatch(mobile, /\.history \.table-responsive\s*\{[^}]*max-height:\s*\d/);
});

test('篩選按鈕鍵盤焦點使用深淺主題共用的實色外框', () => {
    const css = require('node:fs').readFileSync(require.resolve('../style.css'), 'utf8');
    assert.match(css, /#tag-filter-group input:focus-visible \+ label\s*\{[^}]*outline: 2px solid var\(--ms-accent-text\)/);
});

test('免費角色與寶珠不列入本家、合作的平均，沒有角色時不顯示平均值', async () => {
    const page = pageFixture([savedRecord('亞森', { tag: 'free' }),
        savedRecord('20顆', { tag: 'orb', id: 43 }), savedRecord('', { tag: 'honke', id: 44 })], O.emptyRoster());
    await page.flush();
    page.show();
    assert.equal(page.elements.get('total-pulls').textContent, '30');
    assert.equal(page.elements.get('total-characters').textContent, '0');
    assert.equal(page.elements.get('average-pulls').textContent, '—');
    assert.equal(page.elements.get('average-unit').hidden, true);
    assert.match(page.elements.get('ratio-range').textContent, /10 抽/);
});

test('儲存結果分開表示本機、同步中、已同步與失敗，本機失敗時不誤報成功', async () => {
    for (const options of [{}, { failLocal: true }, { signedIn: true }, { signedIn: true, failCloud: true }]) {
        const page = pageFixture([savedRecord('')], O.emptyRoster(), options);
        await page.flush();
        page.edit(42, '主帳', '保底');   // 內容要真的有改，沒改就不必上傳
        const result = page.elements.get('record-save-result');
        assert.match(result.textContent, options.failLocal ? /本機未存.*備份/ : /本機已存/);
        if (options.failLocal) assert.doesNotMatch(page.elements.get('toast-message').textContent, /已存|已更新/);
        if (options.signedIn) {
            assert.match(result.textContent, /雲端同步中/);
            await page.upload();
            assert.match(result.textContent, options.failCloud ? /本機已存.*雲端同步失敗/ : /雲端已同步/);
        } else {
            assert.match(result.textContent, /未登入/);
        }
    }
});

test('送出單筆編輯會開改名對話框，確認後隱藏一次加入按鈕', async () => {
    const f = fixture();
    const initial = [savedRecord('舊名*2')];
    await f.sync.apply(f.store, { after: initial });
    const held = f.store.read();
    const page = pageFixture(initial, held);
    await page.flush();
    page.edit(42, '主帳', '亞森*2');
    await new Promise(setImmediate);
    assert.equal(page.dialogs, 1);
    assert.match(page.elements.get('owned-rename-apply').textContent, /改名.*2 隻/);
    page.closeDialog('apply', 'owned-rename-dialog');
    await page.flush();
    assert.equal(page.prompts.length, 0);
    assert.equal(page.writes.at(-1)[0].notes, '亞森*2');
    assert.deepEqual(units(page.held()).map(({ id }) => id), units(held).map(({ id }) => id));
    assert.deepEqual(units(page.held()).map(({ from }) => from.name), ['亞森', '亞森']);
    assert.deepEqual(Array.from(page.pending()), []);
    assert.equal(page.elements.get('owned-add-pending').hidden, true);
});

test('快速連續編輯同一筆會依序移入垃圾桶、還原並新增，保留原角色識別字', async () => {
    const f = fixture();
    const initial = [savedRecord('亞森*2')];
    await f.sync.apply(f.store, { after: initial });
    const held = f.store.read();
    const page = pageFixture(initial, held);
    await page.flush();
    page.edit(42, '主帳', '亞森、尼奧*2');
    page.edit(42, '主帳', '亞森*2、尼奧*2');
    await page.flush();
    assert.equal(page.dialogs, 0);
    assert.equal(page.prompts.length, 1);
    const result = units(page.held());
    assert.deepEqual(result.slice(0, 2).map(({ updatedAt, ...unit }) => unit),
        units(held).map(({ updatedAt, ...unit }) => unit));
    assert.deepEqual(result.slice(2).map(({ name, state }) => [name, state]), [
        ['尼奧', 'owned'], ['尼奧', 'owned']
    ]);
    assert.deepEqual(Array.from(page.pending()), []);
});

test('改名對話框顯示紀錄原名，取消或關閉會還原整筆紀錄且不待補加入', async () => {
    const fs = require('node:fs');
    const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
    assert.match(html, /<button [^>]*value="cancel" autofocus>取消<\/button>/);
    const pools = require('../../../monster-strike-gacha-data/pools.js');
    const fixes = pools.readNameFixes({ renames: [{ from: '舊別名', to: '舊名' }, { from: '新別名', to: '亞森' }] });
    const f = fixture();
    const initial = [savedRecord('舊別名')];
    await f.sync.apply(f.store, { after: initial });
    const held = f.store.read();
    for (const choice of ['cancel', '']) {
        const page = pageFixture(initial, held, { fixes });
        await page.flush();
        page.edit(42, '新帳', '新別名');
        await new Promise(setImmediate);
        assert.equal(page.dialogs, 1);
        assert.deepEqual(page.writes.at(-1), [{ ...initial[0], account: '新帳', notes: '新別名' }]);
        assert.match(page.elements.get('owned-rename-message').textContent, /「舊別名」.*「新別名」/);
        page.closeDialog(choice, 'owned-rename-dialog');
        await page.flush();
        assert.equal(page.prompts.length, 0);
        assert.deepEqual(page.writes.at(-1), initial);
        assert.deepEqual(page.held(), held);
        assert.deepEqual(Array.from(page.pending()), []);
        assert.equal(page.elements.get('owned-add-pending').hidden, true);
        assert.equal(page.elements.get('owned-notice').textContent, '已取消，這筆紀錄維持原本內容');
    }
});

test('另一分頁只修改抽數時，取消也會保留較新的整筆紀錄並提示手動確認', async () => {
    const f = fixture();
    const initial = [savedRecord('舊名')];
    await f.sync.apply(f.store, { after: initial });
    const held = f.store.read();
    const page = pageFixture(initial, held);
    await page.flush();
    page.edit(42, '主帳', '亞森');
    await new Promise(setImmediate);
    const updated = [{ ...page.writes.at(-1)[0], pulls: 20 }];
    page.setOtherTabRecords(updated);
    page.closeDialog('cancel', 'owned-rename-dialog');
    await page.flush();
    assert.equal(page.writes.length, 1);
    assert.deepEqual(page.held(), held);
    assert.equal(page.prompts.length, 0);
    assert.match(page.elements.get('owned-notice').textContent, /已再次變更.*手動確認/);
});

test('已登入且新名已上傳時，取消會沿用雲端交易寫回原紀錄並提高版本', async () => {
    const f = fixture();
    const initial = [savedRecord('舊名')];
    await f.sync.apply(f.store, { after: initial });
    const held = f.store.read();
    const page = pageFixture(initial, held, { signedIn: true });
    await page.flush();
    page.edit(42, '主帳', '亞森');
    await new Promise(setImmediate);
    await page.upload();
    assert.equal(page.cloud().version, 2);
    assert.equal(page.cloud().records[0].notes, '亞森');

    page.closeDialog('', 'owned-rename-dialog');
    await page.flush();
    await page.upload();
    assert.equal(page.cloud().version, 3);
    assert.deepEqual(page.cloud().records, initial);
    assert.deepEqual(page.held(), held);
    assert.deepEqual(Array.from(page.pending()), []);
    assert.equal(page.prompts.length, 0);
});

test('取消寫回雲端前若另一裝置已修改同筆紀錄，保留新版並更新提示', async () => {
    const f = fixture();
    const initial = [savedRecord('舊名')];
    await f.sync.apply(f.store, { after: initial });
    const held = f.store.read();
    const page = pageFixture(initial, held, { signedIn: true });
    await page.flush();
    page.edit(42, '主帳', '亞森');
    await new Promise(setImmediate);
    page.closeDialog('cancel', 'owned-rename-dialog');
    await page.flush();
    const latest = [{ ...initial[0], pulls: 20 }];
    page.setCloudRecords(latest);
    await page.upload();
    assert.deepEqual(page.cloud().records, latest);
    assert.deepEqual(page.writes.at(-1), latest);
    assert.deepEqual(page.held(), held);
    assert.match(page.elements.get('owned-notice').textContent, /已再次變更.*手動確認/);
});

test('確認改名以前紀錄已再次編輯時，拒絕寫入過時的來源改名', async () => {
    const f = fixture();
    const initial = [savedRecord('舊名')];
    await f.sync.apply(f.store, { after: initial });
    const held = f.store.read();
    const page = pageFixture(initial, held);
    await page.flush();
    page.edit(42, '主帳', '亞森');
    await new Promise(setImmediate);
    assert.equal(page.dialogs, 1);
    page.edit(42, '主帳', '亞森*2');
    page.closeDialog('apply', 'owned-rename-dialog');
    await page.flush();
    assert.match(page.elements.get('owned-notice').textContent, /抽卡紀錄已再次變更/);
    assert.deepEqual(units(page.held())[0], units(held)[0]);
    assert.equal(page.writes.at(-1)[0].notes, '亞森*2');
});

test('其他工具同步改名後，已開啟的雲端抽卡頁會重讀紀錄且沒有待加入角色', async () => {
    const fs = require('node:fs');
    const vm = require('node:vm');
    const f = fixture();
    const initial = [savedRecord('舊名')];
    await f.sync.apply(f.store, { after: initial });
    let records = initial;
    let channel;
    const context = vm.createContext({
        document: { getElementById: () => ({ addEventListener() {}, replaceChildren() {} }) },
        addEventListener() {}, navigator: {},
        MSOwned: { ...O, createCloudStore: () => ({ ...f.store, importLocal: f.store.read }) },
        GachaOwnedSync: require('../owned-sync.js'),
        BroadcastChannel: class { constructor() { channel = this; } postMessage() {} }
    });
    vm.runInContext(fs.readFileSync(require.resolve('../owned-page.js'), 'utf8'), context);
    let refreshes = 0;
    const page = context.GachaOwnedPage.createOwnedPage({
        getRecords: () => records, canUse: () => true, render() {},
        refreshDraws() { refreshes++; records = [savedRecord('新名')]; }
    });
    page.open({ uid: '測試' });
    await page.refresh();
    await f.store.update((data) => {
        const accountId = data.accounts[0].id;
        return O.renameUnit(data, accountId, units(data)[0].id, {
            name: '新名', cid: null, fromName: '新名', now: 20
        });
    });
    channel.onmessage({ data: JSON.stringify(['default-app-id', '測試']) });
    await page.refresh();
    assert.equal(refreshes, 1);
    assert.equal(page.pendingIds(records).size, 0);
});

test('載入備份只存抽卡紀錄，保留已連結和失去來源的持有角色', async () => {
    const f = fixture();
    const initial = [savedRecord('砲姐-2(同族)'), savedRecord('尼奧', { id: 43 })];
    await f.sync.apply(f.store, { after: initial });
    const held = f.store.read();
    const page = pageFixture(initial, held, {
        file: [savedRecord('砲姐-2(同族)'), savedRecord('亞森', { id: 44 })],
        fixes: require('../../../monster-strike-gacha-data/pools.js').readNameFixes({
            renames: [{ from: '砲姐', to: '御坂美琴' }]
        })
    });
    page.importFile();
    await page.flush();
    assert.equal(page.writes.length, 1);
    assert.deepEqual(page.writes[0].map(({ notes }) => notes), ['御坂美琴-2(同族)', '亞森']);
    assert.deepEqual(page.held(), held);
    assert.deepEqual(Array.from(page.pending()), [44]);
    assert.equal(page.dialogs, 0);
    assert.equal(page.prompts.length, 1);
    assert.match(page.prompts[0], /會取代目前的 2 筆紀錄/);
    assert.equal(page.downloads.length, 1);   // 取代前先留一份
    assert.equal(page.downloads[0].length, 2);
});

for (const move of [true, false]) test('編輯單筆時，舊名仍有紀錄就預選新建；移往別的帳號會問持有角色要不要一起搬：' + (move ? '要' : '不要'), async () => {
    const f = fixture();
    const initial = [
        savedRecord('亞森'), savedRecord('尼奧', { id: 43, date: '2026-12-06' }),
        savedRecord('瑪娜', { id: 44, account: '副帳', date: '2026-12-05' })
    ];
    await f.sync.apply(f.store, { after: initial });
    const held = f.store.read();
    const page = pageFixture(initial, held, { answer: () => move });
    await page.flush();
    const where = () => Object.values(page.held().units).map((list) => list.filter(({ state }) => state === 'owned').map(({ name }) => name));
    page.edit(42, '新帳');
    await new Promise(setImmediate);
    assert.equal(page.dialogs, 1);
    assert.equal(page.elements.get('owned-account-select').value, 'new');
    page.closeDialog('apply');
    await page.flush();
    assert.deepEqual(page.held().accounts.map(({ gachaNames }) => gachaNames), [['主帳'], ['副帳'], ['新帳']]);
    if (move) assert.deepEqual(where(), [['尼奧'], ['瑪娜'], ['亞森']]);
    else assert.deepEqual(page.held().units, held.units);

    page.edit(42, '副帳');
    await page.flush();
    assert.equal(page.dialogs, 1);
    assert.equal(page.prompts.length, 2);
    assert.match(page.prompts[1], /1 隻持有角色要不要一起搬到「副帳」/);
    assert.equal(page.writes.at(-1).find(({ id }) => id === 42).account, '副帳');
    if (move) {
        assert.deepEqual(where(), [['尼奧'], ['瑪娜', '亞森'], []]);
        // 原帳號那隻在垃圾桶、不再連著紀錄；之後刪掉再還原紀錄也不會變兩隻
        const trashed = Object.values(page.held().units).flat().filter(({ state }) => state === 'trashed');
        assert.deepEqual(trashed.map(({ from }) => from), [null, null]);
        assert.equal(page.pending().length, 0);
    } else {
        assert.equal(page.elements.get('toast-message').textContent, '這筆紀錄的持有角色仍在原帳號');
        assert.deepEqual(page.held().units, held.units);
    }
});

test('本機紀錄的擁有者：剛登出的優先；別頁登出後留下的只在都上傳過時才算', () => {
    const line = require('node:fs').readFileSync(require.resolve('../script.js'), 'utf8').match(/const leftoverOwner = [^\n]+/)[0];
    const owner = (dirty) => new Function('records', 'tabState', line + '; return leftoverOwner;')([], { isDirty: () => dirty, getOwner: () => 'old' });
    assert.equal(owner(true)({ uid: 'me' }), 'me');
    assert.equal(owner(false)(null), 'old');
    assert.equal(owner(true)(null), null);
});

test('兩台各記同一筆、紀錄合併後：持有角色只留紀錄寫的隻數，多的進垃圾桶，優先留有註記的', () => {
    const unit = (id, rid, k, fields) => ({ id, name: '亞森', cid: null, tags: [], from: { rid, name: '亞森', k }, state: 'owned', createdAt: 1, ...fields });
    const run = (list, notes = '亞森', replaced = [{ from: 7, to: 42 }]) => {
        const result = mergeSources({ accounts: [], units: { a: list } }, replaced, [record(notes)], 99);
        return [result.data.units.a.filter((u) => u.state === 'owned').map((u) => [u.id, u.from.rid, u.from.k]), result.trashed.length, result];
    };
    assert.deepEqual(run([unit('u1', '42', 1), unit('u2', '7', 1)]).slice(0, 2), [[['u1', '42', 1]], 1]);
    assert.deepEqual(run([unit('u1', '42', 1), unit('u2', '7', 1, { tags: ['友情'] })]).slice(0, 2), [[['u2', '42', 2]], 1]);
    // 只有被併掉那筆加過角色：改掛到留下那筆，不丟
    assert.deepEqual(run([unit('u2', '7', 1)]).slice(0, 2), [[['u2', '42', 1]], 0]);
    // 一筆抽到 2 隻
    assert.equal(run([unit('u1', '42', 1), unit('u2', '42', 2), unit('u3', '7', 1), unit('u4', '7', 2)], '亞森*2')[1], 2);
    // 使用者自己丟掉的不補回來；別筆紀錄的同名角色不動
    assert.deepEqual(run([unit('u1', '42', 1, { state: 'trashed' }), unit('u2', '7', 1), unit('u5', '8', 1)]).slice(0, 2), [[['u5', '8', 1]], 1]);
    const untouched = [unit('u1', '42', 1)];
    const same = mergeSources({ accounts: [], units: { a: untouched } }, [{ from: 7, to: 42 }], [record('亞森')], 99);
    assert.equal(same.data.units.a, untouched);
});

test('一次加入的總數太多時整批不加，頁面也不會停住', async () => {
    const f = fixture();
    const many = Array.from({ length: 3000 }, (_, i) => `角${i}色*5000`).join('、');
    await assert.rejects(f.sync.apply(f.store, { after: [record(many)] }), /超過 5,000 隻/);
    await assert.rejects(f.sync.apply(f.store, { after: [record('亞森*3000、尼奧*2001')] }), /超過 5,000 隻/);
    assert.deepEqual(f.store.read(), O.emptyRoster());
    await f.sync.apply(f.store, { after: [record('亞森*2500、尼奧*2500')] });
    assert.equal(units(f.store.read()).length, 5000);
});

test('合併兩筆紀錄時，來源序號再大也算得出能存的數字', () => {
    const row = (id, rid, k) => ({ id, name: '亞森', cid: null, tags: [], state: 'owned', createdAt: 1, updatedAt: 1, from: { rid, name: '亞森', k } });
    const data = { accounts: [], units: { a_1: [row('u_1', '1', Number.MAX_SAFE_INTEGER), row('u_2', '2', 1)] } };
    const merged = mergeSources(data, [{ from: 2, to: 1 }], [{ id: 1, account: '主帳', notes: '亞森*2' }], 5).data;
    assert.ok(units(merged).every(({ from }) => Number.isSafeInteger(from.k)));
    assert.equal(units(merged)[1].from.rid, '1');
});
