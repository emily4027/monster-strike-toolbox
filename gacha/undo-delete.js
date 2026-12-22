// 刪除紀錄後的「復原」：判斷還能不能復原、角色怎麼還原 (純函式，不碰 DOM / Firebase)
// 瀏覽器：window.GachaUndoDelete；Node (測試)：require('./undo-delete.js')
(function (root) {
    'use strict';

    const { sameRecordSet } = typeof module !== 'undefined' && module.exports ? require('./sync.js') : root.GachaSync;

    // 刪除當下的狀態。after 是刪除並存檔後的全部紀錄；別的分頁剛好改了同一筆時紀錄會留著，這時回傳 null (不提供復原)
    function rememberDelete({ record, index, after, uid, owner }) {
        if (after.some(({ id }) => id === record.id)) return null;
        return { record: { ...record }, index, uid, owner, after: after.map((entry) => ({ ...entry })) };
    }

    // 紀錄和剛刪完時一模一樣、帳號也沒換過才可以復原；其他情況寧可不提供，避免蓋掉新的修改
    const canUndo = (undo, { records, uid, owner, attached }) => !!undo && attached
        && undo.uid === uid && undo.owner === owner && sameRecordSet(records, undo.after);

    // 這次刪除移到垃圾桶的角色。stamp 是這次寫入用的時間：別台同時丟掉的時間不同，不算在內
    function trashedBy(before, after, rid, stamp) {
        const owned = new Set(Object.values(before.units).flat()
            .filter(({ state, from }) => state === 'owned' && from?.rid === String(rid)).map(({ id }) => id));
        return Object.entries(after.units).flatMap(([accountId, list]) => list
            .filter((unit) => owned.has(unit.id) && unit.state === 'trashed' && unit.updatedAt === stamp)
            .map(({ id }) => ({ accountId, id, updatedAt: stamp })));
    }

    // 只還原「丟進垃圾桶後沒再動過」的角色；其他的 (已還原、改過、已清掉) 維持現狀，算進 skipped
    function restoreUnits(data, trashed, now) {
        const waiting = new Map(trashed.map((entry) => [JSON.stringify([entry.accountId, entry.id]), entry.updatedAt]));
        let restored = 0;
        const units = Object.fromEntries(Object.entries(data.units).map(([accountId, list]) => [accountId, list.map((unit) => {
            if (unit.state !== 'trashed' || waiting.get(JSON.stringify([accountId, unit.id])) !== unit.updatedAt) return unit;
            restored++;
            return { ...unit, state: 'owned', updatedAt: now };
        })]));
        return { data: restored ? { ...data, units } : data, restored, skipped: trashed.length - restored };
    }

    const api = { rememberDelete, canUndo, trashedBy, restoreUnits };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.GachaUndoDelete = api;
})(this);
