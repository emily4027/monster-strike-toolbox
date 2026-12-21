// 執行：node --test tests/
// 雲端同步：以帳號 / 羈絆 id 為單位的三方合併 (bond.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../bond.js');

const clone = (x) => JSON.parse(JSON.stringify(x));
const base = () => L.sanitizeData({
    settings: { staminaPerGame: 60 },
    accounts: [{
        id: 'a1', name: '主帳', level: 1500, createdAt: 1,
        bonds: [
            { id: 'b1', partnerGameName: '小明', partnerLevel: 1490, cycleCount: 3, createdAt: 1 },
            { id: 'b2', partnerGameName: '小華', partnerLevel: 1400, cycleCount: 5, createdAt: 2 },
        ],
        history: [],
    }],
});

test('版本比對', () => {
    const ts = (ms) => ({ toMillis: () => ms });
    assert.equal(L.sameStamp(L.cloudStampOf(null), L.cloudStampOf(null)), true);
    assert.equal(L.sameStamp(L.cloudStampOf({ version: 2, lastUpdated: ts(5) }), L.cloudStampOf({ version: 2, lastUpdated: ts(6) })), false);
});

test('兩台各改不同羈絆：兩邊都保留', () => {
    const b = base();
    const local = clone(b); local.accounts[0].bonds[0].cycleCount = 4;
    const remote = clone(b); remote.accounts[0].bonds[1].cycleCount = 6;
    const { data, conflicts } = L.mergeData(b, local, remote);
    assert.equal(conflicts, 0);
    assert.deepEqual(data.accounts[0].bonds.map((x) => x.cycleCount), [4, 6]);
});

test('同一段羈絆兩邊都改：以本機為準', () => {
    const b = base();
    const local = clone(b); local.accounts[0].bonds[0].cycleCount = 4;
    const remote = clone(b); remote.accounts[0].bonds[0].cycleCount = 9;
    const { data, conflicts } = L.mergeData(b, local, remote);
    assert.equal(conflicts, 1);
    assert.equal(data.accounts[0].bonds[0].cycleCount, 4);
});

test('本機結束羈絆、雲端改另一段：刪除與修改都保留', () => {
    const b = base();
    const local = clone(b);
    local.accounts[0].history.push({ ...local.accounts[0].bonds[0], endedAt: '2026-11-08' });
    local.accounts[0].bonds.splice(0, 1);
    const remote = clone(b); remote.accounts[0].bonds[1].partnerLevel = 1410;
    const { data } = L.mergeData(b, local, remote);
    assert.deepEqual(data.accounts[0].bonds.map((x) => x.id), ['b2']);
    assert.equal(data.accounts[0].bonds[0].partnerLevel, 1410);
    assert.equal(data.accounts[0].history.length, 1);
});

test('帳號被刪除：底下的羈絆一起消失', () => {
    const b = base();
    const local = clone(b); local.accounts = [];
    const { data } = L.mergeData(b, local, clone(b));
    assert.equal(data.accounts.length, 0);
});

test('sanitizeData：不合法的值改回預設', () => {
    const d = L.sanitizeData({ settings: { staminaPerGame: -1 }, accounts: [{ id: 'x', level: 'abc', bonds: [{ id: 'y', cycleCount: 25, partnerSocial: { platform: 'MySpace' } }] }] });
    assert.equal(d.settings.staminaPerGame, 60);
    assert.equal(d.accounts[0].level, 1);
    assert.equal(d.accounts[0].bonds[0].cycleCount, 0);
    assert.equal(d.accounts[0].bonds[0].partnerSocial.platform, '其他');
});

test('隊友名單也以 id 為單位合併', () => {
    const b = L.sanitizeData({ roster: [{ id: 'p1', name: '小明', level: 1400, createdAt: 1 }], accounts: [] });
    const local = clone(b); local.roster[0].members[0].level = 1450;
    const remote = clone(b); remote.roster.push({ id: 'person_p2', social: { platform: 'LINE', customPlatform: '', handle: '' }, note: '', createdAt: 2, members: [{ id: 'p2', name: '小華', level: 1000, createdAt: 2 }] });
    const { data } = L.mergeData(b, local, remote);
    assert.deepEqual(data.roster.map((p) => [p.id, p.members[0].level]), [['person_p1', 1450], ['person_p2', 1000]]);
});

test('隊友名單：雲端合併時舊格式和新格式的同一位玩家不會重複', () => {
    const oldFmt = { id: 'p1', name: '小明', level: 1400, social: { platform: 'LINE', customPlatform: '', handle: '' }, note: '', createdAt: 1 };
    const newFmt = { id: 'person_p1', social: { platform: 'LINE', customPlatform: '', handle: '' }, note: '', createdAt: 1, members: [{ id: 'p1', name: '小明', level: 1450, createdAt: 1 }] };
    const d = L.normalizeData({ settings: { staminaPerGame: 60 }, roster: [newFmt, oldFmt], accounts: [] }).data;
    assert.equal(d.roster.length, 1);
    assert.equal(d.roster[0].members.length, 1);
});

test('一邊羈完移到歷史、另一邊改同一段：合併後只留一份 (進度多的勝)', () => {
    const b = base();
    const local = clone(b);   // 裝置 A：羈完，從隊伍移到歷史
    const done = { ...local.accounts[0].bonds[0], cycleCount: 4, lastCompletedDate: '2026-11-08', endedAt: '2026-11-08' };
    local.accounts[0].bonds.splice(0, 1);
    local.accounts[0].history.push(done);
    const remote = clone(b); remote.accounts[0].bonds[0].gamesPlayed = 1;   // 裝置 B：同一天 +1 場
    const { data } = L.mergeData(b, local, remote);
    ['merge', 'normalize'].forEach((step) => {
        const acc = (step === 'merge' ? data : L.normalizeData(data, '2026-11-09').data).accounts[0];
        const inBonds = acc.bonds.filter((x) => x.id === 'b1').length;
        const inHist = acc.history.filter((x) => x.id === 'b1').length;
        assert.equal(inBonds + inHist, 1, step);
        assert.equal(inHist, 1, step);   // 進度多的歷史勝
    });
});

test('同一 id 進度相同：以歷史為準；隊伍進度較多：隊伍勝', () => {
    const mk = (bondCycle, histCycle) => {
        const d = base();
        d.accounts[0].bonds[0].cycleCount = bondCycle;
        d.accounts[0].history.push({ ...d.accounts[0].bonds[0], cycleCount: histCycle, endedAt: '2026-11-08' });
        return L.normalizeData(d).data.accounts[0];
    };
    let acc = mk(3, 3);
    assert.equal(acc.history.some((x) => x.id === 'b1'), true);
    assert.equal(acc.bonds.some((x) => x.id === 'b1'), false);
    acc = mk(5, 3);
    assert.equal(acc.bonds.some((x) => x.id === 'b1'), true);
    assert.equal(acc.history.some((x) => x.id === 'b1'), false);
});

test('自己帳號鏡射的羈絆也一致：兩邊各自去重後都在歷史', () => {
    const entry = (id, partner, extra) => ({ id, partnerAccountId: partner, partnerGameName: 'x', partnerLevel: 1, cycleCount: 4, totalCycles: 0, createdAt: 1, ...extra });
    const b = L.sanitizeData({ accounts: [
        { id: 'a1', name: 'A', level: 1500, createdAt: 1, bonds: [entry('x1', 'a2')], history: [] },
        { id: 'a2', name: 'B', level: 1500, createdAt: 2, bonds: [entry('x2', 'a1')], history: [] },
    ] });
    const local = clone(b);   // A 羈完：兩邊都進歷史
    const fin = (e) => ({ ...e, cycleCount: 5, lastCompletedDate: '2026-11-08', endedAt: '2026-11-08' });
    local.accounts.forEach((a) => { a.history.push(fin(a.bonds[0])); a.bonds = []; });
    const remote = clone(b); remote.accounts.forEach((a) => { a.bonds[0].gamesPlayed = 2; });   // B 同天各改一份
    const { data } = L.mergeData(b, local, remote);
    const n = L.normalizeData(data, '2026-11-09').data;
    n.accounts.forEach((a) => { assert.equal(a.bonds.length, 0); assert.equal(a.history.length, 1); });
    assert.equal(n.accounts[0].history[0].cycleCount, n.accounts[1].history[0].cycleCount);
});

test('合併訊息：有衝突才附上筆數', () => {
    assert.equal(L.conflictNote(0), '');
    assert.equal(L.conflictNote(2), '（2 筆兩邊都改過，採用這台的版本）');
});

test('載入雲端合併：衝突筆數和存檔路徑一致', () => {
    const b = base();
    const local = clone(b); local.accounts[0].bonds[0].cycleCount = 4; local.accounts[0].bonds[1].cycleCount = 7;
    const remote = clone(b); remote.accounts[0].bonds[0].cycleCount = 9;
    assert.equal(L.countChanges(b, local), 2);
    assert.equal(L.mergeData(b, local, remote).conflicts, 1);
});

test('別的分頁改本機資料：只有內容不同的寫入才算', () => {
    const KEY = 'bond_tracker_data_v1';
    const mine = JSON.stringify(base());
    assert.equal(L.isForeignLocalChange({ key: KEY, newValue: '{"x":1}' }, KEY, mine), true);
    assert.equal(L.isForeignLocalChange({ key: KEY, newValue: mine }, KEY, mine), false);       // 同一份雲端資料
    assert.equal(L.isForeignLocalChange({ key: KEY, newValue: null }, KEY, mine), false);       // 登出清除
    assert.equal(L.isForeignLocalChange({ key: null, newValue: null }, KEY, mine), false);      // 全部清空
    assert.equal(L.isForeignLocalChange({ key: 'bond_current_account_v1', newValue: 'a2' }, KEY, mine), false);
    assert.equal(L.isForeignLocalChange(null, KEY, mine), false);
});

const roster = (members) => [{ id: 'P', social: { platform: 'LINE', customPlatform: '', handle: 'ming' }, note: '', createdAt: 1, members }];
const member = (id, level = 100) => ({ id, name: '小明' + id, level, createdAt: 1 });
const withRoster = (members) => { const d = base(); d.roster = roster(members); return d; };

test('兩台各替同一位玩家加遊戲帳號：兩個都在；一邊改等級、一邊加帳號也都在', () => {
    const b = withRoster([member('m1')]);
    const local = clone(b); local.roster[0].members.push(member('m2'));
    const remote = clone(b); remote.roster[0].members.push(member('m3')); remote.roster[0].members[0].level = 120;
    const r = L.mergeData(b, local, remote);
    assert.deepEqual(r.data.roster[0].members.map((m) => [m.id, m.level]).sort(), [['m1', 120], ['m2', 100], ['m3', 100]]);
    assert.equal(r.conflicts, 0);
    assert.equal(L.countChanges(b, local), 1);
    assert.equal('playerId' in r.data.roster[0].members[0], false);
});

test('一邊刪了玩家：另一邊沒動就刪掉，另一邊替他加了帳號就留下新加的', () => {
    const b = withRoster([member('m1')]);
    const local = clone(b); local.roster = [];
    assert.equal(L.countChanges(b, local), 1);
    assert.equal(L.mergeData(b, local, clone(b)).data.roster.length, 0);
    const remote = clone(b); remote.roster[0].members.push(member('m2'));
    assert.deepEqual(L.mergeData(b, local, remote).data.roster.map((p) => [p.id, p.members.map((m) => m.id)]), [['P', ['m2']]]);
    // 兩邊各刪一個，一個都不剩
    const two = withRoster([member('m1'), member('m2')]);
    const x = clone(two); x.roster[0].members.shift();
    const y = clone(two); y.roster[0].members.pop();
    assert.equal(L.mergeData(two, x, y).data.roster.length, 0);
});

test('兩台各自第一次記同一位隊友：只留進度多的，算進遺失備份；沒有共同基準時不動', () => {
    const b = withRoster([member('m1')]);
    const add = (id, fields) => { const d = clone(b); d.accounts[0].bonds.push({ ...L.makeBond({ partnerPlayerId: 'm1' }, '2026-12-22', 5), id, ...fields }); return d; };
    const mine = (d) => d.accounts[0].bonds.concat(d.accounts[0].history).filter((x) => x.partnerPlayerId === 'm1').map((x) => x.id);
    let r = L.mergeData(b, add('L', { gamesPlayed: 2 }), add('R', { gamesPlayed: 1 }));
    assert.deepEqual([mine(r.data), r.lostLocal, r.lostRemote, r.duplicates], [['L'], 0, 1, 1]);
    r = L.mergeData(b, add('L', { gamesPlayed: 1 }), add('R', { gamesPlayed: 1 }));
    assert.deepEqual([mine(r.data), r.lostLocal, r.lostRemote], [['R'], 1, 0]);
    // 一台已經達成 (在歷史)，另一台還在打
    const done = clone(b); done.accounts[0].history.push({ ...L.makeBond({ partnerPlayerId: 'm1' }, '2026-12-22', 5), id: 'H', cycleCount: 1, lastCompletedDate: '2026-12-22', endedAt: '2026-12-22' });
    assert.deepEqual(mine(L.mergeData(b, add('L', { gamesPlayed: 2 }), done).data), ['H']);
    assert.equal(mine(L.mergeData(L.emptyData(), add('L'), add('R')).data).length, 2);
    // 只有一邊新增、或兩邊看到同一筆：照舊
    assert.deepEqual(mine(L.mergeData(b, add('L'), clone(b)).data), ['L']);
    assert.deepEqual(mine(L.mergeData(b, add('S', { gamesPlayed: 2 }), add('S', { gamesPlayed: 1 })).data), ['S']);
});

test('一台在名單補進度、另一台拉進隊伍開打：留在隊伍，場數和補的次數都在', () => {
    const b = withRoster([member('m1')]);
    const ref = { type: 'player', id: 'm1' };
    const local = clone(b); local.accounts[0] = L.setPairProgress(local.accounts[0], ref, { cycleCount: 5, totalCycles: 1, completedToday: false }, '2026-12-22', 5);
    const remote = clone(b); remote.accounts[0].bonds.push({ ...L.makeBond({ partnerPlayerId: 'm1' }, '2026-12-22', 5), id: 'R', gamesPlayed: 2 });
    for (const [x, y] of [[local, remote], [remote, local]]) {
        const r = L.mergeData(b, x, y);
        const mine = (list) => list.filter((e) => e.partnerPlayerId === 'm1');
        assert.deepEqual(mine(r.data.accounts[0].bonds).map((e) => [e.id, e.cycleCount, e.totalCycles, e.gamesPlayed]), [['R', 5, 1, 2]]);
        assert.equal(mine(r.data.accounts[0].history).length, 0);
        assert.equal(r.lostLocal + r.lostRemote, 0);
    }
});

test('重複的隊友被別台收掉後，這台又對舊的那筆打一場：不會又變成兩筆', () => {
    const empty = withRoster([member('m1')]);
    const at = (id, gamesPlayed) => { const d = clone(empty); d.accounts[0].bonds.push({ ...L.makeBond({ partnerPlayerId: 'm1' }, '2026-12-22', 5), id, gamesPlayed }); return d; };
    const r = L.mergeData(at('R', 0), at('R', 1), at('L', 2));
    assert.deepEqual(r.data.accounts[0].bonds.filter((e) => e.partnerPlayerId === 'm1').map((e) => e.id), ['L']);
    assert.equal(r.lostLocal, 1);
});
