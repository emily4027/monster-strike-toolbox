// 刪除紀錄後的復原：能不能復原、哪些角色要還原、雲端被別台改過時不蓋掉
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../../shared/owned.js');
const { createOwnedSync } = require('../owned-sync.js');
const { resolveCloudWrite } = require('../sync.js');
const { rememberDelete, canUndo, trashedBy, restoreUnits } = require('../undo-delete.js');

const rec = (id, fields) => ({ id, date: '2026-12-07', event: '活動', account: '主帳', pulls: 10, notes: '亞森*2、三途', tag: 'none', ...fields });
const state = (records, fields) => ({ records, uid: 'u1', owner: 'u1', attached: true, ...fields });
const names = (data, want) => Object.values(data.units).flat().filter((unit) => unit.state === want).map(({ name }) => name);

test('紀錄和剛刪完時一樣才能復原：新增、修改、換帳號、登出、脫鉤都不行', () => {
    const after = [rec(2), rec(3)];
    const undo = rememberDelete({ record: rec(1), index: 0, after, uid: 'u1', owner: 'u1' });
    assert.ok(canUndo(undo, state([rec(3), rec(2)])));
    after[0].pulls = 99;   // 之後原地修改不影響當時記下的內容
    assert.equal(canUndo(undo, state(after)), false);
    for (const [records, fields] of [[[rec(2)]], [[rec(2), rec(3), rec(4)]], [[rec(1), rec(2), rec(3)]],
        [[rec(2), rec(3)], { uid: 'u2' }], [[rec(2), rec(3)], { uid: null }], [[rec(2), rec(3)], { owner: 'u2' }], [[rec(2), rec(3)], { attached: false }]]) {
        assert.equal(canUndo(undo, state(records, fields)), false);
    }
    assert.equal(canUndo(null, state([])), false);
});

test('刪除時別的分頁剛改了同一筆、紀錄還在：不提供復原', () => {
    assert.equal(rememberDelete({ record: rec(1), index: 0, after: [rec(1, { pulls: 50 })], uid: null, owner: null }), null);
});

// 記一筆 → 使用者先自己丟掉一隻 → 刪除紀錄 (剩下的一起丟) → 復原
async function deleted() {
    let data = O.emptyRoster();
    let sequence = 0;
    let clock = 100;
    const store = { read: () => data, update: (edit) => (data = edit(data)) };
    const sync = createOwnedSync({ owned: O, chooseAccount: () => ({ create: true }), confirmTrash: () => true,
        lookupCid: () => null, newId: (prefix) => O.makeId(prefix, String(++sequence)), now: () => ++clock });
    await sync.apply(store, { after: [rec(1), rec(2, { notes: '尼奧' })] });
    const [accountId] = Object.keys(data.units);
    const mine = data.units[accountId].find(({ name }) => name === '三途');
    data = O.trashUnit(data, accountId, mine.id, 50);
    const before = data;
    await sync.apply(store, { before: [rec(1)], add: false });
    return { before, after: data, accountId, stamp: clock };
}

test('只還原這次刪除丟掉的角色，原本就在垃圾桶的不動，編號和來源都不變', async () => {
    const { before, after, stamp } = await deleted();
    const trashed = trashedBy(before, after, 1, stamp);
    assert.equal(trashed.length, 2);
    assert.deepEqual(names(after, 'owned'), ['尼奧']);
    const { data, restored, skipped } = restoreUnits(after, trashed, 500);
    assert.deepEqual([restored, skipped], [2, 0]);
    assert.deepEqual(names(data, 'trashed'), ['三途']);
    const strip = (roster) => Object.values(roster.units).flat().map(({ updatedAt, ...unit }) => unit);
    assert.deepEqual(strip(data), strip(before));
});

test('之後又改過、已還原或已清掉的角色維持現狀；別台同時丟掉的不算這次的', async () => {
    const { before, after, accountId, stamp } = await deleted();
    const trashed = trashedBy(before, after, 1, stamp);
    let later = O.setUnitTags(after, accountId, trashed[0].id, ['擊種'], stamp + 5);
    later = { ...later, units: { [accountId]: later.units[accountId].filter(({ id }) => id !== trashed[1].id) } };
    const result = restoreUnits(later, trashed, 500);
    assert.deepEqual([result.restored, result.skipped], [0, 2]);
    assert.equal(result.data, later);
    assert.deepEqual(trashedBy(before, after, 1, stamp + 1), []);
});

test('復原上傳前別台又改了同一筆：保留別台的；沒人改過才寫回', () => {
    const base = [rec(2)], snapshot = [rec(1), rec(2)];
    const rollbacks = [{ before: rec(1), edited: undefined, cloudBefore: undefined }];
    const write = (records) => resolveCloudWrite({ data: { records, version: 5 }, knownStamp: { version: 4, updatedAt: null },
        base, snapshot, rollbacks, sanitize: (list) => list });
    assert.deepEqual(write([rec(2)]).written.map(({ id }) => id).sort(), [1, 2]);
    const kept = write([rec(1, { pulls: 77 }), rec(2)]);
    assert.equal(kept.written.find(({ id }) => id === 1).pulls, 77);
    assert.deepEqual(kept.rollbackConflicts, [1]);
});
