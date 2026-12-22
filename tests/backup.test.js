const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../backup.js');
const slot = require('../fruit-assign/owned-slot.js');
const O = require('../shared/owned.js');

const row = (id, more) => ({ id, name: id, state: 'owned', updatedAt: 1, ...more });
const account = (id, more) => row(id, { gachaNames: [], order: 0, ...more });
const unit = (id, more) => row(id, { cid: null, tags: [], from: null, createdAt: 1, ...more });
const save = (account, units, more) => ({ schema: 2, ownedAccountId: account, units, storageUnits: [], unitFruits: {}, unitObtained: {}, storageUnitFruits: {}, ...more });
const record = (id, more) => ({ id, date: '2026-12-01', event: '活動', account: '大號', pulls: 10, notes: '', ...more });
const KEEP = { gacha: 'keep', owned: 'keep', fruit: 'keep', bond: 'keep' };
const clone = (v) => JSON.parse(JSON.stringify(v));

// 假雲端：set 要等 task 成功才真的寫入；讀完後才能寫，和 Firestore 一樣
function cloud(docs) {
    const store = new Map(Object.entries(docs));
    return {
        store, read: async (key) => store.get(key) ?? null,
        async transact(task) {
            const writes = new Map();
            const result = await task({
                async get(key) { assert.equal(writes.size, 0, '要先讀完才能寫'); return store.get(key) ?? null; },
                set(key, data) { writes.set(key, data); },
            });
            writes.forEach((data, key) => store.set(key, data));
            return result;
        },
    };
}
const full = () => ({
    gacha: { records: [record(1), record(2)], version: 5, lastUpdated: { seconds: 1 } },
    accounts: { accounts: [account('a_1', { gachaNames: ['大號'] })], version: 3, lastUpdated: 9 },
    'units:a_1': { units: [unit('u_1'), unit('u_2')], version: 2, lastUpdated: 9 },
    slots: { slots: [{ id: 'default', name: '大號' }], version: 4 },
    'save:default': { ...save('a_1', ['u_1']), recordName: '大號', version: 7 },
    bond: { settings: {}, roster: [{ id: 'p1' }], accounts: [{ id: 'b1' }], version: 6 },
});
const backupOf = async (c) => B.parseBackup(clone(B.makeBackup(await B.readAll(c.read))));
async function restore(c, backup, modes, now = 100) {
    const seen = B.contents(await B.readAll(c.read, backup));
    return c.transact((tx) => B.applyRestore(tx, { backup, modes: { ...KEEP, ...modes }, seen, now }));
}

test('備份不含寫入次數與時間；資料沒變時全部換成備份不會寫入內容不同的東西', async () => {
    const c = cloud(full());
    const file = B.makeBackup(await B.readAll(c.read), new Date(0));
    assert.equal(file.format, 'ms-toolbox-backup');
    assert.equal(file.formatVersion, 1);
    assert.ok(!/"version"|lastUpdated/.test(JSON.stringify(file.data)));
    const result = await restore(c, B.parseBackup(file), { gacha: 'add', owned: 'add', fruit: 'add' });
    assert.equal(result.changed, 0);
});

test('資料全部不見：補回後內容和備份時一樣，寫入次數接著加', async () => {
    const c = cloud(full());
    const backup = await backupOf(c);
    const before = B.contents(await B.readAll(c.read));
    c.store.clear();
    c.store.set('gacha', { records: [], version: 9 });
    await restore(c, backup, { gacha: 'add', owned: 'add', fruit: 'add', bond: 'replace' });
    const after = B.contents(await B.readAll(c.read));
    assert.deepEqual(after.gacha, before.gacha);
    assert.deepEqual(after.saves, before.saves);
    assert.deepEqual(after.bond, before.bond);
    assert.deepEqual(after.units.a_1.units.map((u) => u.id), ['u_1', 'u_2']);
    assert.deepEqual(after.slots.slots[0], { id: 'default', name: '大號' });
    assert.equal(c.store.get('gacha').version, 10);
    assert.equal(c.store.get('bond').version, 1);
    assert.equal(typeof c.store.get('accounts').lastUpdated, 'number');
});

test('補回缺少的：不動現有內容；同一筆抽卡來的同一隻不會變兩隻；抽卡帳號不會對到兩個', async () => {
    const from = { rid: '1', name: '角色', k: 1 };
    const docs = full();
    docs['units:a_1'].units[0].from = from;
    docs.accounts.accounts.push(account('a_old', { gachaNames: ['大號', '舊號'] }));
    const backup = await backupOf(cloud(docs));
    const c = cloud(full());
    c.store.set('gacha', { records: [record(1, { pulls: 99 })], version: 1 });
    c.store.set('units:a_1', { units: [unit('u_new', { from })], version: 1 });
    await restore(c, backup, { gacha: 'add', owned: 'add' });
    assert.deepEqual(c.store.get('gacha').records.map((r) => [r.id, r.pulls]), [[1, 99], [2, 10]]);
    assert.deepEqual(c.store.get('units:a_1').units.map((u) => u.id), ['u_new', 'u_2']);
    assert.deepEqual(c.store.get('accounts').accounts.map((a) => a.gachaNames), [['大號'], ['舊號']]);
});

test('換成備份：備份沒有的角色與帳號移到垃圾桶，不刪除；寫出的清單「我的角色」讀得懂', async () => {
    const c = cloud(full());
    const backup = await backupOf(c);
    c.store.set('accounts', { accounts: [account('a_1', { name: '改名' }), account('a_2')], version: 8 });
    c.store.set('units:a_1', { units: [unit('u_1', { state: 'trashed' }), unit('u_3')], version: 8 });
    await restore(c, backup, { owned: 'replace' });
    assert.deepEqual(c.store.get('accounts').accounts.map((a) => [a.name, a.state]), [['a_1', 'owned'], ['a_2', 'trashed']]);
    assert.deepEqual(c.store.get('units:a_1').units.map((u) => [u.id, u.state]), [['u_1', 'owned'], ['u_2', 'owned'], ['u_3', 'trashed']]);
    const values = new Map([[O.LOCAL_KEY, JSON.stringify({ accounts: c.store.get('accounts').accounts, units: { a_1: c.store.get('units:a_1').units } })]]);
    assert.doesNotThrow(() => O.createLocalStore({ storage: { getItem: (k) => values.get(k) ?? null }, locks: null }).read());
});

test('只還原果實：用到的角色一起補回並移出垃圾桶；帳號已綁別的存檔就略過並說明', async () => {
    const c = cloud(full());
    const backup = await backupOf(c);
    c.store.delete('save:default');
    c.store.set('units:a_1', { units: [unit('u_1', { state: 'trashed' })], version: 1 });
    await restore(c, backup, { fruit: 'add' });
    assert.deepEqual(c.store.get('save:default').units, ['u_1']);
    assert.deepEqual(c.store.get('units:a_1').units.map((u) => [u.id, u.state]), [['u_1', 'owned'], ['u_2', 'owned']]);

    const other = cloud(full());
    other.store.delete('save:default');
    other.store.set('slots', { slots: [{ id: 'default', name: '' }, { id: 'slot_x', name: '新的' }], version: 1 });
    other.store.set('save:slot_x', { ...save('a_1', ['u_2']), version: 1 });
    const { notes } = await restore(other, backup, { fruit: 'replace' });
    assert.match(notes[0], /「大號」沒有還原.*「新的」/);
    assert.equal(other.store.has('save:default'), false);
    assert.deepEqual(other.store.get('save:slot_x').units, ['u_2']);
});

test('刪掉的果實存檔會回到存檔清單，現有的存檔與名稱不動', async () => {
    const docs = { ...full(), slots: { slots: [{ id: 'default', name: '大號' }, { id: 'slot_b', name: '小號' }], version: 1 },
        'save:slot_b': { characters: ['甲'], fruitAssignments: { 甲: ['將消', null] }, version: 1 } };
    const backup = await backupOf(cloud(docs));
    const c = cloud(full());
    c.store.set('slots', { slots: [{ id: 'default', name: '新名字' }], version: 2 });
    await restore(c, backup, { fruit: 'add' });
    assert.deepEqual(c.store.get('slots').slots, [{ id: 'default', name: '新名字' }, { id: 'slot_b', name: '小號' }]);
    assert.deepEqual(c.store.get('save:slot_b').characters, ['甲']);
    assert.equal(c.store.get('save:default').version, 7, '現有的存檔沒有重寫');
});

test('下載備份後別的裝置又改過：不寫入任何資料', async () => {
    const c = cloud(full());
    const backup = await backupOf(c);
    c.store.set('gacha', { records: [], version: 6 });
    const seen = B.contents(await B.readAll(c.read, backup));
    c.store.set('bond', { ...c.store.get('bond'), accounts: [], version: 7 });
    const before = clone([...c.store]);
    await assert.rejects(c.transact((tx) => B.applyRestore(tx, { backup, modes: { ...KEEP, gacha: 'add' }, seen })), { code: 'changed' });
    assert.deepEqual(clone([...c.store]), before);
});

test('看不懂的檔案一律擋下；持有清單的自動備份可以讀', async () => {
    const file = clone(B.makeBackup(await B.readAll(cloud(full()).read)));
    const broken = (edit) => { const copy = clone(file); edit(copy); return copy; };
    for (const [bad, text] of [
        [[record(1)], /不是工具箱/], [{ accounts: [], roster: [], settings: {} }, /單一工具/], [{ type: 'fruit_assign_all_slots', slots: [] }, /單一工具/],
        [broken((f) => { f.formatVersion = 2; }), /較新的版本/], [broken((f) => { delete f.data; }), /不完整/],
        [broken((f) => { f.data.gacha.records = {}; }), /抽卡紀錄/], [broken((f) => { f.data.units.a_1.units[0].cid = 5; }), /我的角色/],
        [broken((f) => { f.data.saves.default.schema = 3; }), /較新的版本/], [broken((f) => { f.data.saves.default.unitFruits = []; }), /果實分配/],
        [broken((f) => { f.data.bond.roster = null; }), /羈絆場次/],
    ]) assert.throws(() => B.parseBackup(bad), text);
    const owned = B.parseBackup({ accounts: [account('a_1')], units: { a_1: [unit('u_1')] } });
    assert.deepEqual(B.summarize(owned), { gacha: 0, owned: 1, fruit: 0, bond: 0 });
    assert.deepEqual(B.choices(owned, owned, 'gacha'), ['keep'], '備份沒有的工具只能不動');
});

test('果實存檔的檢查和果實分配自己的規則一致', async () => {
    const file = B.makeBackup(await B.readAll(cloud(full()).read));
    const base = save('a_1', ['u_1'], { bankAssignments: ['將消', null] });
    for (const data of [base, { ...base, units: ['u_1', 'u_1'] }, { ...base, ownedAccountId: 'x' }, { ...base, unitObtained: { u_1: ['x'] } },
        { ...base, unitFruits: { u_1: ['將消', null] } }, { ...base, bankAssignments: [1] }, { ...base, fruitCategories: { 類: '將消' } },
        { characters: ['甲'], fruitAssignments: { 甲: ['將消'] } }, { characters: [1] }, { characters: ['甲'], fruitObtained: { 甲: true } }]) {
        const passes = (check) => { try { check(); return true; } catch { return false; } };
        assert.equal(passes(() => B.parseBackup({ ...file, data: { ...file.data, saves: { default: data } } })), passes(() => slot.assertBackup(data)), JSON.stringify(data));
    }
});

// ---- 以下是審查找到的反例 ----
const active = (c, id) => slot.activeAccount({ accounts: c.store.get('accounts').accounts, units: {} }, id);

test('同一隻的編號不同：果實存檔改用現有的編號，不會對不到角色', async () => {
    const from = { rid: '1', name: '角色', k: 1 };
    const docs = full();
    docs['units:a_1'].units[0].from = from;
    docs['save:default'] = { ...save('a_1', ['u_1', 'u_2'], { unitFruits: { u_1: ['將消'] }, unitObtained: { u_1: [true] } }), version: 1 };
    const backup = await backupOf(cloud(docs));
    const c = cloud(full());
    c.store.delete('save:default');
    c.store.set('units:a_1', { units: [unit('u_new', { from })], version: 1 });
    await restore(c, backup, { fruit: 'add' });
    const saved = c.store.get('save:default');
    assert.deepEqual([saved.units, saved.unitFruits, saved.unitObtained], [['u_new', 'u_2'], { u_new: ['將消'] }, { u_new: [true] }]);
    const have = new Set(c.store.get('units:a_1').units.map((u) => u.id));
    assert.ok(saved.units.every((id) => have.has(id)));
});

test('略過的存檔保留原本的綁定：不會有兩個存檔綁同一個帳號', async () => {
    const accounts = { accounts: [account('a_1'), account('a_2')], version: 1 };
    const slots = (...ids) => ({ slots: ids.map((id) => ({ id, name: id })), version: 1 });
    const backup = await backupOf(cloud({ accounts, slots: slots('default', 'slot3'), 'save:default': save('a_2', ['u_9']), 'save:slot3': save('a_1', ['u_1']) }));
    const c = cloud({ accounts, slots: slots('default', 'slot2'), 'save:default': save('a_1', ['u_1']), 'save:slot2': save('a_2', ['u_9']) });
    const { notes } = await restore(c, backup, { fruit: 'replace' });
    const bound = ['default', 'slot2', 'slot3'].map((id) => c.store.get('save:' + id)?.ownedAccountId).filter(Boolean);
    assert.equal(new Set(bound).size, bound.length, bound.join());
    assert.equal(notes.length, 2);
});

test('只換「我的角色」：現有果實存檔用到的帳號與角色不會被移到垃圾桶', async () => {
    const backup = await backupOf(cloud({ accounts: { accounts: [account('a_9')], version: 1 } }));
    const c = cloud(full());
    await restore(c, backup, { owned: 'replace' });
    assert.ok(active(c, 'a_1'));
    const both = await backupOf(cloud({ accounts: full().accounts, 'units:a_1': { units: [unit('u_8')], version: 1 } }));
    await restore(c, both, { owned: 'replace' });
    assert.deepEqual(c.store.get('units:a_1').units.map((u) => [u.id, u.state]), [['u_8', 'owned'], ['u_1', 'owned'], ['u_2', 'trashed']]);
});

test('補回：現有的空存檔若有自己的綁定、名稱或自訂果實就不覆蓋', async () => {
    const backup = await backupOf(cloud(full()));
    for (const more of [{ ownedAccountId: 'a_7' }, { recordName: '我的' }, { fruitCategories: { 自訂: ['新果'] } }]) {
        const c = cloud(full());
        c.store.set('save:default', { ...save('a_1', []), ...more, version: 1 });
        await restore(c, backup, { fruit: 'add' });
        assert.deepEqual(c.store.get('save:default').units, [], JSON.stringify(more));
    }
    const c = cloud(full());
    c.store.set('save:default', { ...save('a_1', []), version: 1 });
    await restore(c, backup, { fruit: 'add' });
    assert.deepEqual(c.store.get('save:default').units, ['u_1']);
});

test('不完整的列先略過並計數；清單裡直接放清單、名稱不是文字就擋下', async () => {
    const file = clone(B.makeBackup(await B.readAll(cloud(full()).read)));
    file.data.gacha.records.push(record(3, { date: '2026-02-31' }), null);
    file.data.bond.accounts.push(null);
    const parsed = B.parseBackup(file);
    assert.deepEqual([parsed.skipped, parsed.gacha.records.length, parsed.bond.accounts.length], [3, 2, 1]);
    const nested = clone(file); nested.data.bond.accounts[0].history = [[1]];
    assert.throws(() => B.parseBackup(nested), /羈絆場次/);
    const name = clone(file); name.data.saves.default.recordName = 5;
    assert.throws(() => B.parseBackup(name), /果實分配/);
});

test('從垃圾桶放回帳號時，不會兩個帳號對到同一個抽卡帳號', async () => {
    const docs = full();
    docs.accounts.accounts = [account('a_1', { gachaNames: ['大號'], state: 'trashed' }), account('a_2', { gachaNames: ['大號'], state: 'trashed' })];
    docs['save:slot2'] = { ...save('a_2', []), recordName: '小號', bankAssignments: ['將消'], version: 1 };
    const backup = await backupOf(cloud({ ...docs, slots: { slots: [{ id: 'default' }, { id: 'slot2' }], version: 1 } }));
    const c = cloud({ accounts: docs.accounts, 'units:a_1': docs['units:a_1'] });
    await restore(c, backup, { fruit: 'add' });
    assert.deepEqual(c.store.get('accounts').accounts.map((a) => [a.state, a.gachaNames.length]), [['owned', 1], ['owned', 0]]);
});

test('備份當時是空的：預設不動，但可以換回空的', async () => {
    const backup = await backupOf(cloud({ gacha: { records: [], version: 1 }, bond: { settings: { staminaPerGame: 9 }, roster: [], accounts: [], version: 1 } }));
    const c = cloud(full());
    const current = B.contents(await B.readAll(c.read));
    assert.deepEqual([B.choices(current, backup, 'gacha'), B.choices(current, backup, 'bond'), B.choices(current, backup, 'fruit')], [['keep', 'replace'], ['keep', 'replace'], ['keep']]);
    await restore(c, backup, { gacha: 'replace', bond: 'replace' });
    assert.deepEqual(c.store.get('gacha').records, []);
    assert.equal(c.store.get('bond').settings.staminaPerGame, 9);
});

test('這台裝置還有沒上傳的修改會列出來（只看目前登入的人）；鍵名和各工具一致', () => {
    const storage = (map) => ({ length: Object.keys(map).length, key: (i) => Object.keys(map)[i], getItem: (key) => map[key] ?? null });
    const map = { 'ms.gacha.unsynced': '1', 'ms.gacha.last_uid': 'me', bond_unsynced_v1: '1', bond_last_uid_v1: 'other', 'ms.fruit.cloud_draft_p_me_default': '{"uid":"me"}' };
    assert.deepEqual(B.unsyncedTools(storage(map), 'me'), ['抽卡統計', '果實分配']);
    assert.deepEqual(B.unsyncedTools(storage({ ...map, 'ms.gacha.unsynced': undefined }), 'other'), ['羈絆場次']);
    const read = (file) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');
    assert.match(read('gacha/storage.js'), /prefix = 'ms\.gacha\.'/);
    assert.match(read('gacha/sync.js'), /lastUid: 'last_uid', unsynced: 'unsynced'/);
    assert.match(read('bond/tab-sync.js'), /lastUid: 'bond_last_uid_v1', unsynced: 'bond_unsynced_v1'/);
    assert.match(read('fruit-assign/drafts.js'), /DRAFT_PREFIX = 'cloud_draft_'/);
    assert.match(read('fruit-assign/storage.js'), /PREFIX = 'ms\.fruit\.'/);
});
