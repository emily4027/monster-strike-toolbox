// 分頁與雲端的三方合併 (瀏覽器：BondTabSync；Node：require)
(function (root) {
    'use strict';
    const Shared = typeof module !== 'undefined' && module.exports ? require('../shared/shared.js') : root.MSShared;
    const L = typeof module !== 'undefined' && module.exports ? require('./bond.js') : root.BondLogic;
    const keys = {
        data: 'bond_tracker_data_v1', lastUid: 'bond_last_uid_v1', unsynced: 'bond_unsynced_v1',
        base: 'bond_sync_base_v1_', stamp: 'bond_sync_stamp_v1_', emptied: 'bond_emptied_v1',
        edit: 'bond_signed_edit_v1',      // 登入著、還沒載入到雲端時改的：{ uid 誰改的, before 改之前這台電腦自己的資料, line }
        line: 'bond_line_v1',             // localStorage 裡的資料是哪一批 (見 shared.js 的 parkedSlot)
        origin: 'bond_detached_uid_v1',   // 解除對應前屬於哪個帳號 (只用來決定上傳前要不要先問)
    };
    const clone = (d) => JSON.parse(JSON.stringify(d));
    const hasAnyData = (d) => d.accounts.length > 0 || d.roster.length > 0;
    const isWiped = (base, d) => !!base && ((base.accounts.length > 0 && d.accounts.length === 0)
        || (hasAnyData(base) && !hasAnyData(d)));

    function sanitizeLocalData(raw) {
        if (!raw || !Array.isArray(raw.accounts)) return null;
        // 持有角色清單的備份也有 accounts，但沒有隊友名單：當成羈絆備份載入會把資料清空
        if (raw.units && !Array.isArray(raw.roster)) return null;
        if (Shared?.sizeProblem?.('bond', raw)) return null;   // 多到頁面會停住：當作不能用的資料
        const data = L.sanitizeData(raw);
        return raw.accounts.length > 0 && data.accounts.length === 0 ? null : data;
    }

    // 載入備份前給使用者看的內容：幾個帳號、幾位隊友，以及壞掉被略過或被改成預設值的有幾筆
    function importSummary(raw, next) {
        const list = (value) => (Array.isArray(value) ? value : []);
        const members = (roster) => list(roster).reduce((n, p) => n + (Array.isArray(p?.members) ? p.members.length : 1), 0);
        // 和 sanitizeData 同一條規則：不是範圍內的整數 (含文字的 "500") 都會變成 1
        const badLevel = (row) => !!row && typeof row === 'object' && !(Number.isInteger(row.level) && row.level >= L.LEVEL_MIN && row.level <= L.LEVEL_MAX);
        return {
            accounts: next.accounts.length,
            members: members(next.roster),
            skipped: Math.max(0, list(raw.accounts).length - next.accounts.length) + Math.max(0, members(raw.roster) - members(next.roster)),
            badLevels: list(raw.accounts).filter(badLevel).length
                + list(raw.roster).flatMap((p) => (Array.isArray(p?.members) ? p.members : [p])).filter(badLevel).length,
        };
    }

    function parse(raw) {
        try { return JSON.parse(raw); } catch (e) { return null; }
    }
    function parseStamp(raw) {
        const s = parse(raw);
        return s && Number.isInteger(s.version) && (s.updatedAt === null || Number.isFinite(s.updatedAt)) ? s : null;
    }

    function resolveCloudLoad({ local, base, cloud, hasEdits, pendingWipe, today }) {
        const wiped = !!pendingWipe && isWiped(base, local);
        const pending = hasEdits && (base ? (!isWiped(base, local) || wiped) : hasAnyData(local));
        if (pending && base) {
            const merge = L.mergeData(base, local, cloud);
            const data = L.normalizeData(merge.data, today).data;
            // 兩台裝置各刪一部分、合起來刪光也算
            return { data, merge, changes: L.countChanges(base, local),
                wiped: wiped || isWiped(cloud, data), unsyncedLocal: null };
        }
        const needsBackup = hasAnyData(local) && (pending || isWiped(base, local));
        return { data: L.normalizeData(cloud, today).data, merge: null, changes: 0,
            wiped: false, unsyncedLocal: needsBackup ? local : null };
    }

    function resolveCloudWrite({ data, knownStamp, base, snapshot, today }) {
        const current = L.cloudStampOf(data);
        // 雲端文件不見了：不能當成「別台把資料都刪了」，直接寫回這台的內容 (版本接著往上加)
        if (!data) return { written: snapshot, merge: null, version: (knownStamp ? knownStamp.version : 0) + 1 };
        if (L.sameStamp(current, knownStamp)) return { written: snapshot, merge: null, version: current.version + 1 };
        const remote = L.sanitizeData(data);
        const merge = L.mergeData(base || L.emptyData(), snapshot, remote);
        return { written: L.normalizeData(merge.data, today).data, merge, remote, version: current.version + 1 };
    }

    function createTabState({ store, today = L.getGameDate }) {
        let owner = null;
        let base = null;
        let stamp = null;
        let stampRaw = null;
        let lastRaw = null;
        let lastData = L.emptyData();
        let edited = false;
        let detachedDirty = false;
        let pendingWipe = false;
        let exportedRaw = null;
        let problem = '';     // 這台電腦的資料為什麼不能顯示 (太多)
        let line = null;      // 這個分頁的資料是哪一批
        let signed = null;    // 登入著、還沒載入到雲端就改了：{ uid, before, line }
        let user;            // 這一頁登入的是誰：localStorage 裡別人登入時改的不能拿來用
        let source = null;    // 上次讀寫的是哪一份 (localStorage 的哪一批、收起來的哪一份)
        let forgets = 0;     // 退回雲端內容幾次 (見 forgetSettled)；上傳期間變了，送出的那份就不是現在內容的起點
        let stale = false;    // 畫面少了別的頁已上傳的內容，要再讀一次雲端
        let lostAside = false; // 收起來的那份寫不進去 (空間滿)：修改只在這個分頁的記憶體
        let settled = false;  // 收起來的那份是這個分頁自己上傳完拿掉的

        const localOwner = () => store.get(keys.lastUid) || null;
        const attached = () => localOwner() === owner && (signed ? editor()?.line === signed.line : !(user !== undefined && !owner && editor() && editor().uid !== user));
        const parked = Shared?.parkedSlot?.('bond', { get: store.get, set: (key, value) => store.set(key, value), remove: (key) => store.del(key) }) || null;

        // 這個分頁還登入著，localStorage 卻被別的頁清掉、換人了：改成讀寫收起來的那一份 (同一批的分頁共用)，規則都一樣。
        // 關掉再開、換人登入都還在；上傳成功就拿掉
        const who = () => (owner !== null ? owner : signed && signed.uid);
        const aside = () => !!parked && !!line && !!who() && !attached();
        const here = () => attached() || aside();
        const stored = () => attached() || (aside() && !lostAside);   // 修改有存在這台電腦
        const fieldOf = (key) => ({ [keys.data]: 'data', [keys.unsynced]: 'unsynced', [keys.emptied]: 'emptied',
            [keys.base + who()]: 'base', [keys.stamp + who()]: 'stamp' })[key];
        const side = {
            get: (key) => parked.find(who(), line)?.[fieldOf(key)] ?? null,
            set: (key, value) => parked.put(who(), line, { before: signed ? signed.before : null, [fieldOf(key)]: value }),
            del: (key) => !parked.find(who(), line) || parked.put(who(), line, { [fieldOf(key)]: null }),
        };
        const box = () => (aside() ? side : store);
        // 拿掉自己的那一份。之後又出現就是別的分頁從它的起點重新建的，要當成沒看過
        const dropOwn = () => { parked.drop(who(), line); settled = true; source = null; };
        const isOlder = (other) => !!other && !!stamp && other.version < stamp.version;
        // 以前存的還沒有編號就補一個
        function lineOf() {
            const saved = store.get(keys.line);
            if (saved || !parked) return saved;
            const next = parked.newLine();
            return store.set(keys.line, next) ? next : null;
        }
        const mark = () => owner + '|' + (stampRaw || '');
        const normalize = (d) => L.normalizeData(d, today()).data;
        const unsynced = () => box().get(keys.unsynced) === '1';
        const set = (key, value) => box().get(key) === value || (value === null ? box().del(key) : box().set(key, value));

        // 先解開帳號對應；清除資料時，其他分頁就不會把它當成一次刪除。
        function detach(uid, clearData) {
            if (localOwner() !== uid || !store.del(keys.lastUid)) return false;
            if (clearData) {
                store.del(keys.data);
                store.del(keys.origin);
            } else store.set(keys.origin, uid);
            store.del(keys.base + uid);
            store.del(keys.stamp + uid);
            store.del(keys.unsynced);
            store.del(keys.emptied);
            store.del(keys.line);
            return true;
        }

        function editor() {
            const edit = localOwner() ? null : parse(store.get(keys.edit));
            return edit && typeof edit.uid === 'string' ? edit : null;
        }
        function noteEditor(uid) {
            if (!uid || localOwner()) return;
            if (!editor()) {
                const raw = store.get(keys.data);
                const clean = sanitizeLocalData(parse(raw));
                const before = clean && !L.sameData(normalize(clean), L.emptyData()) ? raw : null;
                store.set(keys.edit, JSON.stringify({ uid, before, line: parked ? parked.newLine() : null }));
            }
            signed = editor();
            line = signed && signed.line;
        }

        function open() {
            signed = null;
            settled = lostAside = stale = false;
            owner = localOwner();
            const raw = store.get(keys.data);
            const clean = sanitizeLocalData(parse(raw));
            problem = clean ? '' : Shared?.sizeProblem?.('bond', parse(raw)) || '';
            if (raw !== null && !clean) store.set(keys.data + '_corrupt_backup', raw);
            if (!clean && owner && store.get(keys.base + owner) !== null) {
                detach(owner, false);
                owner = localOwner();
            }
            stampRaw = owner ? store.get(keys.stamp + owner) : null;
            base = owner && clean ? sanitizeLocalData(parse(store.get(keys.base + owner))) : null;
            stamp = base ? parseStamp(stampRaw) : null;
            // 帳號不見了卻沒有刪光記號 (舊版留下、記號沒寫成)：不再算是這個帳號的資料，
            // 否則之後新增一個帳號，其他帳號就會被當成刪除
            if (clean && isWiped(base, clean) && !matchesStoredWipe(clean)) {
                const wasUnsynced = unsynced();
                detach(owner, false);
                if (wasUnsynced) set(keys.unsynced, '1');
                owner = localOwner();
                base = stamp = stampRaw = null;
            }
            lastRaw = raw;
            lastData = normalize(clean || L.emptyData());
            edited = detachedDirty = false;
            pendingWipe = matchesStoredWipe(lastData);
            exportedRaw = null;
            if (!owner) signed = editor();
            line = owner ? lineOf() : signed && signed.line;
            source = 'l:' + line;
            return clone(lastData);
        }

        function matchesStoredWipe(data) {
            return !!owner && (stampRaw === null || !!stamp) && isWiped(base, data)
                && box().get(keys.emptied) === mark();
        }

        function isPendingWipe(data) {
            if (!owner || !pendingWipe || !isWiped(base, data)) return false;
            return !here() || (box().get(keys.stamp + owner) === stampRaw && matchesStoredWipe(data));
        }

        function adoptSync() {
            if (!owner) return;
            const raw = box().get(keys.stamp + owner);
            if (raw === stampRaw) return;
            const nextStamp = parseStamp(raw);
            const nextBase = sanitizeLocalData(parse(box().get(keys.base + owner)));
            if (!nextStamp || !nextBase || (stamp && nextStamp.version < stamp.version)) return;
            base = nextBase;
            stamp = nextStamp;
            stampRaw = raw;
        }

        const sideItem = () => (aside() ? parked.find(who(), line) : null);
        const sourceId = (item) => (aside() ? item && 'p:' + item.born : 'l:' + (owner ? lineOf() : signed && signed.line));
        // 上次那一批別的頁都處理好了 (上傳或併回)，而且現在那一份已經不是上次看到的
        const handedOver = (id) => !!parked && !!line && id !== source && parked.finished(line);

        // 這個分頁記過的都有人處理了，不能再拿舊內容上傳：退回上次的雲端內容，只留下還沒記進去的修改
        function forgetSettled(data) {
            edited = pendingWipe = false;
            detachedDirty = !L.sameData(data, lastData);
            settled = true;
            forgets++;
            if (!owner || !base) {
                if (owner) { base = clone(lastData); stamp = stampRaw = null; }
                else signed = { ...signed, before: lastRaw };
                return data;
            }
            const next = L.rebaseEdits(lastData, data, base);
            base = next.base;
            stale = true;
            return normalize(next.data);
        }

        function pull(data) {
            if (!here()) return { data, changed: false };
            const item = sideItem(), local = data;
            const id = sourceId(item), handed = handedOver(id);
            if (handed && !settled) data = forgetSettled(data);
            source = id;
            if (aside() && !item) return { data, changed: !L.sameData(local, data) };
            settled = false;
            if (aside()) { /* 編號不變 */ }
            else if (owner) line = lineOf();
            else if (!signed && user && editor()?.uid === user) {   // 同一個帳號的別的分頁先開始改的：算同一批
                signed = editor();
                line = signed.line;
                source = 'l:' + line;
            }
            const unchanged = () => ({ data, changed: !L.sameData(local, data) });
            const raw = box().get(keys.data);
            const remote = raw === lastRaw ? lastData : sanitizeLocalData(parse(raw));
            let merge = null;
            // 執行期間資料消失或損毀時保留記憶體中的副本。
            if (raw === null || !remote) return unchanged();
            const mine = { data, base }, other = owner && (raw !== lastRaw || handed)
                ? { data: remote, base: sanitizeLocalData(parse(box().get(keys.base + owner))), stamp: parseStamp(box().get(keys.stamp + owner)) } : null;
            const newer = !!other && isOlder(other.stamp);
            // 先採用新的基準與版本：別分頁刪光並同步完成後記號已清掉，要用新基準判斷
            const kept = [base, stamp, stampRaw];
            adoptSync();
            // 帳號全空卻沒有刪光記號 (例如舊版分頁沒登入時清空)：一樣保留記憶體，不當成刪光。
            // 正常的刪光是資料先寫、記號後寫，記號寫好會再併入一次
            if (raw !== lastRaw && !isWiped(base, data) && isWiped(base, remote) && !matchesStoredWipe(remote)) {
                [base, stamp, stampRaw] = kept;   // 資料沒跟上，基準與版本也不能先換
                return unchanged();
            }
            if (raw !== lastRaw || handed) {
                if (handed && other && mine.base && other.base && kept[1] && other.stamp) data = normalize(L.mergeCopies(mine, other, newer));
                else {
                    merge = L.mergeSeen(lastData, kept[0] || L.emptyData(), data, remote, other?.base || L.emptyData(), newer);
                    data = normalize(merge.data);
                }
                lastRaw = raw;
                lastData = clone(remote);
            }
            pendingWipe = isWiped(base, data) && matchesStoredWipe(remote);
            return { data, changed: !L.sameData(local, data), merge, local, remote };
        }

        // 資料 → 基準 → 版本 → 未上傳 → 刪光。資料沒寫成就停止；基準或版本沒寫成仍要寫未上傳，
        // 否則已存到本機的修改重新整理後會被當成已同步而消失 (資料新、基準舊不會造成誤刪)。
        function persist(data, dirty, wiped) {
            const raw = JSON.stringify(data);
            if (!set(keys.data, raw)) return false;
            lastRaw = raw;
            lastData = clone(data);
            const synced = !owner || !base || (set(keys.base + owner, JSON.stringify(base))
                && (!stamp || set(keys.stamp + owner, stampRaw)));
            if (!set(keys.unsynced, dirty ? '1' : null)) return false;
            if (!synced) { set(keys.emptied, null); return false; }
            return set(keys.emptied, wiped ? mark() : null);
        }

        // commit 已先整理本分頁的內容；pull 有合併時會再整理合併結果。
        function write(data, { before, userUid }) {
            const local = data;
            // 還在等雲端，別的分頁已經換掉 localStorage 的內容：自己另外收一份，載入後併回
            if (!here() && parked && userUid && !owner) {
                signed = { uid: userUid, before: lastRaw, line: parked.newLine() };
                line = signed.line;
            }
            const result = pull(data);
            data = result.data;
            // 這分頁自己刪光，或和別分頁剛做的刪除合起來刪光 (別分頁已有有效記號的不算這次刪的)
            const wipedHere = !isWiped(base, before) && isWiped(base, local);
            const deletedAll = wipedHere || (!isWiped(base, before) && !pendingWipe && isWiped(base, data));
            edited = true;
            let localOnlyWipe = false;
            // 未登入，或登入的不是這份資料的帳號：只刪這台電腦，不當成要刪雲端
            if (deletedAll && owner && userUid !== owner) {
                localOnlyWipe = true;
                if (attached()) detach(owner, false);
                owner = base = stamp = stampRaw = null;
                pendingWipe = false;
            }
            const wiped = isWiped(base, data) && !!owner
                && (isPendingWipe(data) || (userUid === owner && deletedAll));
            if (here()) {
                if (attached()) noteEditor(userUid);
                settled = false;
                const saved = persist(data, true, wiped);
                source = sourceId(sideItem());
                pendingWipe = saved && wiped;
                lostAside = !saved && aside();
                if (lostAside) detachedDirty = true;
            } else {
                pendingWipe = wiped;
                detachedDirty = true;
            }
            return { ...result, data, localOnlyWipe };
        }

        function setSync(newBase, newStamp) {
            base = clone(newBase);
            stamp = { ...newStamp };
            stampRaw = JSON.stringify(stamp);
        }

        // 呼叫端已併入其他分頁的修改，並完成帳號確認。
        function replaceForCloud(uid, data, newBase, newStamp, dirty, wiped) {
            const previous = localOwner();
            const previousRaw = store.get(keys.data);
            const other = previous && previous !== uid && store.get(keys.unsynced) === '1' ? storedFields(previous) : null;
            const edit = editor(), oldLine = store.get(keys.line);
            signed = null;
            line = null;
            settled = stale = false;
            owner = uid;
            setSync(newBase, newStamp);
            edited = detachedDirty = dirty;
            pendingWipe = dirty && !!wiped && isWiped(base, data);
            lastRaw = previousRaw;
            lastData = sanitizeLocalData(parse(previousRaw)) || L.emptyData();
            if (!set(keys.lastUid, uid)) return;
            set(keys.origin, null);
            if (persist(data, dirty, pendingWipe)) detachedDirty = false;
            else if (previous !== uid && attached() && lastRaw === previousRaw && previousRaw !== JSON.stringify(data)) {
                // 資料寫入失敗時，把資料原先的帳號對應還原。
                set(keys.lastUid, previous);
            }
            if (localOwner() !== uid) { line = parked && parked.newLine(); source = 'l:' + line; return; }
            set(keys.edit, null);
            if (parked) {
                if (other) parked.put(previous, oldLine || parked.newLine(), other);   // 前一個帳號還沒上傳的，留給它下次登入
                if (edit) parked.finish([edit.line]);
                if (previous !== uid) store.del(keys.line);
                line = lineOf();
                source = 'l:' + line;
            }
            if (previous && previous !== uid) { store.del(keys.base + previous); store.del(keys.stamp + previous); }
        }

        function commitCloudSave({ uid, snapshot, written, stamp: newStamp, data, mark: saved = forgets }) {
            if (saved !== forgets) snapshot = base || L.emptyData();
            let merge = null;
            // 上傳期間那一份已由別的頁接手：先算進這次的結果，再和別的頁的合併，才不會把剛上傳的當成被刪掉
            const handed = owner === uid && here() && handedOver(sourceId(sideItem())) && (!stamp || stamp.version <= newStamp.version);
            if (handed) {
                merge = L.mergeAfterCloudSave(base || L.emptyData(), snapshot, data, written);
                data = normalize(merge.data);
                setSync(written, newStamp);
            }
            const pulled = pull(data);
            data = pulled.data;
            const local = data;
            const wasWiped = isPendingWipe(data);
            if (!handed && owner === uid && (!stamp || stamp.version <= newStamp.version)) {
                if (pulled.changed || !L.sameData(written, snapshot)) {
                    merge = L.mergeAfterCloudSave(base || L.emptyData(), snapshot, data, written);
                    data = normalize(merge.data);
                }
                setSync(written, newStamp);
            }
            stale = false;
            const dirty = isDirtyAgainstBase(data);
            edited = dirty;
            // 快照還有帳號、存檔期間才刪光 (例如第一個帳號上傳途中刪掉) 也要留記號
            pendingWipe = dirty && isWiped(base, data) && (wasWiped || (owner === uid && !isWiped(base, snapshot)));
            if (here() && owner === uid) {
                if (!persist(data, dirty, pendingWipe) && aside()) detachedDirty = dirty;
                source = sourceId(sideItem());
                if (aside() && !dirty) dropOwn();
            } else detachedDirty = dirty;
            return { data, dirty, pulled, merge, local, remote: written };
        }

        const hasEdits = () => edited || detachedDirty || (here() && unsynced());
        const isDirtyAgainstBase = (data) => !base || !L.sameData(data, base);
        const isDirty = (data) => base ? isDirtyAgainstBase(data) : hasEdits();
        const hasLocalEdits = (data) => isDirtyAgainstBase(data) && hasEdits();
        const needsBackup = (data) => isDirty(data) && (hasAnyData(data) || isPendingWipe(data));

        const storedFields = (uid) => ({ data: store.get(keys.data) || '', base: store.get(keys.base + uid), stamp: store.get(keys.stamp + uid),
            emptied: store.get(keys.emptied), unsynced: '1' });

        // 登出、換帳號、重新讀取之前：把這個分頁還沒上傳的修改收起來，這個帳號下次載入雲端時併回。收好 (或不用收) 回傳 true
        function park(data, uid = who()) {
            if (!parked || !who() || who() !== uid || !line || !here()) return false;
            data = pull(data).data;
            if (!needsBackup(data)) {
                if (aside() && parked.find(who(), line)) parked.drop(who(), line);
                return true;
            }
            if (!persist(data, true, isPendingWipe(data))) return false;
            settled = false;
            source = sourceId(sideItem());
            return aside() || parked.put(who(), line, { ...storedFields(who()), before: signed ? signed.before : null });
        }
        // 使用者選了不要 (已下載備份)：自己的那一份也不留
        const discard = (uid) => { if (parked && who() === uid && line) dropOwn(); };

        function clear(uid) {
            const edit = editor();
            const gone = localOwner() === uid ? store.get(keys.line) : edit && edit.uid === uid && edit.line;
            // 裡面是別的分頁改的、還沒收起來的：先收好再清
            if (gone && gone !== line && parked && store.get(keys.unsynced) === '1' && !parked.finished(gone) && !parked.find(uid, gone)) {
                parked.put(uid, gone, { ...storedFields(uid), before: edit ? edit.before : null });
            }
            if (gone && parked && store.get(keys.unsynced) !== '1') parked.finish([gone]);
            if (edit && edit.uid === uid) {
                store.del(keys.edit);
                // 登入前就在這台的，還給這台
                if (edit.before) store.set(keys.data, edit.before);
                else { store.del(keys.data); store.del(keys.unsynced); }
            } else detach(uid, true);
            return open();
        }

        return { open, attached, stored, isStale: () => stale, forgets: () => forgets, setUser: (uid) => { user = uid || null; }, park, discard, pull, write, replaceForCloud, commitCloudSave, isDirty, hasLocalEdits, needsBackup, isPendingWipe, clear,
            baseFor: (uid) => owner && owner === uid ? base : null,
            getStamp: () => stamp,
            getProblem: () => problem,
            getOwner: () => owner,
            getHolder: who,
            getEditor: () => editor()?.uid ?? null,
            getOrigin: () => owner || store.get(keys.origin) || null,
            markExported: (data) => { exportedRaw = JSON.stringify(data); },
            alreadyExported: (data) => exportedRaw !== null && exportedRaw === JSON.stringify(data),
        };
    }

    const api = { keys, createTabState, resolveCloudLoad, resolveCloudWrite, isWiped, hasAnyData, sanitizeLocalData, importSummary };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.BondTabSync = api;
})(this);
