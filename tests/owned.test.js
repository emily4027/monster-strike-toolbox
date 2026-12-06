const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../shared/owned.js');

const accountId = O.makeId('a', 'one');
const unitId = O.makeId('u', 'one');
const unit = (data) => data.units[accountId][0];
const account = () => O.addAccount(O.emptyRoster(), { id: accountId, name: '主帳', now: 1 });
const roster = () => O.addUnit(account(), accountId, { id: unitId, name: '角色', now: 2 });
const tags = (data, list) => O.setUnitTags(data, accountId, unitId, list, 3);

function fixture({ locks } = {}) {
    const values = new Map();
    const docs = new Map();
    const calls = [];
    const storage = {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value)
    };
    const local = O.createLocalStore({ storage, locks });
    let tail = Promise.resolve();
    const transact = (work) => {
        const operation = tail.then(async () => {
            const pending = new Map();
            const result = await work({
                get: async (key) => structuredClone(docs.get(key) ?? null),
                set: (key, value) => pending.set(key, structuredClone(value))
            });
            for (const [key, value] of pending) {
                calls.push(['寫入', key]);
                docs.set(key, value);
            }
            return result;
        });
        tail = operation.catch(() => {});
        return operation;
    };
    const cloud = (backup = (data) => calls.push(['備份', data])) => O.createCloudStore({
        localStore: local, storage, key: 'app/uid', locks, transact, backup, now: () => 5
    });
    return { storage, local, cloud, docs, calls };
}

test('三方合併：不同欄位的修改都保留，依 id 配對', () => {
    const base = roster();
    const local = tags(base, ['同族']);
    const remote = structuredClone(base);
    remote.units[accountId][0].cid = 'c0001';
    remote.units[accountId][0].updatedAt = 5;
    const merged = O.mergeRoster(base, local, remote);
    assert.deepEqual(unit(merged), { ...unit(base), tags: ['同族'], cid: 'c0001', updatedAt: 5 });
});

test('三方合併：同欄位衝突採用目前存檔的一方', () => {
    const base = roster();
    assert.deepEqual(unit(O.mergeRoster(base, tags(base, ['本分頁']), tags(base, ['另一分頁']))).tags, ['本分頁']);
    assert.deepEqual(unit(O.mergeRoster(base, base, tags(base, ['另一分頁']))).tags, ['另一分頁']);
});

test('三方合併：一邊丟垃圾桶一邊改註記，保留兩項修改', () => {
    const base = roster();
    const trash = O.trashUnit(base, accountId, unitId, 5);
    const local = tags(base, ['同族']);
    for (const [left, right] of [[trash, local], [local, trash]]) {
        const result = unit(O.mergeRoster(base, left, right));
        assert.equal(result.state, 'trashed');
        assert.deepEqual(result.tags, ['同族']);
    }
});

test('操作保留帳號與角色 id、建立時間，垃圾桶保留原本資料', () => {
    const base = roster();
    const renamed = O.renameAccount(base, accountId, '新名稱', 3);
    const trashed = O.trashAccount(renamed, accountId, 4);
    assert.equal(trashed.accounts[0].id, accountId);
    assert.equal(trashed.accounts[0].state, 'trashed');
    assert.equal(unit(trashed).id, unitId);
    const restored = O.restoreAccount(trashed, accountId, 5);
    assert.equal(restored.accounts[0].state, 'owned');
    const unitTrash = O.trashUnit(restored, accountId, unitId, 6);
    assert.equal(unit(unitTrash).state, 'trashed');
    const result = unit(O.restoreUnit(unitTrash, accountId, unitId, 7));
    assert.deepEqual(result, { ...unit(base), updatedAt: 7 });
    assert.equal(base.accounts[0].name, '主帳');
    assert.throws(() => O.makeId('a', '../invalid'), /識別字/);
});

test('帳號移動只改使用中的排序，保留已丟垃圾桶的帳號', () => {
    const base = O.addAccount(roster(), { id: 'a_two', name: '副帳', now: 4 });
    const moved = O.moveAccount(base, 'a_two', -1, 5);
    assert.deepEqual(O.ordered(moved.accounts).map(({ id }) => id), ['a_two', accountId]);
    const trashed = O.trashAccount(moved, accountId, 6);
    assert.strictEqual(O.moveAccount(trashed, 'a_two', 1, 7), trashed);
});

test('名冊外名稱維持原名與 null；名冊查詢由呼叫端提供', () => {
    const lookup = (index, name) => index.get(name) || null;
    const index = new Map([['角色', { id: 'c0001' }]]);
    const cid = O.characterId(index, '名冊外', lookup);
    assert.equal(cid, null);
    assert.equal(O.characterId(index, '角色', lookup), 'c0001');
    assert.equal(unit(O.addUnit(account(), accountId, { id: unitId, name: '名冊外', cid, now: 3 })).name, '名冊外');
});

test('未登入新增後匯入：先備份雲端、依 id 去重、依遊戲帳號分文件', async () => {
    const f = fixture();
    const cloud = f.cloud();
    const remote = O.addAccount(O.emptyRoster(), { id: 'a_other', name: '雲端帳號', now: 1 });
    await cloud.save(O.emptyRoster(), remote);
    await f.local.save(O.emptyRoster(), roster());
    f.calls.length = 0;

    const result = await cloud.importLocal();
    assert.deepEqual(f.calls, [['備份', remote], ['寫入', 'accounts'], ['寫入', accountId]]);
    assert.equal(f.docs.get('accounts').version, 2);
    assert.equal(f.docs.get(accountId).version, 1);
    assert.equal(unit(result).id, unitId);
    const afterCloudEdit = await cloud.save(result, tags(result, ['雲端註記']));
    assert.deepEqual(f.local.read(), roster());

    f.calls.length = 0;
    const fresh = f.cloud();
    assert.deepEqual(await fresh.importLocal(), afterCloudEdit);
    assert.deepEqual(f.calls, []);
    assert.equal(f.docs.get(accountId).units.length, 1);
    assert.deepEqual(f.local.read(), roster());
});

test('重新登入會匯入新的本機欄位，保留上次登入後的雲端註記', async () => {
    const f = fixture();
    const base = await f.local.save(O.emptyRoster(), roster());
    const cloud = f.cloud();
    const uploaded = await cloud.importLocal();
    await cloud.save(uploaded, tags(uploaded, ['雲端註記']));
    await f.local.save(base, O.trashUnit(base, accountId, unitId, 6));
    const result = await f.cloud().importLocal();
    assert.equal(unit(result).state, 'trashed');
    assert.deepEqual(unit(result).tags, ['雲端註記']);
    assert.deepEqual(unit(f.local.read()).tags, []);
});

test('備份失敗時不寫雲端；同一份資料可重試匯入', async () => {
    const f = fixture();
    await f.local.save(O.emptyRoster(), roster());
    await assert.rejects(f.cloud(() => { throw new Error('備份失敗'); }).importLocal(), /備份失敗/);
    assert.equal(f.docs.size, 0);
    assert.deepEqual(await f.cloud().importLocal(), roster());
});

test('兩分頁使用同一把瀏覽器鎖，版本遞增且保留不同欄位', async () => {
    let tail = Promise.resolve();
    let executing = 0;
    const requests = [];
    const locks = {
        request(name, task) {
            requests.push(name);
            const result = tail.then(async () => {
                assert.equal(++executing, 1);
                try { return await task(); } finally { executing--; }
            });
            tail = result.catch(() => {});
            return result;
        }
    };
    const f = fixture({ locks });
    const first = f.cloud();
    const second = f.cloud();
    const base = await first.save(O.emptyRoster(), roster());
    const later = O.trashUnit(base, accountId, unitId, 5);
    await Promise.all([first.save(base, tags(base, ['同族'])), second.save(base, later)]);
    const actual = await first.read();
    assert.deepEqual(unit(actual).tags, ['同族']);
    assert.equal(unit(actual).state, 'trashed');
    assert.equal(f.docs.get(accountId).version, 3);
    assert.equal(f.docs.get('accounts').version, 1);
    assert.equal(requests.length, 3);
    assert.equal(new Set(requests).size, 1);
});

test('瀏覽器鎖不可用時，兩分頁本機重讀、雲端交易仍會合併', async () => {
    const f = fixture({ locks: { request: async () => { throw new Error('鎖不可用'); } } });
    const base = await f.local.save(O.emptyRoster(), roster());
    const trashed = O.trashUnit(base, accountId, unitId, 4);
    const noted = tags(base, ['同族']);
    await Promise.all([f.local.save(base, trashed), f.local.save(base, noted)]);
    assert.deepEqual(unit(f.local.read()).tags, ['同族']);
    assert.equal(unit(f.local.read()).state, 'trashed');

    const cloud = f.cloud();
    await cloud.save(O.emptyRoster(), base);
    await Promise.all([cloud.save(base, noted), f.cloud().save(base, trashed)]);
    assert.deepEqual(unit(await cloud.read()), unit(f.local.read()));
});

test('本機內容損毀時保留原始存檔', async () => {
    const f = fixture();
    f.storage.setItem(O.LOCAL_KEY, '{');
    await assert.rejects(f.local.save(O.emptyRoster(), roster()));
    assert.equal(f.storage.getItem(O.LOCAL_KEY), '{');
});

test('同一份本機資料重跑併入，帳號與角色都沿用已存在的 id', () => {
    const local = roster();
    const cloud = O.addUnit(account(), accountId, { id: 'u_cloud', name: '雲端既有角色', now: 4 });
    const merged = O.mergeLocalIntoCloud(local, cloud);
    assert.deepEqual(O.mergeLocalIntoCloud(local, merged), merged);
    assert.deepEqual(merged.accounts.map(({ id }) => id), [accountId]);
    assert.deepEqual(merged.units[accountId].map(({ id }) => id), ['u_cloud', unitId]);
});
