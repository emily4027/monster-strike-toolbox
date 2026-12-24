// 僅使用本機 Firestore 模擬器，執行前會重設專用的 demo-ms-rules。
// 設定 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 後執行 node --test --test-force-exit tests/firestore-rules.test.js
const { describe, test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { PATHS } = require('../shared/shared.js');

const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) {
    test('Firestore 規則', { skip: '未設定 FIRESTORE_EMULATOR_HOST，略過本機模擬器測試' }, () => {});
    return;
}
assert.match(host, /^(127\.0\.0\.1|localhost):[1-9]\d{0,4}$/, '只接受本機模擬器');
// Firebase 的 Node 版走 gRPC，在 Node 26 連不上模擬器；改用同套件的網頁版連線。
const Module = require('node:module');
const resolveFilename = Module._resolveFilename;
const webSdk = require('node:path').join(__dirname, '../node_modules/@firebase/firestore/dist/index.cjs.js');
Module._resolveFilename = function (request, ...rest) {
    return request === '@firebase/firestore' ? webSdk : resolveFilename.call(this, request, ...rest);
};
const { initializeTestEnvironment, assertFails } = require('@firebase/rules-unit-testing');
const { setLogLevel, serverTimestamp } = require('firebase/firestore');
const now = new Date('2026-01-01T00:00:00Z');
const uid = 'player';
const admin = 'editor';
const me = 'artifacts/default-app-id/users/player';

describe('Firestore 規則', () => {
    let env, db, editor, guest, other;

    before(async () => {
        setLogLevel('silent');
        env = await initializeTestEnvironment({
            projectId: 'demo-ms-rules',
            firestore: {
                host: '127.0.0.1', port: Number(host.split(':')[1]),
                rules: readFileSync(require.resolve('../firestore.rules'), 'utf8')
            }
        });
        db = env.authenticatedContext(uid).firestore();
        editor = env.authenticatedContext(admin).firestore();
        guest = env.unauthenticatedContext().firestore();
        other = env.authenticatedContext('another').firestore();
    });
    beforeEach(async () => {
        await env.clearFirestore();
        await seed('admins/' + admin, {});
    });
    after(async () => env?.cleanup());

    const seed = (path, data) => env.withSecurityRulesDisabled((ctx) => ctx.firestore().doc(path).set(data));
    const put = (path, data) => db.doc(path).set(data);
    const commit = (docs) => {
        const batch = db.batch();
        for (const [path, data] of Object.entries(docs)) batch.set(db.doc(path), data);
        return batch.commit();
    };

    const accounts = me + '/owned_data/owned_accounts';
    const slots = me + '/fruit_data/fruit_slots';
    const fruit = me + '/fruit_data/fruit_assign';
    const gacha = me + '/data/gacha_records';
    const ids = ['a_' + 'a'.repeat(32), 'a_12345678-1234-4111-8000-123456789abc', 'a_12345678-1234-4111-8000-123456789abc_31'];
    const shard = (id) => PATHS.ownedUnits(null, uid, id).join('/');
    const save = (slot) => PATHS.fruitSave(null, uid, slot).join('/');
    const account = (id, order) => ({ id, name: '測試', order, state: 'owned', updatedAt: 1, gachaNames: [] });
    const slot = (id) => ({ id, name: '測試' });
    const legacy = {
        characters: ['角色'], storageCharacters: [], fruitAssignments: { 角色: [null, '果實'] },
        storageAssignments: {}, fruitObtained: { 角色: [false, true] }, fruitInventory: {},
        bankAssignments: Array(7).fill(''), fruitCategories: { 分類: ['果實'] }, recordName: '舊檔',
        gachaImports: [{ rid: '1', name: '角色', linked: [], trashed: 0 }], gachaAccount: '測試'
    };
    const modern = {
        schema: 2, ownedAccountId: ids[2], units: ['u_1'], storageUnits: [],
        unitFruits: { u_1: [null, '果實'] }, unitObtained: { u_1: [null, true] }, storageUnitFruits: {}
    };
    const slotIds = ['default', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot12', 'slot_1730000000000', 'slot_1730000000001_ab1z'];
    const documents = {
        [gacha]: { records: [{ id: 1, date: '2026-01-01', event: '活動', account: '測試', pulls: 10, notes: '角色', tag: 'free' }] },
        [me + '/bond_data/bond_tracker']: { settings: { staminaPerGame: 50 }, roster: [], accounts: [{ id: 'b', name: '測試', level: 1, bonds: [], history: [] }] },
        [accounts]: { accounts: ids.map(account) },
        [shard(ids[0])]: { units: [{ id: 'u_1', name: '角色', state: 'owned', cid: null, tags: [], from: null, createdAt: 1, updatedAt: 1 }] },
        [slots]: { slots: slotIds.map(slot) },
        [fruit]: legacy,
        [save('slot2')]: modern
    };

    for (const [path, data] of Object.entries(documents)) {
        test('本人新增、讀取、更新 ' + path.split('/').slice(-2).join('/'), async () => {
            const ref = db.doc(path);
            assert.equal((await ref.get()).exists, false);
            const lastUpdated = path.includes('/owned_data/') ? now.getTime() : now;
            await ref.set({ ...data, version: 1, lastUpdated });
            assert.equal((await ref.get()).data().version, 1);
            await ref.update({ version: 2 });
            assert.equal((await ref.get()).data().version, 2);
            await assertFails(ref.update({ extra: true }));
            await assertFails(ref.update({ version: '2' }));
            await assertFails(ref.update({ lastUpdated: '今天' }));
            if (path !== save('slot2')) await assertFails(ref.delete());
        });
    }

    test('舊版資料可讀，保留既有欄位合併存檔', async () => {
        await put(gacha, { records: [] });
        await put(me + '/bond_data/bond_tracker', { accounts: [] });
        await put(slots, { slots: [{ id: 'default' }] });
        await put(fruit, { ownedMigrationDeferred: true, version: 1, lastUpdated: now });
        await seed(gacha, { records: [], oldField: 1 });
        const ref = db.doc(gacha);
        await ref.set({ version: 1 }, { merge: true });
        assert.equal((await ref.get()).data().oldField, 1);
        await assertFails(ref.update({ oldField: 2 }));
        await put(fruit, legacy);
        await db.doc(fruit).update({ ownedMigrationDeferred: true });
        await db.doc(fruit).update({ ...modern, ownedMigrationDeferred: false });
        await seed(fruit, { recordName: 123 });
        assert.equal((await db.doc(fruit).get()).data().recordName, 123);
    });

    test('舊編號、時間戳與另存的果實存檔可讀寫，只有非預設存檔可刪除', async () => {
        for (const id of slotIds.slice(1)) {
            await put(save(id), legacy);
            assert.ok((await db.doc(save(id)).get()).exists);
            await db.doc(save(id)).delete();
        }
        await assertFails(db.doc(fruit).delete());
    });

    test('清單可以很長、可以增減，也容得下舊格式的編號', async () => {
        const rows = Array.from({ length: 1000 }, (_, i) => account('a_' + i, i));
        await put(accounts, { accounts: rows, version: 1 });
        await put(accounts, { accounts: rows.slice(1).toReversed(), version: 2 });
        await put(accounts, { accounts: [account('舊編號', 0), { name: '沒有編號' }] });
        await put(slots, { slots: Array.from({ length: 1000 }, (_, i) => slot('slot_' + i)) });
        await put(slots, { slots: [slot('old id'), slot(5)] });
        await put(shard('a_new'), { units: [] });
        await put(save('slot_1730000000000_ab1z'), modern);
    });

    test('清空後的空清單、空物件與缺欄位的舊資料可以存', async () => {
        await put(gacha, { records: [] });
        await put(accounts, { accounts: [] });
        await put(slots, { slots: [] });
        await put(shard(ids[0]), { units: [] });
        await put(me + '/bond_data/bond_tracker', { settings: {}, roster: [], accounts: [] });
        await put(me + '/bond_data/bond_tracker', { roster: [] });
        await put(fruit, { characters: [], fruitAssignments: {}, bankAssignments: [], fruitCategories: {}, recordName: '' });
        await put(save('slot1'), { units: [], unitFruits: {} });
    });

    test('果實升級存檔產生的長帳號編號可以新增、讀取和更新', async () => {
        // 格式同 fruit-assign/owned-migrate.js 的 manualId：每個字轉十六進位，用 - 相連
        for (const name of ['', '我的第二個帳號', '名'.repeat(200)]) {
            const text = JSON.stringify(['["default-app-id","' + 'u'.repeat(28) + '"]', 'slot_1730000000000_ab1z', name]);
            const id = 'a_migration_' + Array.from(text, (char) => char.codePointAt(0).toString(16)).join('-');
            assert.ok(id.length > 200);
            await commit({
                [accounts]: { accounts: [account(id, 0)], version: 1, lastUpdated: 1 },
                [shard(id)]: { units: [], version: 1, lastUpdated: 1 },
                [save('slot_1730000000000_ab1z')]: { ...modern, ownedAccountId: id }
            });
            assert.ok((await db.doc(shard(id)).get()).exists);
            await db.doc(shard(id)).update({ version: 2 });
        }
    });

    test('整份還原同時寫入持有清單、角色、果實與抽卡紀錄', async () => {
        await commit({ ...documents, [save(slotIds.at(-1))]: { ...modern, ...legacy, version: 1, lastUpdated: now } });
        for (const path of Object.keys(documents)) assert.ok((await db.doc(path).get()).exists);
    });

    test('個人資料只開放本人指定文件，不開放集合查詢', async () => {
        for (const [path, data] of Object.entries(documents)) {
            await seed(path, data);
            for (const client of [guest, other, editor]) {
                const ref = client.doc(path);
                await assertFails(ref.get());
                await assertFails(ref.set(data));
                await assertFails(ref.delete());
            }
            await assertFails(db.doc(path).parent.get());
        }
    });

    test('限定應用程式、集合、文件與層級', async () => {
        for (const path of [gacha.replace('default-app-id', 'other'), me, me + '/other/gacha_records',
            me + '/data/other', gacha + '/more/data', me + '/bond_data/other', me + '/owned_data/other',
            shard('a'.repeat(1401)), shard('a b'), save('a'.repeat(81)), save('存檔'), me + '/fruit_data/other']) {
            await assertFails(db.doc(path).get());
            await assertFails(put(path, { records: [] }));
        }
    });

    test('僅限指定的應用程式寫入紀錄', async () => {
        await assertFails(put(gacha.replace('default-app-id', 'other'), { records: [] }));
    });

    test('清單筆數、字串長度與欄位型別', async () => {
        const over = (max) => Array(max + 1).fill(null);
        for (const [path, data] of [
            [gacha, { records: over(20000) }], [gacha, { records: {} }],
            [gacha, { records: [], version: '1' }], [gacha, { records: [], extra: true }],
            [accounts, { accounts: over(1000) }], [shard(ids[0]), { units: over(20000) }],
            [slots, { slots: over(1000) }], [fruit, { ...legacy, characters: over(20000) }],
            [fruit, { ...modern, storageUnits: over(20000) }], [fruit, { ...legacy, gachaAccount: 'a'.repeat(1025) }],
            [fruit, { ...legacy, recordName: '字'.repeat(1025) }], [fruit, { ...legacy, bankAssignments: over(100) }],
            [fruit, { ...legacy, fruitAssignments: [] }], [fruit, { ...modern, schema: '2' }],
            [fruit, { ...modern, ownedAccountId: 'x'.repeat(1401) }], [fruit, { ...modern, unitFruits: '文字' }],
            [me + '/bond_data/bond_tracker', { accounts: [], settings: '50' }],
            [me + '/bond_data/bond_tracker', { accounts: over(1024) }],
            [me + '/bond_data/bond_tracker', { accounts: [], roster: over(10000) }]
        ]) await assertFails(put(path, data));
    });

    const shared = {
        events: { events: [{ event: '活動', date: '2026-01-01' }] },
        characters: { renames: [{ from: '甲', to: '乙' }], distinct: [{ a: '甲', b: '丙' }] },
        roster: { chars: {}, merged: {}, adds: [], distinct: [], pools: [], unpools: [], regulars: [] }
    };
    for (const [name, data] of Object.entries(shared)) {
        test('共用文件可公開單筆讀取，管理員可建立和更新 ' + name, async () => {
            const path = 'shared/' + name;
            const ref = editor.doc(path);
            await assertFails(db.doc(path).set(data));
            assert.equal((await ref.get()).exists, false);
            await ref.set(data);
            const updated = { ...data, updatedAt: serverTimestamp() };
            if (name === 'roster') updated.undos = [{ fromName: '甲', into: 'c0001', target: {}, after: {} }], updated.dropped = ['c0001:甲'];
            await ref.set(updated);
            for (const client of [guest, db]) {
                assert.ok((await client.doc(path).get()).exists);
                await assertFails(client.doc(path).set(updated));
            }
            await assertFails(ref.update({ extra: true }));
            await assertFails(ref.update({ updatedAt: '今天' }));
            await assertFails(ref.update({ [name === 'roster' ? 'undos' : Object.keys(data)[0]]: Array(10001).fill(null) }));
            await assertFails(ref.update({ [name === 'roster' ? 'undos' : Object.keys(data)[0]]: '文字' }));
            await assertFails(ref.delete());
        });
    }

    test('共用文件名稱與集合查詢限制', async () => {
        await seed('shared/unknown', shared.events);
        for (const client of [guest, db, editor]) {
            await assertFails(client.collection('shared').get());
            await assertFails(client.doc('shared/unknown').get());
            await assertFails(client.doc('shared/missing').get());
            await assertFails(client.doc('shared/unknown').set(shared.events));
        }
    });

    test('管理員名單只准讀取自己的文件', async () => {
        assert.ok((await editor.doc('admins/' + admin).get()).exists);
        assert.equal((await db.doc('admins/' + uid).get()).exists, false);
        for (const client of [guest, db, editor]) {
            await assertFails(client.collection('admins').get());
            const ref = client.doc('admins/' + admin);
            if (client !== editor) await assertFails(ref.get());
            await assertFails(ref.set({}));
            await assertFails(ref.delete());
        }
    });
});
