const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../bond.js');
const S = require('../tab-sync.js');

const clone = (d) => JSON.parse(JSON.stringify(d));
const day = '2026-11-30';
const normalize = (d) => L.normalizeData(d, day).data;
const account = (id, level = 100) => ({ id, name: id, level, createdAt: id.charCodeAt(0), bonds: [], history: [] });
const fixture = (...ids) => L.sanitizeData({ accounts: ids.map((id) => account(id)) });
const withRoster = (...ids) => L.sanitizeData({ ...fixture(...ids), roster: [{ id: 'p', name: '小明', level: 100 }] });
const levels = (d) => d.accounts.map((a) => a.level);
const ids = (d) => d.accounts.map((a) => a.id);
const keys = {
    data: 'bond_tracker_data_v1', lastUid: 'bond_last_uid_v1', unsynced: 'bond_unsynced_v1',
    base: 'bond_sync_base_v1_u', stamp: 'bond_sync_stamp_v1_u', emptied: 'bond_emptied_v1',
};
const cloudDoc = (d, version = 1) => ({ ...clone(d), version, lastUpdated: { toMillis: () => version * 1000 } });

function world(initial) {
    const storage = new Map();
    const writes = [];
    const w = { storage, writes, cloud: initial ? cloudDoc(initial) : null, fail: null };
    w.store = {
        get: (key) => storage.get(key) ?? null,
        set(key, value) {
            writes.push(key);
            if (w.fail === key) return false;
            storage.set(key, value);
            return true;
        },
        del(key) {
            writes.push(key);
            if (w.fail === key) return false;
            storage.delete(key);
            return true;
        },
    };
    return w;
}

function tab(w) {
    const state = S.createTabState({ store: w.store, today: () => day });
    const t = {
        state, data: state.open(), uid: null,
        pull() {
            const result = state.pull(t.data);
            t.data = result.data;
            return result;
        },
        login(uid = 'u', remote = w.cloud) {
            t.uid = uid;
            if (!state.attached()) t.data = state.open();
            else t.pull();
            const cloud = L.sanitizeData(remote);
            t.loaded = S.resolveCloudLoad({ local: t.data, base: state.baseFor(uid), cloud,
                hasEdits: state.hasLocalEdits(t.data), pendingWipe: state.isPendingWipe(t.data), today: day });
            t.data = t.loaded.data;
            state.replaceForCloud(uid, t.data, cloud, L.cloudStampOf(remote),
                !L.sameData(t.data, cloud), t.loaded.wiped);
            return t;
        },
        edit(mutate) {
            const before = clone(t.data);
            mutate(t.data);
            const next = normalize(L.mirrorOwnPairs(before, t.data, day));
            const result = state.write(next, { before, userUid: t.uid });
            t.data = result.data;
            return result;
        },
        save(during) {
            t.pull();
            const snapshot = clone(t.data);
            const result = S.resolveCloudWrite({
                data: w.cloud, knownStamp: state.getStamp(), base: state.baseFor(t.uid), snapshot, today: day,
            });
            w.cloud = cloudDoc(result.written, result.version);
            if (during) during();
            const committed = state.commitCloudSave({
                uid: t.uid, snapshot, written: result.written, stamp: L.cloudStampOf(cloudDoc(result.written, result.version)), data: t.data,
            });
            t.data = committed.data;
            return committed;
        },
    };
    return t;
}

test('H02：兩個分頁各改一筆，事件尚未到達就寫入；先後存檔和再存一次都保留兩筆', () => {
    const w = world(fixture('a', 'b'));
    const a = tab(w).login(), b = tab(w).login();
    b.edit((d) => { d.accounts[1].level = 300; });
    a.edit((d) => { d.accounts[0].level = 200; });
    assert.deepEqual(levels(JSON.parse(w.store.get(keys.data))), [200, 300]);
    a.save(); b.save(); a.save(); b.save();
    a.pull(); b.pull();
    for (const d of [w.cloud, JSON.parse(w.store.get(keys.data)), a.data, b.data]) assert.deepEqual(levels(d), [200, 300]);
});

test('H02：舊分頁拿新基準合併舊快照會把甲的等級還原', () => {
    const newBase = fixture('a', 'b');
    newBase.accounts[0].level = 200;
    const staleSnapshot = fixture('a', 'b');
    staleSnapshot.accounts[1].level = 300;
    assert.deepEqual(levels(L.mergeData(newBase, staleSnapshot, clone(newBase)).data), [100, 300]);
});

test('H03：離線刪光、關頁再登入，帳號不復活，名單保留', () => {
    const w = world(withRoster('a'));
    const a = tab(w).login();
    a.edit((d) => { d.accounts = []; });
    assert.equal(a.state.isPendingWipe(a.data), true);
    const b = tab(w).login();
    assert.equal(b.loaded.wiped, true);
    b.save();
    assert.deepEqual(ids(w.cloud), []);
    assert.equal(w.cloud.roster.length, 1);
});

test('帳號被刪除時，只計入有修改但被丟掉的羈絆與歷史', () => {
    const base = L.sanitizeData({ accounts: [{ ...account('a'),
        bonds: [{ id: 'b' }, { id: 'unchanged' }], history: [{ id: 'h', endedAt: day }] }] });
    const edited = clone(base);
    edited.accounts[0].bonds[0].gamesPlayed = 1;
    edited.accounts[0].history[0].cycleCount = 2;
    const local = L.mergeData(base, edited, fixture());
    const remote = L.mergeData(base, fixture(), edited);
    assert.deepEqual([local.lostLocal, local.lostRemote, remote.lostLocal, remote.lostRemote], [2, 0, 0, 2]);
});

test('H02：一邊刪除帳號、一邊新增帳號，兩邊的修改都同步', () => {
    const w = world(fixture('a', 'b'));
    const a = tab(w).login(), b = tab(w).login();
    a.edit((d) => { d.accounts.shift(); });
    b.edit((d) => { d.accounts.push(account('c')); });
    b.save(); a.pull();
    for (const d of [w.cloud, a.data, b.data]) assert.deepEqual(ids(d), ['b', 'c']);
});

test('H02：交易等待期間另一分頁已存更新版本，基準與版本不倒退', () => {
    const w = world(fixture('a', 'b'));
    const a = tab(w).login(), b = tab(w).login();
    a.edit((d) => { d.accounts[0].level = 200; });
    a.save(() => {
        b.edit((d) => { d.accounts[1].level = 300; });
        b.save();
    });
    const current = L.cloudStampOf(w.cloud);
    assert.equal(current.version, 3);
    assert.deepEqual(a.state.getStamp(), current);
    assert.deepEqual(JSON.parse(w.store.get(keys.stamp)), current);
    assert.deepEqual(levels(JSON.parse(w.store.get(keys.base))), [200, 300]);
    assert.deepEqual(levels(a.data), [200, 300]);
});

test('H02：未登入的兩分頁各改一筆，本機資料和兩分頁都保留修改', () => {
    const w = world();
    w.storage.set(keys.data, JSON.stringify(fixture('a', 'b')));
    const a = tab(w), b = tab(w);
    a.edit((d) => { d.accounts[0].level = 200; });
    b.edit((d) => { d.accounts[1].level = 300; });
    a.pull();
    for (const d of [JSON.parse(w.store.get(keys.data)), a.data, b.data]) assert.deepEqual(levels(d), [200, 300]);
});

test('H02：兩個分頁各改不同段鏡射羈絆，每一側只保留一份且進度一致', () => {
    const initial = fixture('a', 'b', 'c');
    const bond = (id, partnerAccountId) => L.makeBond({
        partnerAccountId, partnerGameName: partnerAccountId, partnerLevel: 100,
    }, day, 1 + id.length);
    const [a, b, c] = initial.accounts;
    a.bonds.push(bond('甲乙', 'b'), bond('甲丙', 'c'));
    b.bonds.push(bond('乙甲', 'a'));
    c.bonds.push(bond('丙甲', 'a'));
    a.bonds[0].id = 'ab'; a.bonds[1].id = 'ac'; b.bonds[0].id = 'ba'; c.bonds[0].id = 'ca';
    const w = world(normalize(initial));
    const first = tab(w).login(), second = tab(w).login();
    first.edit((d) => { d.accounts[1].bonds[0].cycleCount = 2; });
    second.edit((d) => { d.accounts[2].bonds[0].cycleCount = 3; });
    first.save(); second.save(); first.pull(); second.pull();
    for (const d of [w.cloud, first.data, second.data]) {
        assert.deepEqual(d.accounts.map((a) => a.bonds.map((b) => [b.id, b.cycleCount])),
            [[['ab', 2], ['ac', 3]], [['ba', 2]], [['ca', 3]]]);
        assert.ok(d.accounts.every((a) => a.history.length === 0));
    }
});

test('H02：開頁時整理過的舊資料不會被當成編輯而救回別分頁已刪除的羈絆', () => {
    const w = world();
    const raw = withRoster('a', 'b');
    const member = raw.roster[0].members[0];
    raw.accounts[0].bonds = [L.makeBond({
        partnerPlayerId: member.id, partnerGameName: '舊名', partnerLevel: 1,
    }, day, 1)];
    w.storage.set(keys.data, JSON.stringify(raw));
    const a = tab(w), b = tab(w);
    assert.equal(a.data.accounts[0].bonds[0].partnerGameName, member.name);
    b.edit((d) => { d.accounts[0].bonds = []; });
    a.edit((d) => { d.accounts[1].level = 300; });
    assert.deepEqual(a.data.accounts[0].bonds, []);
    assert.deepEqual(levels(JSON.parse(w.store.get(keys.data))), [100, 300]);
});

for (const [label, fail] of Object.entries(keys).filter(([name]) => ['data', 'base', 'stamp', 'unsynced', 'emptied'].includes(name))) {
    test('寫入失敗時的後續寫入：' + label, () => {
        const w = world(fixture('a'));
        const a = tab(w).login();
        a.edit((d) => { d.accounts = []; });
        const next = fixture('b');
        w.writes.length = 0;
        w.fail = fail;
        a.state.replaceForCloud('u', next, next, L.cloudStampOf(cloudDoc(next, 2)), false, false);
        const order = [keys.data, keys.base, keys.stamp, keys.unsynced, keys.emptied];
        const at = order.indexOf(fail);
        // 基準或版本沒寫成：不再寫版本，但仍要更新未上傳標記並清掉刪光記號
        const rest = fail === keys.base || fail === keys.stamp ? [keys.unsynced, keys.emptied] : [];
        assert.deepEqual(w.writes, [...order.slice(0, at + 1), ...rest]);
    });
}

test('存檔後基準寫不進去：還沒上傳的修改重整後仍會合併', () => {
    const w = world(fixture('a', 'b'));
    const a = tab(w).login();
    a.edit((d) => { d.accounts[0].level = 200; });
    w.fail = keys.base;
    a.save(() => { a.edit((d) => { d.accounts[1].level = 300; }); });
    w.fail = null;
    assert.equal(w.store.get(keys.unsynced), '1');
    const b = tab(w).login();
    b.save();
    assert.deepEqual(levels(w.cloud), [200, 300]);
});

test('H03：離線同時刪掉帳號與名單，重開後同步清空', () => {
    const w = world(withRoster('a'));
    const a = tab(w).login();
    a.edit((d) => { d.accounts = []; d.roster = []; });
    const b = tab(w).login();
    assert.equal(b.loaded.wiped, true);
    b.save();
    assert.deepEqual([w.cloud.accounts, w.cloud.roster], [[], []]);
    assert.equal(w.store.get(keys.emptied), null);
});

test('H03：離線刪光期間，別的裝置新增的帳號與名單都保留', () => {
    const initial = withRoster('a');
    const w = world(initial);
    const a = tab(w).login();
    a.edit((d) => { d.accounts = []; d.roster = []; });
    const remote = L.sanitizeData({ accounts: [...initial.accounts, account('b')], roster: [
        ...initial.roster, { id: 'q', name: '小華', level: 200 },
    ] });
    w.cloud = cloudDoc(remote, 2);
    const b = tab(w).login();
    assert.equal(b.loaded.wiped, true);
    assert.equal(w.store.get(keys.emptied), null);
    b.save();
    assert.deepEqual(ids(w.cloud), ['b']);
    assert.deepEqual(w.cloud.roster.map((p) => p.members[0].name), ['小華']);
});

test('H03：同分頁重新載入已標記的刪除', () => {
    const w = world(fixture('a'));
    const a = tab(w).login();
    a.edit((d) => { d.accounts = []; });
    a.login();
    assert.equal(a.loaded.wiped, true);
    a.save();
    assert.deepEqual(ids(w.cloud), []);
});

for (const otherTab of [false, true]) {
    test('H03：上傳途中刪光後，記號搬到新的版本（' + (otherTab ? '另一分頁' : '同分頁') + '）', () => {
        const w = world(fixture('a'));
        const a = tab(w).login(), b = otherTab ? tab(w).login() : a;
        a.edit((d) => { d.settings.staminaPerGame = 90; });
        const result = a.save(() => b.edit((d) => { d.accounts = []; }));
        assert.equal(result.dirty, true);
        assert.equal(w.store.get(keys.emptied), 'u|' + w.store.get(keys.stamp));
        const reopened = tab(w).login();
        assert.equal(reopened.loaded.wiped, true);
        reopened.save();
        assert.deepEqual(ids(w.cloud), []);
    });
}

test('H03：兩分頁一邊刪光一邊新增，保留新帳號且取消刪光記號', () => {
    const w = world(fixture('a'));
    const a = tab(w).login(), b = tab(w).login();
    a.edit((d) => { d.accounts = []; });
    b.edit((d) => { d.accounts.push(account('b')); });
    assert.equal(b.state.isPendingWipe(b.data), false);
    assert.equal(w.store.get(keys.emptied), null);
    b.save(); a.pull();
    assert.deepEqual(ids(a.data), ['b']);
    assert.deepEqual(ids(w.cloud), ['b']);
});

test('H03：匯入有效的空帳號備份可刪光，全部無效的帳號拒絕匯入', () => {
    const w = world(fixture('a'));
    const a = tab(w).login();
    assert.equal(S.sanitizeLocalData({ accounts: [{ name: '沒有識別碼' }] }), null);
    const backup = S.sanitizeLocalData({ accounts: [] });
    assert.deepEqual(backup.accounts, []);
    a.edit((d) => Object.assign(d, backup));
    assert.equal(a.state.isPendingWipe(a.data), true);
    assert.equal(a.state.needsBackup(a.data), true);
    a.state.markExported(a.data);
    assert.equal(a.state.alreadyExported(a.data), true);
    a.save();
    assert.deepEqual(ids(w.cloud), []);
});

test('H03：一直沒有帳號時，名單與設定的離線修改可合併', () => {
    const initial = withRoster();
    const w = world(initial);
    const a = tab(w).login();
    a.edit((d) => { d.roster[0].members[0].level = 200; d.settings.staminaPerGame = 90; });
    const remote = clone(initial);
    remote.roster.push(...L.sanitizeData({ roster: [{ id: 'q', name: '小華', level: 100 }] }).roster);
    w.cloud = cloudDoc(remote, 2);
    const b = tab(w).login();
    assert.equal(b.loaded.wiped, false);
    b.save();
    assert.equal(w.cloud.settings.staminaPerGame, 90);
    assert.deepEqual(w.cloud.roster.map((p) => p.members[0].level), [200, 100]);
});

test('H03：已有空基準時，只有設定的離線修改也可合併', () => {
    const w = world(fixture());
    const a = tab(w).login();
    a.edit((d) => { d.settings.staminaPerGame = 90; });
    const b = tab(w).login();
    assert.equal(b.data.settings.staminaPerGame, 90);
    b.save();
    assert.equal(w.cloud.settings.staminaPerGame, 90);
});

test('H03 不可誤判：全新裝置沒有任何本機資料', () => {
    const w = world(fixture('a'));
    const a = tab(w).login();
    assert.deepEqual(ids(a.data), ['a']);
    assert.equal(a.loaded.wiped, false);
});

for (const [name, corrupt] of [
    ['沒有基準', null], ['基準壞掉', '{壞掉'], ['基準不是資料格式', '{}'],
]) {
    test('H03 不可誤判：' + name, () => {
        const w = world(fixture('a'));
        const a = tab(w).login();
        a.edit((d) => { d.accounts = []; });
        if (corrupt === null) w.storage.delete(keys.base); else w.storage.set(keys.base, corrupt);
        const b = tab(w).login();
        assert.equal(b.loaded.wiped, false);
        assert.deepEqual(ids(b.data), ['a']);
    });
}

for (const [name, raw] of [
    ['資料鍵不見', null], ['JSON 壞掉', '{壞掉'], ['帳號欄位不是陣列', '{"accounts":{}}'],
    ['帳號內容全無效', '{"accounts":[{"name":"無效"}]}'],
]) {
    test('H03 不可誤判：' + name + '；執行中忽略，重開則解除對應', () => {
        const w = world(fixture('a'));
        const active = tab(w).login();
        if (raw === null) w.storage.delete(keys.data); else w.storage.set(keys.data, raw);
        assert.equal(active.pull().changed, false);
        const reopened = tab(w);
        assert.equal(reopened.state.getOwner(), null);
        assert.equal(w.store.get(keys.data), raw);
        assert.equal(w.store.get(keys.data + '_corrupt_backup'), raw);
        assert.equal(w.store.get(keys.base), null);
        assert.equal(w.store.get(keys.stamp), null);
        assert.equal(active.state.attached(), false);
        assert.deepEqual(ids(active.data), ['a']);
        reopened.login();
        assert.deepEqual(ids(reopened.data), ['a']);
    });
}

for (const [label, addAgain] of [
    ['登入失效時清空', false], ['登入確認前清空', false], ['未登入清空後新增帳號', true],
]) {
    test('H03 不可誤判：' + label, () => {
        const w = world(withRoster('a'));
        tab(w).login();
        const offline = tab(w);
        const result = offline.edit((d) => { d.accounts = []; });
        assert.equal(result.localOnlyWipe, true);
        for (const key of [keys.lastUid, keys.base, keys.stamp, keys.emptied]) assert.equal(w.store.get(key), null);
        assert.equal(w.store.get(keys.unsynced), '1');
        if (addAgain) offline.edit((d) => { d.accounts = [account('b')]; });
        const b = tab(w).login();
        assert.deepEqual(ids(b.data), ['a']);
        assert.deepEqual(ids(b.loaded.unsyncedLocal), addAgain ? ['b'] : []);
    });
}

test('H03 不可誤判：登出清除未同步的刪光、標記與基準，登入後載入雲端資料', () => {
    const w = world(fixture('a'));
    const a = tab(w).login();
    a.edit((d) => { d.accounts = []; });
    assert.equal(a.state.needsBackup(a.data), true);
    w.writes.length = 0;
    a.data = a.state.clear('u');
    assert.equal(w.writes[0], keys.lastUid);
    for (const key of Object.values(keys)) assert.equal(w.store.get(key), null);
    a.login();
    assert.deepEqual(ids(a.data), ['a']);
});

for (const [label, replacement, keepRoster] of [
    ['記號屬於別的帳號', 'other|', false],
    ['記號已過期', 'u|{"version":0,"updatedAt":null}', false],
    ['舊版空資料加未上傳但沒有記號，再改設定', null, false],
    ['沒有帳號、名單仍在但沒有記號', null, true],
]) {
    test('H03 不可誤判：' + label, () => {
        const w = world(withRoster('a'));
        const a = tab(w).login();
        a.edit((d) => { d.accounts = []; if (!keepRoster) d.roster = []; });
        if (replacement === null) w.storage.delete(keys.emptied); else w.storage.set(keys.emptied, replacement);
        const b = tab(w);
        assert.equal(b.state.isPendingWipe(b.data), false);
        b.uid = 'u';
        b.edit((d) => { d.settings.staminaPerGame = 90; });
        assert.equal(w.store.get(keys.emptied), null);
        b.login();
        assert.deepEqual(ids(b.data), ['a']);
        assert.equal(b.data.settings.staminaPerGame, 60);
        assert.equal(!!b.loaded.unsyncedLocal, keepRoster);
    });
}

test('H03 不可誤判：刪光沒上傳就換帳號，原本的記號與基準不會用到新帳號', () => {
    const w = world(fixture('a'));
    const a = tab(w).login();
    a.edit((d) => { d.accounts = []; });
    assert.equal(a.state.needsBackup(a.data), true);
    a.data = a.state.clear('u');
    a.login('other', cloudDoc(fixture('b')));
    assert.equal(a.loaded.wiped, false);
    assert.deepEqual(ids(a.data), ['b']);
    assert.deepEqual(ids(w.cloud), ['a']);
    assert.equal(w.store.get(keys.emptied), null);
});

test('H03 不可誤判：刪光記號寫入失敗，重開後以雲端為準', () => {
    const w = world(fixture('a'));
    const a = tab(w).login();
    w.fail = keys.emptied;
    a.edit((d) => { d.accounts = []; });
    assert.equal(a.state.isPendingWipe(a.data), false);
    assert.equal(w.store.get(keys.unsynced), '1');
    assert.deepEqual(ids(tab(w).login().data), ['a']);
});

test('分頁有刪光記號時，仍要確認本機版本和記憶體中的版本一致', () => {
    const w = world(fixture('a'));
    const a = tab(w).login();
    a.edit((d) => { d.accounts = []; });
    w.storage.set(keys.stamp, JSON.stringify({ version: 2, updatedAt: 2000 }));
    assert.equal(a.state.isPendingWipe(a.data), false);
});

test('載入雲端後本機資料寫入失敗，舊內容不會重新併入記憶體', () => {
    const w = world(fixture('a'));
    const a = tab(w).login();
    const latest = fixture('b');
    w.fail = keys.data;
    a.login('u', cloudDoc(latest, 2));
    assert.deepEqual(ids(JSON.parse(w.store.get(keys.data))), ['a']);
    assert.deepEqual(ids(a.data), ['b']);
    a.pull();
    assert.deepEqual(ids(a.data), ['b']);
});

test('交易套回本機時，合併基準同時保留隊伍與歷史的鍵直到合併完成', () => {
    const base = L.sanitizeData({ accounts: [{ ...account('a'), bonds: [{ id: 'b', cycleCount: 4 }] }] });
    const snapshot = clone(base);
    snapshot.accounts[0].history.push({ ...snapshot.accounts[0].bonds.pop(), cycleCount: 5, endedAt: day });
    const remote = clone(snapshot);
    remote.accounts[0].history[0].cycleCount = 3;
    const { data } = L.mergeAfterCloudSave(base, snapshot, base, remote);
    assert.deepEqual(data.accounts[0].bonds, []);
    assert.deepEqual(data.accounts[0].history.map((h) => h.cycleCount), [3]);
});

test('沒有未上傳標記或分頁編輯時，不會拿舊的本機內容合併', () => {
    const w = world(fixture('a', 'b'));
    tab(w).login();
    w.storage.set(keys.data, JSON.stringify(fixture('a')));
    const a = tab(w).login();
    assert.equal(a.loaded.merge, null);
    assert.deepEqual(ids(a.data), ['a', 'b']);
});

// 用假的 DOM、時間與 Firestore 執行實際頁面入口，驗證同步事件與登入流程。
async function browserTab(w, getDoc) {
    const { readFileSync } = require('node:fs');
    const { join } = require('node:path');
    const { createContext, runInContext } = require('node:vm');
    const downloads = [], elements = new Map(), events = new Map(), timers = new Map(), locks = [];
    let auth, timer = 0, saves = 0, editing = null;
    const clock = { now: Date.now() };
    class Element {
        constructor() {
            this.listeners = new Map();
            this.style = {};
            this.classList = { add() {}, remove() {}, contains: () => false };
        }
        addEventListener(type, handler) { this.listeners.set(type, handler); }
        setAttribute() {}
        removeAttribute() {}
        append() {}
        replaceChildren() {}
        click() { downloads.push(this.download); }
    }
    const element = (id) => {
        if (!elements.has(id)) elements.set(id, new Element());
        return elements.get(id);
    };
    const storage = {
        getItem: w.store.get,
        setItem(key, value) { if (!w.store.set(key, value)) throw new Error('寫入失敗'); },
        removeItem(key) { if (!w.store.del(key)) throw new Error('刪除失敗'); },
    };
    const doc = (raw = w.cloud) => ({ exists: () => !!raw, data: () => raw });
    const window = {
        BondLogic: L, BondTabSync: S, firebaseAuth: {}, db: {},
        onAuthStateChanged: (_, handler) => { auth = handler; },
        signOut: () => auth(null),
        addEventListener: (name, handler) => events.set(name, handler),
        doc: (_, ...path) => path,
        getDoc: (path) => getDoc ? getDoc(path, doc) : Promise.resolve(doc()),
        runTransaction: async (_, perform) => {
            saves++;
            if (w.failSave) throw new Error('離線');
            return perform({
                get: async () => doc(),
                set: (_, written) => { w.cloud = { ...clone(written), lastUpdated: { toMillis: () => written.lastUpdated.getTime() } }; },
            });
        },
    };
    if (w.ask) window.MSShared = { PATHS: require('../../shared/shared.js').PATHS, askLocalData: w.ask };
    const context = createContext({
        window, localStorage: storage, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: Object.assign(new Element(), {
            getElementById: element, createElement: () => new Element(), createTextNode: (value) => value,
            addEventListener: (name, handler) => events.set(name, handler),
            querySelector: () => editing,
        }),
        Date: class extends Date { static now() { return clock.now; } },
        console: { warn() {}, error() {} }, Node: Element, URL, Blob, AbortSignal, queueMicrotask,
        navigator: { locks: { request: (name, options, task) => { locks.push(name); return task(); } } },
        setTimeout: (fn) => { timers.set(++timer, fn); return timer; },
        clearTimeout: (id) => timers.delete(id),
        setInterval() {},
        confirm: (message) => { (w.confirmed || []).push(message); return true; },
    });
    // 存檔流程用同一組假的計時器與鎖
    runInContext(readFileSync(join(__dirname, '../../shared/sync-doc.js'), 'utf8'), context);
    window.MSSync = context.MSSync;
    runInContext(readFileSync(join(__dirname, '../script.js'), 'utf8'), context);
    events.get('DOMContentLoaded')();
    await Promise.resolve();
    return {
        downloads, locks, element, clock,
        setEditing: (on) => { editing = on ? {} : null; },
        returnToTab: () => events.get('visibilitychange')(),
        signIn: (uid) => auth(uid ? { uid } : null),
        storageEvent: (key) => events.get('storage')({ key, newValue: w.store.get(key), storageArea: storage }),
        get saves() { return saves; },
        async flushSave() {
            // 存檔由流程層 (shared/sync-doc.js) 的 syncNow 排程；只跑呼叫當下已排好的 (失敗後新排的重試不在這次跑)
            for (const [id, fn] of [...timers]) {
                if (fn.name !== 'syncNow' || !timers.has(id)) continue;
                timers.delete(id);
                await fn();
            }
        },
    };
}

test('頁面收到其他分頁未上傳的修改會接手補存，同步完成的事件不會再寫一次', async () => {
    const w = world(fixture('a'));
    const page = await browserTab(w);
    await page.signIn('u');
    const other = tab(w).login();
    other.edit((d) => { d.settings.staminaPerGame = 90; });
    page.storageEvent(keys.data);
    assert.equal(page.element('globalStaminaPerGame').value, 90);
    await page.flushSave();
    assert.equal(w.cloud.settings.staminaPerGame, 90);
    assert.equal(page.saves, 1);
    page.storageEvent(keys.stamp);
    await page.flushSave();
    assert.equal(page.saves, 1);
    assert.deepEqual(page.locks, ['ms.bond.cloud', 'ms.bond.cloud']);
});

test('頁面載入期間不寫雲端，發現別分頁存了新版本會重讀一次', async () => {
    const w = world(fixture('a'));
    const other = tab(w).login();
    let reads = 0, finish;
    const page = await browserTab(w, (_, doc) => {
        if (++reads > 1) return Promise.resolve(doc());
        const old = doc();
        return new Promise((resolve) => { finish = () => resolve(old); });
    });
    const loading = page.signIn('u');
    const input = page.element('globalStaminaPerGame');
    input.value = 90;
    input.listeners.get('change')({ target: input });
    await page.flushSave();
    assert.equal(page.saves, 0);
    other.edit((d) => { d.accounts[0].level = 300; });
    other.save();
    finish();
    await loading;
    assert.equal(reads, 2);
    assert.deepEqual(levels(JSON.parse(w.store.get(keys.data))), [300]);
    assert.equal(JSON.parse(w.store.get(keys.data)).settings.staminaPerGame, 90);
});

test('頁面直接切換登入帳號會備份前一個帳號的刪光並清除對應', async () => {
    const w = world(fixture('a'));
    const page = await browserTab(w, (path, doc) => Promise.resolve(path[3] === 'other' ? doc(cloudDoc(fixture('b'))) : doc()));
    await page.signIn('u');
    const other = tab(w).login();
    other.edit((d) => { d.accounts = []; });
    await page.signIn('other');
    assert.equal(page.downloads.length, 1);
    assert.match(page.downloads[0], /^bond_local_backup_/);
    assert.equal(w.store.get(keys.lastUid), 'other');
    for (const key of [keys.base, keys.stamp, keys.emptied]) assert.equal(w.store.get(key), null);
    assert.deepEqual(ids(JSON.parse(w.store.get(keys.data))), ['b']);
});

test('重新登入套用刪光前下載雲端備份，同一份存檔時不重複下載', async () => {
    const w = world(withRoster('a'));
    const offline = tab(w).login();
    offline.edit((d) => { d.accounts = []; });
    const page = await browserTab(w);
    await page.signIn('u');
    assert.deepEqual(ids(w.cloud), ['a']);
    assert.equal(page.downloads.length, 1);
    assert.match(page.downloads[0], /^bond_cloud_backup_/);
    await page.flushSave();
    assert.deepEqual(ids(w.cloud), []);
    assert.equal(w.cloud.roster.length, 1);
    assert.equal(page.downloads.length, 1);
});

// 原本在 ui.test.js 用切出來的 checkCloudUpdate 測；檢查改由流程層排程後，改用整頁跑同樣五種情況
test('回到分頁：別台改過才重新載入，有沒上傳的修改、編輯視窗開著或剛查過就不查', async () => {
    const open = async () => {
        const w = world(fixture('a'));
        const log = { reads: 0 };
        const page = await browserTab(w, (_, doc) => { log.reads++; return Promise.resolve(doc()); });
        await page.signIn('u');
        log.reads = 0;
        page.clock.now += 61 * 1000;
        const otherDevice = (level) => { w.cloud = cloudDoc({ ...fixture('a'), accounts: [account('a', level)] }, w.cloud.version + 1); };
        const back = async () => { page.returnToTab(); for (let i = 0; i < 20; i++) await Promise.resolve(); };
        const shown = () => levels(JSON.parse(w.store.get(keys.data)));
        return { w, log, page, otherDevice, back, shown };
    };
    const changed = await open();
    changed.otherDevice(300);
    await changed.back();
    assert.deepEqual([changed.log.reads, changed.shown()], [1, [300]], '別台改過：讀一次並換成新內容');
    changed.otherDevice(400);
    await changed.back();
    assert.deepEqual([changed.log.reads, changed.shown()], [1, [300]], '剛查過：不再讀');
    changed.page.clock.now += 61 * 1000;
    await changed.back();
    assert.deepEqual([changed.log.reads, changed.shown()], [2, [400]], '隔夠久再回來：會再查');

    const same = await open();
    await same.back();
    assert.equal(same.log.reads, 1);
    assert.equal(same.page.element('toastText').textContent, '已載入雲端資料', '雲端沒變：不重新載入，不會再跳一次提示');
    same.page.element('toastText').textContent = '';
    same.page.clock.now += 61 * 1000;
    await same.back();
    assert.deepEqual([same.log.reads, same.page.element('toastText').textContent], [2, '']);

    const dirty = await open();
    dirty.w.failSave = true;
    const input = dirty.page.element('globalStaminaPerGame');
    input.value = 90;
    input.listeners.get('change')({ target: input });
    await dirty.page.flushSave();
    dirty.otherDevice(300);
    await dirty.back();
    assert.deepEqual([dirty.log.reads, dirty.shown()], [0, [100]], '有沒上傳的修改：不讀 (存檔那一步會合併)');

    const editing = await open();
    editing.page.setEditing(true);
    editing.otherDevice(300);
    await editing.back();
    assert.deepEqual([editing.log.reads, editing.shown()], [0, [100]], '編輯視窗開著：不讀');
});

test('存檔失敗後自動重試：不用再改一次或重新整理就會補傳', async () => {
    const w = world(fixture('a'));
    const page = await browserTab(w);
    await page.signIn('u');
    w.failSave = true;
    const input = page.element('globalStaminaPerGame');
    input.value = 90;
    input.listeners.get('change')({ target: input });
    await page.flushSave();
    assert.equal(page.element('cloudStatusText').textContent, '儲存失敗，修改先存在本機');
    assert.equal(w.cloud.settings.staminaPerGame, 60);
    w.failSave = false;
    await page.flushSave();   // 流程層排的重試
    assert.equal(w.cloud.settings.staminaPerGame, 90);
    assert.equal(page.element('cloudStatusText').textContent, '已同步雲端');
    await page.flushSave();
    assert.equal(page.saves, 2, '成功後不再重送');
});

test('讀不到雲端後自動重試：連上就載入，並補傳這段期間的修改', async () => {
    const w = world(fixture('a'));
    tab(w).login();
    let offline = true, reads = 0;
    const page = await browserTab(w, (_, doc) => { reads++; return offline ? Promise.reject(new Error('離線')) : Promise.resolve(doc()); });
    await page.signIn('u');
    assert.equal(page.element('cloudStatusText').textContent, '讀不到雲端，修改先存在本機');
    const input = page.element('globalStaminaPerGame');
    input.value = 90;
    input.listeners.get('change')({ target: input });
    page.element('toastText').textContent = '';
    await page.flushSave();   // 背景重試：還是讀不到，不再跳一次錯誤
    assert.deepEqual([reads, page.saves, page.element('toastText').textContent], [2, 0, '']);
    w.cloud = cloudDoc({ ...fixture('a'), accounts: [account('a', 300)] }, 2);   // 這段期間別台也改了
    offline = false;
    await page.flushSave();   // 背景重試：讀到了
    await page.flushSave();   // 載入後排的存檔
    assert.deepEqual([levels(w.cloud), w.cloud.settings.staminaPerGame], [[300], 90]);
    assert.equal(page.element('cloudStatusText').textContent, '已同步雲端');
});

test('載入備份的摘要：略過的與等級看不懂的都算到，含文字數字與舊格式名單', () => {
    const raw = { accounts: [{ id: 'a', name: 'A', level: '500' }, { id: 'b', name: 'B', level: 800 }, null],
        roster: [{ id: 'p', name: '舊格式', level: '高' }, { id: 'q', members: [{ id: 'm', name: '新', level: 700 }, { id: 'n', name: '壞', level: 0 }] }] };
    const next = S.sanitizeLocalData(raw);
    assert.deepEqual(S.importSummary(raw, next), { accounts: 2, members: 3, skipped: 1, badLevels: 3 });
    assert.equal(next.accounts[0].level, 1);
});

test('登出按鈕已下載待同步的刪光備份，登入觀察器不重複下載', async () => {
    const w = world(fixture('a'));
    const page = await browserTab(w);
    await page.signIn('u');
    tab(w).login().edit((d) => { d.accounts = []; });
    w.failSave = true;
    await page.element('logout-btn').listeners.get('click')();
    assert.equal(page.downloads.length, 1);
    assert.match(page.downloads[0], /^bond_local_backup_/);
    assert.match(page.element('toastText').textContent, /刪除全部帳號.*還沒上傳/);
    assert.equal(w.store.get(keys.lastUid), null);
    assert.deepEqual(ids(w.cloud), ['a']);
});

test('H03 不可誤判：帳號空了卻沒有記號，登入前新增帳號也不會刪掉雲端的帳號', () => {
    const w = world(withRoster('a', 'b'));
    const a = tab(w).login();
    a.edit((d) => { d.accounts = []; });
    w.storage.delete(keys.emptied);
    const b = tab(w);
    b.uid = 'u';
    b.edit((d) => { d.accounts.push(account('c')); });
    b.login();
    assert.deepEqual(ids(b.data), ['a', 'b']);
    assert.deepEqual(ids(b.loaded.unsyncedLocal), ['c']);
});

test('H03 不可誤判：登入的是別的帳號時清空，原帳號的雲端不會被刪', () => {
    const w = world(fixture('a', 'b'));
    tab(w).login();
    const t = tab(w);
    t.uid = 'other';   // 登入 other、雲端還沒載入
    assert.equal(t.edit((d) => { d.accounts = []; }).localOnlyWipe, true);
    t.edit((d) => { d.accounts.push(account('c')); });
    const again = tab(w).login('u');
    assert.deepEqual(ids(again.data), ['a', 'b']);
    assert.deepEqual(ids(again.loaded.unsyncedLocal), ['c']);
});

test('雲端文件不存在、本機有資料：保留本機並重新上傳，不當成雲端是空的', async () => {
    const w = world(fixture('a'));
    tab(w).login();
    w.cloud = null;
    const page = await browserTab(w);
    await page.signIn('u');
    assert.deepEqual(ids(JSON.parse(w.store.get(keys.data))), ['a']);
    await page.flushSave();
    assert.deepEqual(ids(w.cloud), ['a']);
});

test('連線中刪光、雲端沒被別人改過：直接同步，不下載備份', async () => {
    const w = world(fixture('a'));
    const page = await browserTab(w);
    await page.signIn('u');
    tab(w).login().edit((d) => { d.accounts = []; });
    page.storageEvent(keys.emptied);
    await page.flushSave();
    assert.deepEqual(ids(w.cloud), []);
    assert.equal(page.downloads.length, 0);
});

test('載入雲端失敗時，脫鉤的分頁接回本機資料，之後的修改存得進這台電腦', async () => {
    const w = world(fixture('a'));
    tab(w).login();
    const page = await browserTab(w, () => Promise.reject(new Error('離線')));
    w.storage.delete(keys.lastUid);   // 別的分頁登出
    w.storage.delete(keys.data);
    await page.signIn('u');
    const input = page.element('globalStaminaPerGame');
    input.value = 90;
    input.listeners.get('change')({ target: input });
    assert.equal(JSON.parse(w.store.get(keys.data)).settings.staminaPerGame, 90);
});

// ---------------- 獨立審查找到的情況 ----------------
test('舊版分頁沒登入時清空 (沒有記號)：這分頁不當成刪光，之後新增也不會刪掉雲端的帳號', () => {
    const w = world(fixture('a', 'b'));
    const a = tab(w).login();
    w.storage.set(keys.data, JSON.stringify(fixture()));
    w.storage.set(keys.unsynced, '1');
    a.pull();
    assert.deepEqual(ids(a.data), ['a', 'b']);
    a.edit((d) => { d.accounts.push(account('c')); });
    a.save();
    assert.deepEqual(ids(w.cloud), ['a', 'b', 'c']);
});

test('兩台裝置各刪一個、合起來刪光：會同步，套用前下載雲端備份', async () => {
    const w = world(fixture('a', 'b'));
    tab(w).login().edit((d) => { d.accounts.shift(); });
    w.cloud = cloudDoc(fixture('a'), 2);
    const page = await browserTab(w);
    await page.signIn('u');
    assert.match(page.downloads[0], /^bond_cloud_backup_/);
    await page.flushSave();
    assert.deepEqual(ids(w.cloud), []);
    assert.equal(w.store.get(keys.emptied), null);
});

test('第一個帳號上傳途中刪掉它：重整後仍會同步刪除', () => {
    const w = world(fixture());
    const a = tab(w).login();
    a.edit((d) => { d.accounts.push(account('a')); });
    a.save(() => { a.edit((d) => { d.accounts = []; }); });
    assert.equal(a.state.isPendingWipe(a.data), true);
    const b = tab(w).login();
    b.save();
    assert.deepEqual(ids(w.cloud), []);
});

test('兩分頁在事件到達前各刪一個、合起來刪光：刪除都留著', () => {
    const w = world(fixture('a', 'b'));
    const a = tab(w).login(), b = tab(w).login();
    a.edit((d) => { d.accounts = d.accounts.filter((x) => x.id !== 'a'); });
    b.edit((d) => { d.accounts = d.accounts.filter((x) => x.id !== 'b'); });
    assert.equal(b.state.isPendingWipe(b.data), true);
    const c = tab(w).login();
    c.save();
    assert.deepEqual(ids(w.cloud), []);
});

test('未登入的分頁收到別分頁的有效刪光後改設定：不會解除別人的刪除', () => {
    const w = world(fixture('a'));
    const a = tab(w).login(), b = tab(w);
    a.edit((d) => { d.accounts = []; });
    assert.equal(b.edit((d) => { d.settings.staminaPerGame = 90; }).localOnlyWipe, false);
    const c = tab(w).login();
    c.save();
    assert.deepEqual(ids(w.cloud), []);
    assert.equal(w.cloud.settings.staminaPerGame, 90);
});

test('未登入的分頁刪光、同時別分頁新增：解除對應，不會刪掉雲端的帳號', () => {
    const w = world(fixture('a'));
    const a = tab(w).login(), b = tab(w);
    a.edit((d) => { d.accounts.push(account('c')); });
    assert.equal(b.edit((d) => { d.accounts = []; }).localOnlyWipe, true);
    assert.deepEqual(ids(tab(w).login().data), ['a']);
});

test('頁面開著時雲端文件不見：存檔寫回這台的內容，不當成別台刪光', () => {
    const w = world(fixture('a', 'b'));
    const a = tab(w).login();
    w.cloud = null;
    a.edit((d) => { d.accounts[0].level = 200; });
    a.save();
    assert.deepEqual(levels(w.cloud), [200, 100]);
    assert.equal(w.cloud.version, 2);
    assert.equal(a.state.isDirty(a.data), false);
});

test('載入時一直有別分頁在存：不套用舊快照，版本不倒退', async () => {
    const w = world(fixture('a'));
    const other = tab(w).login();
    const page = await browserTab(w, (_, doc) => {
        const old = doc(w.cloud);
        other.edit((d) => { d.accounts[0].level++; });
        other.save();
        return Promise.resolve(old);
    });
    await page.signIn('u');
    assert.equal(JSON.parse(w.store.get(keys.stamp)).version, w.cloud.version);
    assert.deepEqual(levels(JSON.parse(w.store.get(keys.data))), levels(w.cloud));
});

test('雲端沒有文件、只改過設定：登入後保留並上傳', async () => {
    const w = world();
    const local = fixture();
    local.settings.staminaPerGame = 90;
    w.storage.set(keys.data, JSON.stringify(local));
    const page = await browserTab(w);
    await page.signIn('u');
    await page.flushSave();
    assert.equal(w.cloud.settings.staminaPerGame, 90);
});

test('解除對應後登入別的帳號 (雲端沒有文件)：上傳前先問；沒有對應過就不問', async () => {
    for (const known of [true, false]) {
        const w = world(fixture('a'));
        const first = tab(w).login();
        first.uid = null;
        first.edit((d) => { d.accounts = []; });
        first.edit((d) => { d.accounts.push(account('c')); });
        if (!known) w.storage.delete('bond_detached_uid_v1');
        w.cloud = null;
        w.confirmed = [];
        const page = await browserTab(w);
        await page.signIn('other');
        assert.equal(w.confirmed.length, known ? 1 : 0);
        assert.equal(w.store.get('bond_detached_uid_v1'), null);
    }
});

test('刪光沒上傳、登入失效後改登入別的帳號：下載備份並說明', async () => {
    const w = world(fixture('a'));
    tab(w).login().edit((d) => { d.accounts = []; });
    const page = await browserTab(w, (path, doc) => Promise.resolve(doc(cloudDoc(fixture('b')))));
    await page.signIn('other');
    assert.equal(page.downloads.length, 1);
    assert.match(page.element('toastText').textContent, /刪除全部帳號.*還沒上傳/);
    assert.deepEqual(ids(JSON.parse(w.store.get(keys.data))), ['b']);
});

test('脫鉤的分頁離線修改：存不進雲端與本機時下載備份並說明', async () => {
    const w = world(fixture('a'));
    const page = await browserTab(w);
    await page.signIn('u');
    w.storage.delete(keys.lastUid);
    w.failSave = true;
    w.fail = 'bond_parked_v1_u';   // 這台電腦也存不進去
    const input = page.element('globalStaminaPerGame');
    input.value = 90;
    input.listeners.get('change')({ target: input });
    await page.flushSave();
    assert.match(page.downloads[0], /^bond_local_backup_/);
    assert.match(page.element('cloudStatusText').textContent, /這台電腦也沒存到/);
});

test('別分頁上傳後又刪光 (已同步或還沒同步)，這分頁之後才併入：照樣採用刪除，不復活', () => {
    for (const synced of [false, true]) {
        const w = world(fixture('a'));
        const a = tab(w).login(), b = tab(w).login();
        a.edit((d) => { d.accounts[0].level = 200; });
        a.save();
        a.edit((d) => { d.accounts = []; });
        if (synced) a.save();
        b.edit((d) => { d.settings.staminaPerGame = 90; });
        assert.deepEqual(ids(b.data), []);
        b.save();
        assert.deepEqual(ids(w.cloud), []);
        assert.equal(w.cloud.settings.staminaPerGame, 90);
    }
});

test('別分頁上傳後，舊版分頁清空本機 (沒有記號)：擋下空資料時基準不先換，不會刪掉別分頁上傳的修改', () => {
    const w = world(fixture('a', 'b'));
    const a = tab(w).login(), b = tab(w).login();
    b.edit((d) => { d.accounts[0].level = 300; d.accounts.push(account('c')); });
    b.save();
    w.storage.set(keys.data, JSON.stringify(fixture()));
    w.storage.set(keys.unsynced, '1');
    a.pull();
    a.edit((d) => { d.settings.staminaPerGame = 90; });
    a.save();
    assert.deepEqual(ids(w.cloud), ['a', 'b', 'c']);
    assert.deepEqual(levels(w.cloud), [300, 100, 100]);
    assert.equal(w.cloud.settings.staminaPerGame, 90);
});

test('持有角色清單的備份 (有 accounts、units，沒有 roster) 不能當成羈絆備份', () => {
    assert.equal(S.sanitizeLocalData({ accounts: [{ id: 'a', name: '大號' }], units: { a: [] } }), null);
    assert.ok(S.sanitizeLocalData({ accounts: [account('a')] }));
    assert.ok(S.sanitizeLocalData({ accounts: [account('a')], roster: [], units: {} }));
});

test('先用後登入、雲端也有：問要用哪一份，沒留下的那份先下載；回答前不寫雲端', async () => {
    for (const answer of ['cloud', 'local']) {
        const w = world(fixture('a'));
        w.store.set(keys.data, JSON.stringify(fixture('b')));
        w.store.set(keys.unsynced, '1');
        const asked = [];
        let page;
        w.ask = async (sides) => { asked.push(sides); await page.flushSave(); assert.equal(page.saves, 0, '回答前不寫雲端'); return answer; };
        page = await browserTab(w);
        await page.signIn('u');
        await page.flushSave();
        assert.equal(asked.length, 1);
        assert.deepEqual([asked[0].local.count, asked[0].cloud.count], ['1 個帳號', '1 個帳號']);
        const want = answer === 'local' ? ['b'] : ['a'];
        assert.deepEqual([ids(JSON.parse(w.store.get(keys.data))), ids(w.cloud)], [want, want]);
        assert.equal(page.downloads.length, 1);
        assert.match(page.downloads[0], answer === 'local' ? /cloud_backup/ : /local_backup/);
    }
});

test('先用後登入：回答前換了帳號就什麼都不動；這台沒資料或內容一樣就不問', async () => {
    const w = world(fixture('a'));
    w.store.set(keys.data, JSON.stringify(fixture('b')));
    w.store.set(keys.unsynced, '1');
    let page, asked = 0;
    w.ask = async () => { asked++; if (asked === 1) page.signIn(null); return 'local'; };
    page = await browserTab(w);
    await page.signIn('u');
    await page.flushSave();
    assert.equal(asked, 1);
    assert.deepEqual([ids(w.cloud), ids(JSON.parse(w.store.get(keys.data))), page.saves], [['a'], ['b'], 0]);   // 登出本來就會替沒上傳的修改多下載一份備份
    for (const local of [L.emptyData(), fixture('a')]) {
        const same = world(fixture('a'));
        same.store.set(keys.data, JSON.stringify(local));
        same.store.set(keys.unsynced, '1');
        same.ask = async () => assert.fail('不該問');
        await (await browserTab(same)).signIn('u');
        assert.deepEqual(ids(same.cloud), ['a']);
    }
});

test('先用後登入：等待回答期間別台改了雲端，就拿最新的再問一次，備份與取代都以最新的為準', async () => {
    const w = world(fixture('a'));
    w.store.set(keys.data, JSON.stringify(fixture('b')));
    w.store.set(keys.unsynced, '1');
    let asked = 0;
    w.ask = async () => { if (++asked === 1) w.cloud = cloudDoc(fixture('a', 'c'), 2); return 'local'; };
    const page = await browserTab(w);
    await page.signIn('u');
    await page.flushSave();
    assert.equal(asked, 2);
    assert.deepEqual(ids(w.cloud), ['b']);
    assert.equal(page.downloads.length, 1);
});

test('先用後登入：這台只有隊友、沒有帳號時不問，用雲端並備份這台的', async () => {
    const w = world(fixture('a'));
    w.store.set(keys.data, JSON.stringify(withRoster()));
    w.store.set(keys.unsynced, '1');
    w.ask = async () => assert.fail('不該問');
    const page = await browserTab(w);
    await page.signIn('u');
    await page.flushSave();
    assert.deepEqual([ids(w.cloud), ids(JSON.parse(w.store.get(keys.data)))], [['a'], ['a']]);
    assert.match(page.downloads[0], /local_backup/);
});
