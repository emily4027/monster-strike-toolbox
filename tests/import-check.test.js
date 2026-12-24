// 載入備份前的共用檢查：正常用量都能過，太大或雲端存不了的整份拒絕並說明原因
const test = require('node:test');
const assert = require('node:assert/strict');
const { importProblem, sizeProblem } = require('../shared/shared.js');
const B = require('../backup.js');
const slot = require('../fruit-assign/owned-slot.js');
const O = require('../shared/owned.js');
const { planMigration, applyMigration } = require('../fruit-assign/owned-migrate.js');
const Shared = require('../shared/shared.js');

const names = (count, prefix = '角色') => Array.from({ length: count }, (_, i) => prefix + i);
const row = (id, more) => ({ id, name: id, state: 'owned', updatedAt: 1, ...more });
const account = (id, more) => row(id, { gachaNames: [], order: 0, ...more });
const unit = (id, more) => row(id, { cid: null, tags: [], from: null, createdAt: 1, ...more });
const record = (id, more) => ({ id, date: '2026-12-01', event: '活動', account: '大號', pulls: 10, notes: '', ...more });
const file = (data) => ({ format: 'ms-toolbox-backup', formatVersion: 1, data });
const parse = (data) => B.parseBackup(file(data));

test('大量但正常的資料都能載入', () => {
    assert.equal(importProblem('gacha', names(20000).map((name, i) => record(i, { notes: name + '*2、亞森' }))), '');
    assert.equal(importProblem('owned', { accounts: names(50, 'a_').map((id) => account(id)), units: { a_0: names(5800, 'u_').map((id) => unit(id)) } }), '');
    const fruits = names(100, '自己加的果實');
    assert.equal(importProblem('fruit', { characters: names(700), storageCharacters: names(300, '倉庫'), fruitCategories: { 自訂: fruits },
        fruitAssignments: Object.fromEntries(names(700).map((name) => [name, fruits.slice(0, 4)])) }), '');
    assert.equal(importProblem('bond', { accounts: names(30, 'b').map((id) => ({ id, name: id, bonds: [{ id: 'x' }], history: names(200, 'h').map((h) => ({ id: h })) })),
        roster: names(500, 'p').map((id) => ({ id, members: [{ id }, { id: id + '-2' }] })) }), '');
});

test('數量多到頁面會停住的，說出哪一項太多', () => {
    for (const [kind, data, text] of [
        ['gacha', names(50001), /紀錄太多/],
        ['owned', { accounts: names(501), units: {} }, /持有帳號太多/],
        ['owned', { accounts: [], units: { a_1: names(10001) } }, /角色太多/],
        ['fruit', { characters: names(5001) }, /角色太多/],
        ['fruit', { characters: names(1000), fruitCategories: { 自訂: names(10000) } }, /果實種類太多/],
        ['fruit', { characters: names(1000), fruitCategories: { 自訂: Array(10000).fill('火') } }, /果實種類太多/],   // 重複的名稱在選單裡也各佔一列
        ['fruit', { characters: names(1000), fruitCategories: { 自訂: Array(200000).fill(1) } }, /果實種類太多/],
        ['fruit', { characters: ['甲'], fruitAssignments: { 甲: names(21) } }, /果實格太多/],
        ['fruit', { schema: 2, units: [], storageUnits: [], ownedSnapshot: { account: account('a_1'), units: names(10001) } }, /角色太多/],
        ['bond', { accounts: names(101), roster: [] }, /帳號太多/],
        ['bond', { accounts: [], roster: [{ members: names(2001) }] }, /隊友太多/],
        ['bond', { accounts: [{ history: names(10001) }], roster: [] }, /歷史紀錄太多/],
    ]) assert.match(importProblem(kind, data), text);
});

test('文字太長、雲端存不了的名稱或清單、不正常的編號都拒絕', () => {
    assert.match(importProblem('gacha', [record(1, { notes: '1'.repeat(20001) })]), /文字太長/);
    assert.equal(importProblem('gacha', [record(1, { notes: '1'.repeat(20000), 之後的新欄位: { a: [1] } })]), '');
    assert.match(importProblem('gacha', [record(1, { x: [[1]] })]), /雲端存不了/);
    assert.match(importProblem('bond', { accounts: [], roster: [], x: { __a__: 1 } }), /雲端存不了/);
    for (const x of [{ '': 1 }, { a: [{ b: { '': 1 } }] }]) assert.match(importProblem('gacha', [record(1, { x })]), /雲端存不了/, '空白的欄位名稱');
    assert.match(importProblem('fruit', { characters: ['甲'], fruitAssignments: JSON.parse('{"__proto__":["乙"]}') }), /雲端存不了/);
    for (const more of [{ id: 'a_' + 'x'.repeat(1600) }]) {
        assert.match(importProblem('owned', { accounts: [account('a_1', more)], units: {} }), /編號不正常/);
        assert.match(importProblem('fruit', { ...slot.empty('a_1'), ownedSnapshot: { account: account('a_1', more), units: [] } }), /編號不正常/);
    }
    assert.equal(sizeProblem('bond', null), '');
});

test('首頁還原用同一套檢查，也不收不是文字的存檔名稱和特殊的存檔編號', () => {
    const save = { characters: ['甲'] };
    assert.equal(Object.keys(parse({ slots: { slots: [{ id: 'slot_1', name: '我的' }, { id: 'default' }] }, saves: { slot_1: save } }).saves).length, 1);
    for (const data of [
        { slots: { slots: [{ id: 'slot_1', name: { toString: 0 } }] }, saves: { slot_1: save } },
        { slots: { slots: [{ id: 'constructor' }] }, saves: { constructor: save } },
        { saves: { slot_1: { characters: names(1000), fruitCategories: { 自訂: names(10000) } } } },
        { saves: Object.fromEntries(names(201, 'slot_').map((id) => [id, save])) },
        { bond: { accounts: names(5000, 'b').map((id) => ({ id })), roster: [] } },
        { gacha: { records: [record(1, { notes: '1'.repeat(300000) })] } },
    ]) assert.throws(() => parse(data), /沒有還原任何資料/);
});

test('下載全部備份時，編號太長的帳號不會讓整份備份失敗', async () => {
    const long = 'a_' + 'x'.repeat(1600);
    const docs = { accounts: { accounts: [account('a_1'), account(long)] }, 'units:a_1': { units: [unit('u_1')] } };
    const data = await B.readAll(async (key) => { if (key.length > 1500) throw new Error('名稱太長'); return docs[key] ?? null; });
    assert.equal(data.units.a_1.units.length, 1);
});

test('升級存檔時程式自己產生的長編號：匯入、還原、雲端讀寫都能用', async () => {
    const scope = JSON.stringify(['1:123456789012:web:0123456789abcdef012345', 'A'.repeat(28)]);
    for (const [name, gachaName] of [['大號', '大號'], ['名稱比較長的存檔', '名稱很長的抽卡帳號'.repeat(8)], ['特殊"符號\\', '引號"和\\']]) {
        const slots = [{ id: 'slot_1766000000000_ab12', name, data: { characters: ['甲(同族)', '乙'.repeat(200)], storageCharacters: ['丙'],
            fruitAssignments: { '甲(同族)': ['將消'] } } }];
        const records = [record(1, { account: gachaName, notes: '甲、丙' })];
        const plan = planMigration({ slots, gachaRecords: records, roster: { characters: [] }, now: 1, scope,
            idSeed: '01234567-89ab-cdef-0123-456789abcdef', accountSelections: { 0: { gachaName, create: true } } });
        const data = plan.roster ?? plan.nextRoster;
        const [{ id }] = data.accounts;
        assert.ok(id.length > 300 && id.length <= Shared.LIMITS.id, String(id.length));
        const { slots: [saved] } = applyMigration({ plan, slots });
        assert.equal(importProblem('owned', data), '');
        assert.equal(importProblem('fruit', { ...saved.data, ownedSnapshot: { account: data.accounts[0], units: data.units[id] } }), '');
        const units = Object.fromEntries(Object.entries(data.units).map(([key, list]) => [key, { units: list }]));
        parse({ accounts: { accounts: data.accounts }, units, slots: { slots: [{ id: slots[0].id, name }] }, saves: { [slots[0].id]: saved.data } });

        const docs = new Map();
        const checked = (key) => { if (Buffer.byteLength('owned_units_' + key) > 1500) throw new Error('文件名稱太長'); return key; };
        const cloud = O.createCloudStore({ localStore: { read: O.emptyRoster }, storage: { getItem: () => null, setItem() {}, removeItem() {} }, key: 'test', uid: 'a', backup() {},
            transact: (work) => work({ get: async (key) => structuredClone(docs.get(checked(key)) ?? null), set: (key, value) => docs.set(checked(key), structuredClone(value)) }) });
        await cloud.update(() => data);
        assert.deepEqual((await cloud.read()).units[id].length, 3);
        assert.equal(Object.keys((await B.readAll(async (key) => (key.startsWith('units:') ? docs.get(key.slice(6)) : docs.get(key)) ?? null)).units).length, 1);
    }
});

test('編號上限：備份檢查和雲端清單用同一個數字', () => {
    assert.equal(Shared.LIMITS.id, O.CLOUD_ID_MAX);
    assert.match(importProblem('fruit', { fruitObtained: { ['名'.repeat(501)]: [] } }), /雲端存不了/);
    assert.equal(importProblem('fruit', { fruitObtained: { ['名'.repeat(500)]: [] } }), '');
});

test('帳號順序或角色序號已經壞掉的使用者：自己下載的備份照樣能還原，壞的數字改成可用的值', async () => {
    for (const bad of [2 ** 53 - 1, 2 ** 60, 1.5]) {
        const docs = { accounts: { accounts: [account('a_1', { order: bad }), account('a_2', { order: 1 })], version: 3 },
            'units:a_1': { units: [unit('u_1', { from: { rid: '1', name: '甲', k: bad } }), unit('u_2', { from: { rid: '1', name: '甲', k: 1 } })], version: 2 } };
        const backup = JSON.parse(JSON.stringify(B.makeBackup(await B.readAll(async (key) => docs[key] ?? null))));
        const { accounts, units } = B.parseBackup(backup);
        const restored = { accounts: accounts.accounts, units: { a_1: units.a_1.units, a_2: [] } };
        assert.deepEqual(restored.accounts.map(({ id, order }) => [id, order]), [['a_1', 1000000], ['a_2', 1]]);
        assert.equal(restored.units.a_1[1].from.k, 1);
        const values = new Map([[O.LOCAL_KEY, JSON.stringify(restored)]]);
        const local = O.createLocalStore({ storage: { getItem: (k) => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: (k) => values.delete(k) } });
        await local.update((data) => O.addAccount(data, { id: 'a_3', name: '新的', now: 2 }));
        assert.equal(local.read().accounts.length, 3, '還原後照樣能新增帳號');
    }
});
