const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../shared/owned.js');

const accountId = O.makeId('a', 'one');
const unitId = O.makeId('u', 'one');
const unit = (data) => data.units[accountId][0];
const account = () => O.addAccount(O.emptyRoster(), { id: accountId, name: '主帳', now: 1 });
const roster = () => O.addUnit(account(), accountId, { id: unitId, name: '角色', now: 2 });
const tags = (data, list) => O.setUnitTags(data, accountId, unitId, list, 3);

test('改名保留角色識別字、註記與垃圾桶狀態，可單獨更新來源欄位', () => {
    let base = O.addGachaUnits(account(), accountId, [
        { id: unitId, name: '舊名', cid: 'c0020', from: { rid: '42', name: '舊名', k: 2 } }
    ], 2);
    base = O.trashAccount(O.trashUnit(tags(base, ['同族']), accountId, unitId, 4), accountId, 5);
    const renamed = O.renameUnit(base, accountId, unitId, { name: ' 新名 ', cid: null, fromName: ' 新名 ', now: 6 });
    const updated = O.renameUnit(renamed, accountId, unitId, { name: '新名', cid: 'c0040', fromK: 7, now: 8 });
    assert.deepEqual(unit(base), {
        id: unitId, name: '舊名', cid: 'c0020', tags: ['同族'], state: 'trashed',
        from: { rid: '42', name: '舊名', k: 2 }, createdAt: 2, updatedAt: 4
    });
    assert.deepEqual(unit(renamed), {
        ...unit(base), name: '新名', cid: null, from: { rid: '42', name: '新名', k: 2 }, updatedAt: 6
    });
    assert.deepEqual(unit(updated), {
        ...unit(renamed), cid: 'c0040', from: { rid: '42', name: '新名', k: 7 }, updatedAt: 8
    });
});

test('無抽卡來源的角色可改名，拒絕無效名稱、名冊編號與抽卡來源', () => {
    const base = roster();
    assert.equal(unit(O.renameUnit(base, accountId, unitId, { name: '新名', cid: null, now: 3 })).from, null);
    assert.throws(() => O.renameUnit(base, accountId, unitId, { name: ' ', cid: null, now: 3 }), /名稱/);
    assert.throws(() => O.renameUnit(base, accountId, unitId, { name: '新名', cid: '無效', now: 3 }), /名冊編號/);
    assert.throws(() => O.renameUnit(base, accountId, unitId, { name: '新名', cid: null, fromK: 1, now: 3 }), /抽卡來源/);
});

function fixture({ locks } = {}) {
    const values = new Map();
    const namespaces = new Map();
    const docsFor = (uid) => {
        if (!namespaces.has(uid)) namespaces.set(uid, new Map());
        return namespaces.get(uid);
    };
    const calls = [];
    const storage = {
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: (key) => values.delete(key),
        get length() { return values.size; },
        key: (index) => [...values.keys()][index] ?? null
    };
    const local = O.createLocalStore({ storage, locks });
    let tail = Promise.resolve();
    const transact = (uid, work) => {
        const docs = docsFor(uid);
        const operation = tail.then(async () => {
            const pending = new Map();
            const reads = new Set();
            const result = await work({
                async get(key) {
                    assert.equal(pending.size, 0, '讀取必須先於所有寫入');
                    reads.add(key);
                    return structuredClone(docs.get(key) ?? null);
                },
                set(key, value) {
                    assert.ok(reads.has(key), '寫入前必須已讀取同一份文件');
                    pending.set(key, structuredClone(value));
                }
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
    const cloud = (backup = (data) => calls.push(['備份', data]), options = {}) => {
        const uid = options.uid ?? 'first';
        return O.createCloudStore({
            localStore: local, storage, key: JSON.stringify(['app', uid]), uid, locks,
            transact: (work) => transact(uid, work), backup, now: () => 5, ...options
        });
    };
    return { storage, local, cloud, docs: docsFor('first'), docsFor, calls, transact: (work) => transact('first', work) };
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

test('備份失敗時不新增雲端資料；同一份資料可重試匯入', async () => {
    const f = fixture();
    const remote = O.addAccount(O.emptyRoster(), { id: 'a_other', name: '雲端帳號', now: 1 });
    await f.cloud().save(O.emptyRoster(), remote);
    await f.local.save(O.emptyRoster(), roster());
    await assert.rejects(f.cloud(() => { throw new Error('備份失敗'); }).importLocal(), /備份失敗/);
    assert.deepEqual(await f.cloud().read(), remote);
    assert.deepEqual(await f.cloud().importLocal(), O.mergeLocalIntoCloud(roster(), remote));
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


const markerKey = (uid) => O.LOCAL_KEY + '.imported.' + JSON.stringify(['app', uid]);
const historyKey = O.LOCAL_KEY + '.importedUids';

test('無基準的同 id 列採用較新值，同時間採雲端，保留相同欄位', () => {
    const local = O.renameAccount(tags(roster(), ['本機']), accountId, '本機名稱', 3);
    const cloud = O.renameAccount(tags(roster(), ['雲端']), accountId, '雲端名稱', 3);
    assert.deepEqual(O.mergeLocalIntoCloud(local, cloud), cloud);

    const newer = O.renameAccount(O.trashUnit(local, accountId, unitId, 4), accountId, '新名稱', 4);
    assert.deepEqual(O.mergeLocalIntoCloud(newer, cloud), newer);
    assert.deepEqual(O.mergeLocalIntoCloud(cloud, newer), newer);
    assert.equal(unit(O.mergeLocalIntoCloud(newer, cloud)).createdAt, 2);
});

test('缺少或損毀匯入記號時保留較新的雲端欄位', async () => {
    for (const badMarker of [null, '{', '{}']) {
        const f = fixture();
        const local = await f.local.save(O.emptyRoster(), roster());
        const cloud = f.cloud();
        await cloud.importLocal();
        const edited = await cloud.save(local, O.renameAccount(tags(local, ['雲端']), accountId, '新名稱', 5));
        if (badMarker === null) f.storage.removeItem(markerKey('first'));
        else f.storage.setItem(markerKey('first'), badMarker);
        f.calls.length = 0;
        assert.deepEqual(await f.cloud().importLocal(), edited);
        assert.deepEqual(f.calls, []);
    }
});

test('匯入記號寫入失敗仍回傳已提交的資料，帳號紀錄獨立保存', async () => {
    const f = fixture();
    const local = await f.local.save(O.emptyRoster(), roster());
    const set = f.storage.setItem;
    f.storage.setItem = (key, value) => {
        if (key === markerKey('first')) throw new Error('儲存額度不足');
        set(key, value);
    };
    assert.deepEqual(await f.cloud().importLocal(), local);
    assert.deepEqual(await f.cloud().read(), local);
    assert.equal(f.storage.getItem(markerKey('first')), null);
    assert.deepEqual(JSON.parse(f.storage.getItem(historyKey)), ['first']);
    assert.equal(f.local.hasImported(), true);
});

test('跨 uid 先詢問，拒絕只讀且再次登入仍詢問，同意後才記錄', async () => {
    const f = fixture();
    await f.local.save(O.emptyRoster(), roster());
    const prompts = [];
    const confirmImport = async (info) => {
        prompts.push(info);
        return prompts.length === 2;
    };
    await f.cloud(undefined, { confirmImport }).importLocal();
    assert.deepEqual(prompts, []);
    const second = () => f.cloud(undefined, { uid: 'second', confirmImport });
    const remote = O.addAccount(O.emptyRoster(), { id: 'a_cloud', name: '第二個雲端帳號', now: 1 });
    await second().save(O.emptyRoster(), remote);
    f.calls.length = 0;
    assert.deepEqual(await second().importLocal(), remote);
    assert.deepEqual(f.calls, []);
    assert.deepEqual(JSON.parse(f.storage.getItem(historyKey)), ['first']);
    assert.equal(f.storage.getItem(markerKey('second')), null);
    const merged = O.mergeLocalIntoCloud(roster(), remote);
    assert.deepEqual(await second().importLocal(), merged);
    assert.deepEqual(await second().importLocal(), merged);
    assert.deepEqual(prompts, Array(2).fill({ uid: 'second', importedUids: ['first'] }));
    assert.deepEqual(JSON.parse(f.storage.getItem(historyKey)), ['first', 'second']);
});

test('舊版匯入記號可辨識曾併入過的 uid，未提供確認時只讀', async () => {
    const f = fixture();
    await f.local.save(O.emptyRoster(), roster());
    f.storage.setItem(markerKey('legacy'), JSON.stringify(roster()));
    assert.equal(f.local.hasImported(), true);
    const second = f.cloud(undefined, { uid: 'second' });
    assert.deepEqual(await second.importLocal(), O.emptyRoster());
    assert.equal(f.storage.getItem(markerKey('second')), null);
});

test('本機 JSON 或結構損毀時仍可登入讀雲端，保留原字串', async () => {
    const f = fixture();
    const notifications = [];
    const cloud = f.cloud(undefined, { onInvalidLocal: () => notifications.push('本機格式錯誤') });
    const remote = await cloud.save(O.emptyRoster(), roster());
    f.calls.length = 0;
    for (const raw of ['{', '{"accounts":[]}']) {
        f.storage.setItem(O.LOCAL_KEY, raw);
        assert.deepEqual(await cloud.importLocal(), remote);
        assert.equal(f.storage.getItem(O.LOCAL_KEY), raw);
    }
    assert.deepEqual(notifications, ['本機格式錯誤', '本機格式錯誤']);
    assert.equal(f.local.hasImported(), false);
    assert.deepEqual(f.calls, []);
});

test('重置前備份原字串，備份失敗時保留資料，也不刪除已修好的清單', async () => {
    const f = fixture();
    const damaged = '{ 原始字串';
    f.storage.setItem(O.LOCAL_KEY, damaged);
    await assert.rejects(f.local.resetCorrupt(() => { throw new Error('下載失敗'); }), /下載失敗/);
    assert.equal(f.storage.getItem(O.LOCAL_KEY), damaged);
    const backups = [];
    await f.local.resetCorrupt((raw) => {
        assert.equal(f.storage.getItem(O.LOCAL_KEY), damaged);
        backups.push(raw);
    });
    assert.deepEqual(backups, [damaged]);
    assert.equal(f.storage.getItem(O.LOCAL_KEY), null);
    f.storage.setItem(O.LOCAL_KEY, damaged);
    await f.local.resetCorrupt(() => f.storage.setItem(O.LOCAL_KEY, JSON.stringify(roster())));
    await f.local.resetCorrupt(() => assert.fail('有效資料不需要重置'));
    assert.deepEqual(f.local.read(), roster());
});

test('雲端儲存與匯入都先讀未列在 accounts 的角色文件，並保留其中既有角色', async () => {
    for (const mode of ['save', 'import']) {
        const f = fixture();
        const cloud = f.cloud();
        const local = roster();
        const remote = O.addUnit(account(), accountId, { id: 'u_cloud', name: '雲端既有角色', now: 4 });
        f.docs.set(accountId, { units: remote.units[accountId], version: 7 });
        const merged = mode === 'save'
            ? await cloud.save(O.emptyRoster(), local)
            : await f.local.save(O.emptyRoster(), local).then(() => cloud.importLocal());
        assert.deepEqual(merged.units[accountId], [...remote.units[accountId], unit(local)]);
        assert.equal(f.docs.get(accountId).version, 8);
        assert.deepEqual(await cloud.read(), merged);
    }
});

test('匯入先等同一把本機鎖，讀取剛提交的本機修改', async () => {
    const tails = new Map();
    const names = [];
    const locks = {
        request(name, task) {
            names.push(name);
            const result = (tails.get(name) || Promise.resolve()).then(task);
            tails.set(name, result.catch(() => {}));
            return result;
        }
    };
    const f = fixture({ locks });
    const base = await f.local.save(O.emptyRoster(), roster());
    let unlock;
    const hold = locks.request(O.LOCAL_KEY, () => new Promise((resolve) => { unlock = resolve; }));
    await Promise.resolve();
    const save = f.local.save(base, tags(base, ['登入前剛存']));
    const importRun = f.cloud().importLocal();
    assert.deepEqual(names, Array(4).fill(O.LOCAL_KEY));
    unlock();
    await hold;
    assert.deepEqual(await importRun, await save);
    assert.equal(names.at(-1), O.LOCAL_KEY + '.cloud.' + JSON.stringify(['app', 'first']));
});

test('兩個 uid 同時首次登入時，後取得本機鎖的 uid 仍須確認', async () => {
    const tails = new Map();
    const locks = {
        request(name, task) {
            const result = (tails.get(name) || Promise.resolve()).then(task);
            tails.set(name, result.catch(() => {}));
            return result;
        }
    };
    const f = fixture({ locks });
    await f.local.save(O.emptyRoster(), roster());
    const prompts = [];
    const second = f.cloud(undefined, { uid: 'second', confirmImport: async (info) => {
        prompts.push(info);
        return false;
    } });
    assert.deepEqual(await Promise.all([f.cloud().importLocal(), second.importLocal()]), [roster(), O.emptyRoster()]);
    assert.deepEqual(prompts, [{ uid: 'second', importedUids: ['first'] }]);
});

test('只留在基準的帳號與角色不會復活', () => {
    const base = O.addAccount(roster(), { id: 'a_old', name: '基準帳號', now: 1 });
    assert.deepEqual(O.mergeRoster(base, account(), account()), account());
    assert.deepEqual(O.mergeRoster(base, O.emptyRoster(), O.emptyRoster()), O.emptyRoster());
});

test('雲端沒有帳號時匯入不下載空備份', async () => {
    const f = fixture();
    await f.local.save(O.emptyRoster(), roster());
    assert.deepEqual(await f.cloud(() => assert.fail('不應下載空備份')).importLocal(), roster());
    assert.deepEqual(f.calls, [['寫入', 'accounts'], ['寫入', accountId]]);
});

test('未登入新增後重新建立本機 store，帳號和角色仍可讀取', async () => {
    const f = fixture();
    await f.local.save(O.emptyRoster(), roster());
    assert.deepEqual(O.createLocalStore({ storage: f.storage }).read(), roster());
});

test('本機更新在鎖內重新讀取清單', async () => {
    const values = new Map();
    const storage = { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
    const store = O.createLocalStore({ storage });
    await Promise.all([
        store.update((data) => O.addAccount(data, { id: 'a_one', name: '主帳', now: 1 })),
        store.update((data) => O.addAccount(data, { id: 'a_two', name: '副帳', now: 2 }))
    ]);
    assert.deepEqual(store.read().accounts.map(({ id }) => id), ['a_one', 'a_two']);
});

test('本機併入雲端時，同一抽卡來源保留既有雲端角色', () => {
    const from = { rid: '10', name: '角色', k: 1 };
    const cloud = roster();
    cloud.units[accountId][0] = { ...unit(cloud), from, state: 'trashed' };
    let local = O.addAccount(O.emptyRoster(), { id: 'a_other', name: '副帳', now: 3 });
    local = O.addUnit(local, 'a_other', { id: 'u_other', name: '角色', now: 4 });
    local.units.a_other[0].from = from;
    local.units.a_other[0].tags = ['同族'];
    const merged = O.mergeLocalIntoCloud(local, cloud);
    assert.deepEqual(Object.values(merged.units).flat(), [{ ...unit(cloud), tags: ['同族'], updatedAt: 4 }]);
});

test('雲端交易序列化兩個分頁的新帳號與角色，讀取文件後才寫入', async () => {
    const { cloud, docs } = fixture();
    const add = (id) => cloud().update((data) => {
        const from = { rid: '10', name: '角色', k: 1 };
        if (Object.values(data.units).flat().some((unit) => unit.from?.rid === '10')) return data;
        const next = O.addAccount(data, { id, name: '主帳', now: 1 });
        return O.addGachaUnits(next, id, [{ id: 'u_one', name: from.name, cid: null, from }], 2);
    });
    await Promise.all([add('a_one'), add('a_two')]);
    assert.deepEqual(docs.get('accounts').accounts.map(({ id }) => id), ['a_one']);
    assert.deepEqual(docs.get('a_one').units.map(({ from }) => from), [{ rid: '10', name: '角色', k: 1 }]);
    assert.equal(docs.get('a_one').version, 1);
});

test('本機同來源角色手動進垃圾桶，後續匯入套用一次', () => {
    const from = { rid: '10', name: '角色', k: 1 };
    const cloud = O.addGachaUnits(account(), accountId, [{ id: unitId, name: from.name, cid: null, from }], 2);
    const local = O.addGachaUnits(account(), accountId, [{ id: 'u_other', name: from.name, cid: null, from }], 3);
    const deleted = O.trashUnit(local, accountId, 'u_other', 4);
    const merged = O.mergeLocalIntoCloud(deleted, cloud, local);
    assert.equal(unit(merged).state, 'trashed');
    const restored = O.restoreUnit(merged, accountId, unitId, 5);
    assert.deepEqual(O.mergeLocalIntoCloud(deleted, restored, deleted), restored);
});

test('登入匯入時，同來源已全在雲端的本機帳號移入垃圾桶，抽卡對應併到雲端', async () => {
    const f = fixture();
    const from = { rid: '10', name: '角色', k: 1 };
    const cloud = O.addGachaUnits(account(), accountId, [{ id: unitId, name: from.name, cid: null, from }], 2);
    cloud.accounts[0].gachaNames = ['主帳', '舊名'];
    let local = O.addAccount(O.emptyRoster(), { id: 'a_local', name: '本機持有帳號', now: 3 });
    local.accounts[0].gachaNames = ['主帳', '本機別名'];
    local = O.addGachaUnits(local, 'a_local', [{ id: 'u_local', name: from.name, cid: null, from }], 4);
    await f.cloud().save(O.emptyRoster(), cloud);
    await f.local.save(O.emptyRoster(), local);
    const merged = await f.cloud().importLocal();
    assert.deepEqual(merged.accounts.map(({ id, state, gachaNames }) => [id, state, gachaNames]), [
        [accountId, 'owned', ['主帳', '舊名', '本機別名']],
        ['a_local', 'trashed', ['主帳', '本機別名']]
    ]);
    assert.deepEqual(merged.units, cloud.units);
    assert.deepEqual(await f.cloud().importLocal(), merged);

    const withManual = O.addUnit(local, 'a_local', { id: 'u_manual', name: '手動角色', now: 6 });
    const partial = O.mergeLocalIntoCloud(withManual, cloud);
    assert.equal(partial.accounts.find(({ id }) => id === 'a_local').state, 'owned');
    assert.deepEqual(partial.units.a_local.map(({ id }) => id), ['u_manual']);
    assert.deepEqual(partial.accounts[0].gachaNames, ['主帳', '舊名']);
});


test('同一本機帳號的來源分散時，抽卡對應依重複數及順序選擇雲端帳號', () => {
    const second = 'a_second';
    const localId = 'a_local';
    let local = O.addAccount(O.emptyRoster(), { id: localId, name: '本機', now: 3 });
    let cloud = O.addAccount(account(), { id: second, name: '雲端副帳', now: 2 });
    local.accounts[0].gachaNames = ['抽卡帳號'];
    for (const index of [1, 2, 3]) {
        const from = { rid: '10', name: '角色', k: index };
        local = O.addGachaUnits(local, localId, [{ id: 'u_local' + index, name: from.name, cid: null, from }], 3);
        cloud = O.addGachaUnits(cloud, index === 1 ? accountId : second, [
            { id: 'u_cloud' + index, name: from.name, cid: null, from }
        ], 3);
    }
    const merged = O.mergeLocalIntoCloud(local, cloud);
    assert.deepEqual(merged.accounts.find(({ id }) => id === second).gachaNames, ['抽卡帳號']);
    assert.deepEqual(merged.accounts.find(({ id }) => id === accountId).gachaNames, []);
    assert.equal(merged.accounts.find(({ id }) => id === localId).state, 'trashed');
    assert.deepEqual(merged.units, cloud.units);
    assert.deepEqual(O.mergeLocalIntoCloud(local, merged, local), merged);
});

test('三方合併：這版不認得的欄位，本機的修改也會留下', () => {
    const base = roster(), change = (fn) => { const d = structuredClone(base); fn(unit(d)); return d; };
    base.units[accountId][0].level = 1;
    const local = change((u) => { u.level = 99; }), remote = change((u) => { u.tags = ['同族']; });
    const merged = unit(O.mergeRoster(base, local, remote));
    assert.equal(merged.level, 99);
    assert.deepEqual(merged.tags, ['同族']);
    const removed = unit(O.mergeRoster(base, change((u) => { delete u.level; }), remote));
    assert.ok(!Object.hasOwn(removed, 'level'));
});

// ---- firestoreTransact：三個工具共用的雲端交易包裝 ----
test('持有清單的雲端路徑和共用路徑表一致', () => {
    const { PATHS } = require('../shared/shared.js');
    assert.deepEqual(O.cloudPath('app', 'u1', 'accounts'), PATHS.ownedAccounts('app', 'u1'));
    assert.deepEqual(O.cloudPath('app', 'u1', 'a_1'), PATHS.ownedUnits('app', 'u1', 'a_1'));
});

function fakeFirestore({ check = () => {}, before } = {}) {
    const log = [];
    const transact = O.firestoreTransact({
        db: 'db', appId: 'app', uid: 'u1', check, before,
        doc: (db, ...path) => path.join('/'),
        async runTransaction(db, work) {
            const writes = [];
            const result = await work({
                async get(ref) { log.push('讀 ' + ref.split('/').pop()); return { exists: () => ref.endsWith('owned_accounts'), data: () => ({ accounts: [] }) }; },
                set(ref) { writes.push(ref.split('/').pop()); },
            });
            log.push('提交 ' + writes.join('、'));
            return result;
        },
    });
    return { transact, log };
}

test('firestoreTransact：沒有的文件回傳 null；附加的寫入排在清單後、一起提交', async () => {
    const f = fakeFirestore({ before: async (tx) => { await tx.get('x/gacha_records'); return () => tx.set('x/gacha_records'); } });
    const result = await f.transact(async (tx) => {
        const got = [await tx.get('accounts'), await tx.get('a_1')];
        tx.set('a_1', {});
        return got;
    });
    assert.deepEqual(result, [{ accounts: [] }, null]);
    assert.deepEqual(f.log, ['讀 gacha_records', '讀 owned_accounts', '讀 owned_units_a_1', '提交 owned_units_a_1、gacha_records']);
});

test('firestoreTransact：每一步都確認登入者，中途換帳號就不提交', async () => {
    for (let stop = 1; stop <= 4; stop++) {
        let calls = 0;
        const f = fakeFirestore({ check() { calls += 1; if (calls === stop) throw new Error('登入狀態已變更'); } });
        await assert.rejects(f.transact(async (tx) => { await tx.get('accounts'); tx.set('accounts', {}); }), /登入狀態已變更/);
        assert.ok(!f.log.some((line) => line.startsWith('提交')), `第 ${stop} 次檢查`);
    }
});

test('排序值大得不正常時，新增帳號會重新編號，清單照樣讀得出來', async () => {
    const f = fixture();
    const big = { ...account(), accounts: [{ ...account().accounts[0], order: Number.MAX_SAFE_INTEGER }] };
    f.docs.set('accounts', { accounts: big.accounts, version: 1 });
    const cloud = f.cloud();
    await cloud.update((data) => O.addAccount(data, { id: 'a_two', name: '第二個', now: 5 }));
    assert.deepEqual((await cloud.read()).accounts.map(({ id, order }) => [id, order]), [[accountId, 0], ['a_two', 1]]);
});

test('以前存進去的排序值或來源序號超出範圍：照樣讀得到，下次儲存改好', async () => {
    const f = fixture();
    const bad = JSON.parse(JSON.stringify(roster()));
    bad.accounts[0].order = 2 ** 53;
    unit(bad).from = { rid: '1', name: '角色', k: 2 ** 53 };
    f.docs.set('accounts', { accounts: bad.accounts, version: 1 });
    f.docs.set(accountId, { units: bad.units[accountId], version: 1 });
    f.storage.setItem(O.LOCAL_KEY, JSON.stringify(bad));
    for (const store of [f.cloud(), f.local]) {
        assert.equal((await store.read()).accounts.length, 1);
        const saved = await store.update((data) => O.addAccount(data, { id: 'a_two', name: '第二個', now: 5 }));
        assert.ok(saved.accounts.every(({ order }) => Number.isSafeInteger(order)));
        assert.deepEqual(await store.read(), saved);
    }
});

test('識別字太長的帳號不會讓整份雲端清單讀不出來，也不會再存進新的', async () => {
    const f = fixture();
    const long = 'a_' + 'x'.repeat(1600);
    const row = { ...account().accounts[0], id: long };
    f.docs.set('accounts', { accounts: [...roster().accounts, row], version: 1 });
    f.docs.set(accountId, { units: roster().units[accountId], version: 1 });
    const strict = f.cloud(undefined, { transact: (work) => f.transact((tx) => work({ set: tx.set, get: (key) => {
        if (key.length > 1488) throw new Error('文件名稱太長');
        return tx.get(key);
    } })) });
    assert.equal((await strict.read()).units[accountId].length, 1);
    f.docs.set('accounts', { accounts: roster().accounts, version: 1 });
    await assert.rejects(f.cloud().update((data) => ({ ...data, accounts: [...data.accounts, row] })), /識別字太長/);
    assert.equal(f.docs.get('accounts').accounts.length, 1);
});

test('寫入前先檢查：存進去會讀不出來的清單不儲存', async () => {
    const f = fixture();
    await f.local.save(O.emptyRoster(), roster());
    const broken = (data) => ({ ...data, accounts: data.accounts.map((row) => ({ ...row, order: 1.5 })) });
    await assert.rejects(async () => f.local.update(broken), /沒有儲存/);
    await assert.rejects(f.cloud().update(() => broken(roster())), /沒有儲存/);
    assert.deepEqual(f.local.read(), roster());
});

test('雲端不收本機清單時照常使用雲端清單，本機清單留著並通知；網路錯誤仍然回報', async () => {
    const f = fixture();
    await f.local.save(O.emptyRoster(), roster());
    let failed = 0;
    const refused = (code) => f.cloud(undefined, { onImportFailed: () => { failed++; }, transact: (work) => f.transact(async (tx) => {
        let wrote = false;
        const result = await work({ get: tx.get, set: () => { wrote = true; } });
        if (wrote) throw Object.assign(new Error('雲端拒絕'), { code });
        return result;
    }) });
    assert.deepEqual(await refused('invalid-argument').importLocal(), O.emptyRoster());
    assert.equal(failed, 1);
    assert.deepEqual(f.local.read(), roster());
    await assert.rejects(refused('unavailable').importLocal(), /雲端拒絕/);
    assert.equal(failed, 1);
});
