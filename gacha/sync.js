// =====================================================
// 雲端同步：版本比對與三方合併 (純函式，不碰 DOM / Firebase)
// 瀏覽器：window.GachaSync；Node (測試)：require('./sync.js')
// =====================================================
(function (root) {
    'use strict';
    const Shared = typeof module !== 'undefined' && module.exports ? require('../shared/shared.js') : root.MSShared;

    // 雲端文件的版本：version 每次寫入加 1；lastUpdated 一併比對，
    // 這樣還開著舊版網頁 (不會更新 version) 的分頁存檔時也偵測得到
    const cloudStampOf = (data) => ({
        version: data && Number.isInteger(data.version) ? data.version : 0,
        updatedAt: (data && data.lastUpdated && typeof data.lastUpdated.toMillis === 'function') ? data.lastUpdated.toMillis() : null
    });
    const sameStamp = (a, b) => !!a && !!b && a.version === b.version && a.updatedAt === b.updatedAt;

    // 比對紀錄內容時看 id 以外的所有欄位 (之後新增欄位也會一起比對)；
    // 物件的欄位順序不影響結果
    const stableStringify = (v) => {
        if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
        if (v && typeof v === 'object') {
            return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort()
                .map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
        }
        return JSON.stringify(v === undefined ? null : v);
    };
    const recordKey = (r) => { const { id, ...rest } = r; return stableStringify(rest); };
    const sameRecord = (a, b) => (a === undefined || b === undefined) ? a === b : recordKey(a) === recordKey(b);

    const sameSlot = (a, b) => a.date === b.date && a.event === b.event && a.account === b.account;

    // 兩份紀錄清單內容是否完全相同 (不看順序)
    function sameRecordSet(a, b) {
        if (a.length !== b.length) return false;
        const byId = new Map(a.map((r) => [r.id, r]));
        return b.every((r) => byId.has(r.id) && sameRecord(byId.get(r.id), r));
    }

    // ---- 送出但還沒確認的寫入 ----
    // 回應遺失或還沒到時，不知道有沒有寫成功。先記下送出的版本，之後讀到的雲端如果正好就是那一版，
    // 同步基準就是它：之後刪掉、改回去的才不會被當成別台的修改又合併回來。
    // 版本號、時間、內容三樣都一樣才算；別台接著改過就對不上，照原本的三方合併，不會誤刪別台的紀錄。
    // 只存內容的指紋：真的對上時，內容就是雲端那份
    const fingerprint = (records) => records.length + '-' + hashText(records.map((r) => r.id + recordKey(r)).sort().join('\n'));
    function hashText(text) {
        let a = 0xdeadbeef, b = 0x41c6ce57;
        for (let i = 0; i < text.length; i++) {
            const c = text.charCodeAt(i);
            a = Math.imul(a ^ c, 2654435761);
            b = Math.imul(b ^ c, 1597334677);
        }
        return (a >>> 0) + '-' + (b >>> 0);
    }
    // 送出的內容和這台的不同 (合併了別台的修改) 就不留指紋：這台還沒看過那些紀錄，拿來當基準會變成「這台刪掉的」
    const sentEntry = ({ version, updatedAt }, written, snapshot) =>
        ({ version, updatedAt, print: sameRecordSet(written, snapshot) ? fingerprint(written) : null });
    function isOwnWrite(sent, stamp, cloudRecords) {
        const same = sent.filter((entry) => entry.print !== null && sameStamp(entry, stamp));
        return same.length > 0 && same.some(({ print }) => print === fingerprint(cloudRecords));
    }

    // 記號的 tip 要對得上現在的紀錄，指紋才算數 (見 localTip)
    const trustedSent = (raw, records) => {
        let saved = null;
        try { saved = JSON.parse(raw); } catch (e) { /* 壞掉的當作沒有 */ }
        const list = saved && Array.isArray(saved.list) ? saved.list.filter((s) => s && Number.isInteger(s.version)) : [];
        return saved && saved.tip === hashText(records || '') ? list : list.map((s) => ({ ...s, print: null }));
    };

    // 本機相對於同步基準，改了幾筆 (新增 / 修改 / 刪除)
    function countChanges(base, local) {
        const baseById = new Map(base.map((r) => [r.id, r]));
        const localIds = new Set(local.map((r) => r.id));
        return local.filter((r) => !sameRecord(baseById.get(r.id), r)).length
            + base.filter((r) => !localIds.has(r.id)).length;
    }

    // 兩邊都改了同一筆：只有一邊改的欄位採用改的那邊，兩邊都改成不同內容的欄位以本機為準 (算一筆衝突)
    function mergeFields(base, local, remote) {
        const same = (a, b) => stableStringify(a) === stableStringify(b);
        const record = { ...local };
        let conflict = false;
        for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
            if (same(local[key], remote[key])) continue;
            if (same(local[key], base[key])) {
                if (remote[key] === undefined) delete record[key]; else record[key] = remote[key];
            } else if (!same(remote[key], base[key])) conflict = true;
        }
        return { record, conflict };
    }

    // 以紀錄 id 逐筆比較：
    //   只有一邊改了 (含刪除)      → 採用改了的那邊
    //   兩邊都改了同一筆           → 逐欄合併，同一欄都改了以本機 (正在存檔的這台) 為準
    //   一邊刪除、另一邊修改       → 保留修改後的紀錄
    //   兩邊新增的紀錄 id 剛好相同 → 兩筆都保留 (雲端那筆換新 id；只有這種情況會改 id)；
    //     但日期、活動、帳號都相同就是同一筆 (例如上傳成功但沒收到回應，之後又改過) → 以本機為準
    // 注意：果實分配用紀錄 id 記住匯入來源，其他地方不要更改既有紀錄的 id
    //   兩邊各新增了內容完全相同的紀錄 → 一對一配成一筆 (留 remote 那筆的 id；keepLocal 時留 local 的)，
    //     replaced 列出 { from: 拿掉的 id, to: 留下的 id }，持有角色清單靠它把重複加入的角色收掉；
    //     同一邊自己記了兩筆相同的 (真的抽到兩次)、或和基準裡的舊紀錄相同，都留著
    function mergeRecords(base, local, remote, { keepLocal = false } = {}) {
        const baseById = new Map(base.map((r) => [r.id, r]));
        const localById = new Map(local.map((r) => [r.id, r]));
        const remoteById = new Map(remote.map((r) => [r.id, r]));
        const ids = [...new Set([...(keepLocal ? localById : remoteById).keys(), ...remoteById.keys(), ...localById.keys(), ...baseById.keys()])];
        const usedIds = new Set(ids);
        let nextId = Date.now();
        const merged = [];
        let conflicts = 0;
        const conflictRecords = [];

        ids.forEach((id) => {
            const b = baseById.get(id), l = localById.get(id), r = remoteById.get(id);
            if (sameRecord(l, r)) { if (l) merged.push(l); }
            else if (sameRecord(l, b)) { if (r) merged.push(r); }
            else if (sameRecord(r, b)) { if (l) merged.push(l); }
            else if (!l || !r) { merged.push(l || r); }
            else if (!b && !sameSlot(l, r)) {
                merged.push(l);
                while (usedIds.has(nextId)) nextId++;
                usedIds.add(nextId);
                merged.push({ ...r, id: nextId++ });
            } else {
                const { record, conflict } = b ? mergeFields(b, l, r) : { record: l, conflict: true };
                merged.push(record);
                if (conflict) { conflicts++; conflictRecords.push(record); }
            }
        });

        const waiting = new Map();   // 內容 → 只有一邊有、還沒配對的新紀錄 id
        const replaced = [];
        return {
            records: merged.filter((r) => {
                const inLocal = localById.has(r.id), inRemote = remoteById.has(r.id);
                if (baseById.has(r.id) || inLocal === inRemote) return true;
                const k = recordKey(r);
                if (!waiting.has(k)) waiting.set(k, { local: [], remote: [] });
                const mine = inLocal ? 'local' : 'remote';
                const other = waiting.get(k)[inLocal ? 'remote' : 'local'];
                if (other.length) { replaced.push({ from: r.id, to: other.shift() }); return false; }
                waiting.get(k)[mine].push(r.id);
                return true;
            }),
            conflicts, conflictRecords, replaced
        };
    }

    // 兩個分頁各自從不同的雲端版本改下來、不是接著對方改的：逐筆看誰有還沒上傳的修改。
    // 只有一邊改 → 用改的那邊；都沒改 → 用雲端版本比較新的那邊 (newer：mine 比較新)；兩邊都改 → 和 mergeRecords 相同，以 mine 為準
    function mergeCopies(mine, other, newer) {
        const maps = [mine.records, mine.base, other.records, other.base].map((list) => new Map(list.map((r) => [r.id, r])));
        const out = [];
        for (const id of new Set(maps.flatMap((map) => [...map.keys()]))) {
            const [m, mBase, o, oBase] = maps.map((map) => map.get(id));
            const mChanged = !sameRecord(m, mBase), oChanged = !sameRecord(o, oBase);
            const latest = newer ? mBase : oBase;
            let record = latest;
            if (mChanged && oChanged) record = m && o ? mergeFields((newer ? oBase : mBase) || {}, m, o).record : m || o;
            else if (mChanged || oChanged) {
                record = mChanged ? m : o;
                // 刪掉的那筆在比較新的雲端版本裡被改過：保留修改
                if (!record && !sameRecord(latest, mChanged ? mBase : oBase)) record = latest;
            }
            if (record) out.push(record);
        }
        return out;
    }

    // 載入雲端時決定要用的紀錄 (script.js 與測試共用)：
    //   本機沒有待同步的修改            → 雲端為準
    //   有待同步的修改、有同步基準      → 三方合併 (pendingEmpty：使用者把紀錄刪光、還沒上傳，也要合併)
    //   有待同步的紀錄、沒有同步基準    → 雲端為準，本機那份交給呼叫端備份 (unsyncedLocal)
    // 本機是空的、但沒有 pendingEmpty (全新裝置、剛清掉本機、登出後、資料壞掉)：一律以雲端為準
    function resolveCloudLoad({ local, base, cloud, hasEdits, pendingEmpty }) {
        const pending = hasEdits && (local.length > 0 || (pendingEmpty && !!base));
        const merged = pending && !!base;
        const result = merged ? mergeRecords(base, local, cloud) : { records: cloud, conflictRecords: [], replaced: [] };
        return {
            records: result.records,
            conflictRecords: result.conflictRecords,
            replaced: result.replaced,
            changes: merged ? countChanges(base, local) : 0,
            merged,
            emptied: merged && local.length === 0,
            unsyncedLocal: pending && !merged ? local : null
        };
    }

    // 合併後才多出來的「同日、同活動、同帳號」重複紀錄 (before 已經重複、筆數沒增加的不算，避免每次都提示)
    function newDuplicateSlots(before, after) {
        const keyOf = (r) => JSON.stringify([r.date, r.event, r.account]);
        const count = (list) => {
            const map = new Map();
            list.forEach((r) => {
                const key = keyOf(r);
                const slot = map.get(key) || { date: r.date, event: r.event, account: r.account, count: 0 };
                slot.count++;
                map.set(key, slot);
            });
            return map;
        };
        const old = count(before);
        return [...count(after)].filter(([key, slot]) => slot.count > 1 && slot.count > (old.has(key) ? old.get(key).count : 0))
            .map(([, slot]) => slot);
    }

    // 併入登入前記的紀錄：沒有共同基準，同一筆內容不同時以雲端為準，不覆蓋雲端 (conflictRecords 交給呼叫端備份、提示)
    const adoptLocalRecords = (local, cloud) => mergeRecords([], cloud, local, { keepLocal: true });

    function conflictText(records, side = '這台') {
        if (records.length === 0) return '';
        const shown = records.slice(0, 3).map((r) => `${r.date}「${r.event}」${r.account}`).join('、');
        return `（${shown}${records.length > 3 ? `等 ${records.length} 筆` : ''} 兩邊都改過，採用${side}的版本）`;
    }

    function duplicateSlotsText(slots) {
        if (slots.length === 0) return '';
        const shown = slots.slice(0, 3).map((s) => `${s.date}「${s.event}」${s.account} 有 ${s.count} 筆`).join('、');
        const more = slots.length > 3 ? `，另有 ${slots.length - 3} 場` : '';
        return `${shown}${more}，是同一場的重複紀錄，統計會重複計算，請自己刪掉多的。`;
    }

    // 存檔交易內決定「要寫進雲端的紀錄」(script.js 與測試共用)：
    // 雲端版本和上次看到的一樣、或就是這台自己送出的那一版 (sent)，就直接寫快照；不一樣就三方合併 (base 為同步基準)
    function resolveCloudWrite({ data, knownStamp, base, snapshot, sanitize, rollbacks = [], sent = [] }) {
        const current = cloudStampOf(data);
        let written = snapshot;
        let merge = null;
        const moved = !sameStamp(current, knownStamp);
        const remote = moved || rollbacks.length ? sanitize(data && Array.isArray(data.records) ? data.records : []) : [];
        const own = moved && isOwnWrite(sent, current, remote);
        const changed = moved && !own;
        const restored = new Map();
        const rollbackConflicts = [];
        for (const { before, edited, cloudBefore } of rollbacks) {
            const match = ({ id }) => id === before.id;
            if (!sameRecord(snapshot.find(match), before)) continue;
            const latest = remote.find(match);
            const stillAtCloudBase = sameRecord(latest, cloudBefore) && sameRecord(base.find(match), cloudBefore);
            // 只在雲端仍是原同步基準，或已寫入這次編輯時，才覆寫成還原內容。
            // 雲端就是這台自己送出的那一版，也沒有別台的修改會被蓋掉。
            const safe = own || sameRecord(latest, before) || sameRecord(latest, edited) || stillAtCloudBase;
            restored.set(before.id, safe ? before : latest);
            if (!safe) rollbackConflicts.push(before.id);
        }
        const otherRecord = ({ id }) => !restored.has(id);
        if (changed) {
            merge = mergeRecords(base.filter(otherRecord), snapshot.filter(otherRecord), remote.filter(otherRecord));
            written = merge.records;
        } else if (restored.size) {
            written = snapshot.filter(otherRecord);
        }
        if (restored.size) written = written.concat([...restored.values()].filter(Boolean));
        return { written, merge, version: current.version + 1, rollbackConflicts };
    }

    // =====================================================
    // 分頁同步狀態 (不碰 DOM；store 為 storage.js 的 createStore)
    // 同一瀏覽器的 localStorage (擁有者 last_uid、gachaRecords、sync_base、sync_stamp、unsynced、emptied)
    // 是這台電腦共用的一組狀態，每個分頁記憶體也有一份。
    // 不變式：records = base + 這台電腦還沒上傳的修改；base 與 stamp 對應同一個雲端版本。
    // 所有寫入 localStorage 都是「讀 → 三方合併 → 寫」，不直接覆蓋別的分頁的修改。
    // =====================================================
    function createTabState({ store, sanitize, keys }) {
        const k = Object.assign({
            records: 'gachaRecords', lastUid: 'last_uid', unsynced: 'unsynced', emptied: 'emptied',
            syncBase: 'sync_base.', syncStamp: 'sync_stamp.', sent: 'sent.', signedEdit: 'signed_edit', line: 'line'
        }, keys);
        // 共用檔用全名的鍵，store 會自己加前綴
        const short = (key) => key.replace(/^ms\.gacha\./, '');
        const parked = Shared?.parkedSlot?.('gacha', {
            get: (key) => store.get(short(key)), set: (key, value, options) => store.set(short(key), value, options), remove: (key) => store.remove(short(key)),
        }) || null;
        const clone = (v) => JSON.parse(JSON.stringify(v));
        const parseArray = (raw) => {
            if (typeof raw !== 'string') return null;
            try { const v = JSON.parse(raw); return Array.isArray(v) ? v : null; } catch (e) { return null; }
        };
        const parseStamp = (raw) => {
            if (typeof raw !== 'string') return null;
            try {
                const v = JSON.parse(raw);
                if (v && typeof v === 'object' && Number.isInteger(v.version)
                    && (v.updatedAt === null || Number.isFinite(v.updatedAt))) return { version: v.version, updatedAt: v.updatedAt };
            } catch (e) { /* 壞掉的當作沒有 */ }
            return null;
        };

        let owner = null;          // 這個分頁認定的擁有者 uid (未登入為 null)
        let base = null;           // 同步基準 (深拷貝)，沒有為 null
        let stamp = null;          // 和 base 對應的雲端版本
        let lastRaw = null;        // 上次讀到或寫入的 gachaRecords 原字串
        let lastSyncRaw = null;    // 上次看到的 base + stamp 原字串
        let detachedDirty = false; // 分頁和 localStorage 脫鉤期間有修改
        let edited = false;        // 這個分頁修改過 (沒有 base 時判斷未上傳用)
        let emptied = false;       // 這個分頁的使用者把這個帳號的紀錄刪光、還沒上傳
        let exportedRaw = null;
        let line = null;           // 這個分頁的資料是哪一批 (見 shared.js 的 parkedSlot)
        let signed = null;         // 登入著、還沒載入到雲端就改了：{ uid, before, line }
        let user;                  // 這一頁登入的是誰：localStorage 裡別人登入時改的不能拿來用
        let source = null;         // 上次讀寫的是哪一份 (localStorage 的哪一批、收起來的哪一份)
        let forgets = 0;           // 退回雲端內容幾次 (見 forgetSettled)；上傳期間變了，送出的那份就不是現在內容的起點
        let stale = false;         // 畫面少了別的頁已上傳的內容，要再讀一次雲端
        let lostAside = false;     // 收起來的那份寫不進去 (空間滿)：修改只在這個分頁的記憶體
        let settled = false;       // 收起來的那份是這個分頁自己上傳完拿掉的

        const lsOwner = () => store.get(k.lastUid) || null;
        const syncRaw = (uid) => ({ base: box().get(k.syncBase + uid), stamp: box().get(k.syncStamp + uid) });
        const combine = (r) => (r.base === null ? '' : r.base) + '\n' + (r.stamp === null ? '' : r.stamp);
        const attached = () => lsOwner() === owner && (signed ? editor()?.line === signed.line : !(user !== undefined && !owner && editor() && editor().uid !== user));

        // 這個分頁還登入著，localStorage 卻被別的頁清掉、換人了：改成讀寫收起來的那一份 (同一批的分頁共用)，規則都一樣。
        // 關掉再開、換人登入都還在；上傳成功就拿掉
        const who = () => (owner !== null ? owner : signed && signed.uid);
        const aside = () => !!parked && !!line && !!who() && !attached();
        const here = () => attached() || aside();
        const stored = () => attached() || (aside() && !lostAside);   // 修改有存在這台電腦
        const fieldOf = (key) => ({ [k.records]: 'data', [k.unsynced]: 'unsynced', [k.emptied]: 'emptied',
            [k.syncBase + who()]: 'base', [k.syncStamp + who()]: 'stamp', [k.sent + who()]: 'sent' })[key];
        const side = {
            get: (key) => parked.find(who(), line)?.[fieldOf(key)] ?? null,
            set: (key, value) => parked.put(who(), line, { before: signed ? signed.before : null, [fieldOf(key)]: value }),
            remove(key) { if (parked.find(who(), line)) parked.put(who(), line, { [fieldOf(key)]: null }); },
        };
        const box = () => (aside() ? side : store);

        // 送出但還沒確認的版本 (見 sentEntry)。只放 localStorage：和紀錄一起由各分頁共用，重新整理後也在。
        // 版本號不比同步基準大的已經有結果 (之後確認寫入過更新的版本，晚到的也寫不進去)
        // tip：記下時 localStorage 那份紀錄的指紋，每次寫紀錄都跟著換。對不上 (寫不進去、被舊版或別的程式換掉、壞掉)
        // 就不知道現在的紀錄是不是接著送出的那份改的，拿來當基準會把沒存到的當成「這台刪掉的」：
        // 指紋作廢，只當作還沒確認，照原本的三方合併 (寧可多留一筆，不可少一筆)
        const localTip = () => hashText(box().get(k.records) || '');
        function sentList() {
            if (!owner || !here()) return [];
            return trustedSent(box().get(k.sent + owner), box().get(k.records))
                .filter((s) => parseStamp(JSON.stringify(s)) && s.version > (stamp ? stamp.version : -1));
        }
        function saveSent(list) {
            if (list.length) box().set(k.sent + owner, JSON.stringify({ tip: localTip(), list: list.slice(-20) }), { silent: true });
            else if (box().get(k.sent + owner) !== null) box().remove(k.sent + owner);
        }
        // 紀錄一律從這裡寫，記號的 tip 才會跟著換。寫完紀錄、記號沒寫成：tip 對不上，指紋作廢
        function writeRecords(str) {
            const sent = sentList();
            if (!box().set(k.records, str)) return false;
            saveSent(sent);
            return true;
        }
        // 這份紀錄是否已經存在 localStorage
        const isSaved = (records) => sameRecordSet(parseArray(box().get(k.records)) || [], records);
        // saved：送出的那份在取快照時已經存在這台電腦；沒存到的不留指紋
        const noteSent = (entry, saved) => { if (owner && here()) saveSent([...sentList(), saved ? entry : { ...entry, print: null }]); };
        const cloudMayHaveRecords = () => (!!base && base.length > 0) || sentList().length > 0;

        function open() {
            signed = null;
            settled = lostAside = stale = false;
            owner = lsOwner();
            const raw = store.get(k.records);
            // 有同步基準、紀錄卻不見或壞掉：不再算是這個帳號的紀錄，否則之後會被當成「相對於基準全部刪光」
            if (owner && parseArray(raw) === null && store.get(k.syncBase + owner) !== null) {
                store.detachOwner(owner);
                owner = lsOwner();
            }
            lastRaw = raw;
            base = null; stamp = null; lastSyncRaw = null;
            if (owner) {
                const r = syncRaw(owner);
                base = parseArray(r.base);
                stamp = parseStamp(r.stamp);
                lastSyncRaw = combine(r);
            } else signed = editor();
            line = owner ? lineOf() : signed && signed.line;
            source = 'l:' + line;
            detachedDirty = false;
            edited = false;
            emptied = false;
            return raw;
        }

        // 這個帳號在 localStorage 裡的資料是哪一批；以前存的還沒有編號就補一個
        function lineOf() {
            const saved = store.get(k.line);
            if (saved || !parked) return saved;
            const next = parked.newLine();
            return store.set(k.line, next, { silent: true }) ? next : null;
        }

        // 別的分頁存了新的 base / stamp 就採用 (讀不到或壞掉的不採用)
        function adoptSync(keepNewer) {
            if (!owner) return;
            const r = syncRaw(owner);
            const c = combine(r);
            if (c === lastSyncRaw) return;
            lastSyncRaw = c;
            const b = parseArray(r.base), s = parseStamp(r.stamp);
            if ((aside() || keepNewer) && isOlder(s)) return;
            if (b) base = b;
            if (s) stamp = s;
        }

        // 拿掉自己的那一份。之後又出現就是別的分頁從它的起點重新建的，要當成沒看過
        const dropOwn = () => { parked.drop(who(), line); settled = true; source = null; };
        const isOlder = (other) => !!other && !!stamp && other.version < stamp.version;

        const sourceId = (item) => (aside() ? item && 'p:' + item.born : 'l:' + (owner ? lineOf() : signed && signed.line));
        // 上次那一批別的頁都處理好了 (上傳或併回)，而且現在那一份已經不是上次看到的
        const handedOver = (id) => !!parked && !!line && id !== source && parked.finished(line);

        // 這個分頁記過的都有人處理了，不能再拿舊內容上傳：退回上次的雲端內容，只留下還沒記進去的修改
        function forgetSettled(records) {
            const known = new Map(sanitize(parseArray(lastRaw) || []).map((r) => [r.id, r]));
            const mine = new Map(records.map((r) => [r.id, r]));
            const pending = [...new Set([...known.keys(), ...mine.keys()])].filter((id) => !sameRecord(known.get(id), mine.get(id)));
            edited = emptied = false;
            settled = true;
            forgets++;
            detachedDirty = pending.length > 0;
            if (!owner || !base) {
                if (owner) { base = [...known.values()]; stamp = null; }
                else signed = { ...signed, before: lastRaw };
                return records;
            }
            const next = new Map(base.map((r) => [r.id, r])), origin = new Map(next);
            for (const id of pending) {
                if (sameRecord(mine.get(id), next.get(id))) continue;
                if (mine.has(id)) next.set(id, mine.get(id)); else next.delete(id);
                if (known.has(id)) origin.set(id, known.get(id));   // 是接著記過的樣子改的
            }
            base = clone([...origin.values()]);
            stale = true;
            return [...next.values()];
        }

        function pull(records) {
            if (!here()) return { records, changed: false };
            const item = aside() ? parked.find(who(), line) : null;
            const before = records;
            const id = sourceId(item), handed = handedOver(id);
            if (handed && !settled) records = forgetSettled(records);
            source = id;
            if (aside() && !item) return { records, changed: !sameRecordSet(records, before) };
            settled = false;
            if (aside()) { /* 編號不變 */ }
            else if (owner) line = lineOf();
            else if (!signed && user && editor()?.uid === user) {   // 同一個帳號的別的分頁先開始改的：算同一批
                signed = editor();
                line = signed.line;
                source = 'l:' + line;
            }
            // 接著上次看到的那份改的。這個分頁手上如果就是雲端的內容 (自己沒改)，別的分頁剛改的為準
            // 但對方沒改過、而且來自比較舊的雲端版本的那幾筆，仍用這個分頁的
            const mergeSeen = (theirs) => {
                const seen = parseArray(lastRaw) || [];
                const other = owner ? syncRaw(owner) : {}, older = isOlder(parseStamp(other.stamp));
                const [last, clean, next, nextClean] = [seen, base || [], theirs, sanitize(parseArray(other.base) || [])].map((list) => new Map(list.map((r) => [r.id, r])));
                const mine = [];
                for (const r of records) {
                    const r2 = next.get(r.id), useTheirs = r2 && sameRecord(r, clean.get(r.id)) && !sameRecord(r2, last.get(r.id))
                        && !(older && sameRecord(r2, nextClean.get(r.id)));
                    if (!useTheirs) mine.push(r);
                    else if (last.has(r.id)) mine.push(last.get(r.id));
                }
                return mergeRecords(seen, mine, theirs).records;
            };
            const raw = box().get(k.records);
            if (raw !== null && (raw !== lastRaw || handed)) {
                const parsed = parseArray(raw);
                if (parsed) {
                    const other = handed && owner ? syncRaw(owner) : null;
                    const otherBase = other && parseArray(other.base), otherStamp = other && parseStamp(other.stamp);
                    records = base && stamp && otherBase && otherStamp
                        ? mergeCopies({ records, base }, { records: sanitize(parsed), base: sanitize(otherBase) }, isOlder(otherStamp))
                        : mergeSeen(sanitize(parsed));
                    lastRaw = raw;
                    if (records.length > 0) emptied = false;
                }
            }
            adoptSync(handed);
            return { records, changed: !sameRecordSet(records, before) };
        }

        // base 先、stamp 後：失敗就停，「records 新 base 舊」「base 新 stamp 舊」無害，反過來會把紀錄當成被刪
        function persistSync() {
            if (!owner) return;
            let ok = true;
            if (base !== null) {
                const s = JSON.stringify(base);
                if (box().get(k.syncBase + owner) !== s) ok = box().set(k.syncBase + owner, s);
            }
            if (ok && stamp) {
                const s = JSON.stringify(stamp);
                if (box().get(k.syncStamp + owner) !== s) box().set(k.syncStamp + owner, s);
            }
            lastSyncRaw = combine(syncRaw(owner));
        }

        const setUnsynced = (flag) => (flag ? box().set(k.unsynced, '1') : box().remove(k.unsynced));
        // 「刪光待同步」記號：只由使用者的刪除寫入，內容為帳號 uid + 當時的雲端版本。
        // 不能用「紀錄是空的 + 未上傳」推斷，資料壞掉或舊版留下的空清單也長這樣；
        // 版本對不上就不算數 (例如舊版分頁之後又同步過、卻不會清掉這個記號)
        const emptiedMark = () => owner + '|' + (box().get(k.syncStamp + owner) || '');
        const setEmptied = (flag) => (flag ? box().set(k.emptied, emptiedMark()) : box().remove(k.emptied));

        // 使用者把紀錄刪光、還沒上傳到這個帳號的雲端
        function isPendingEmpty(records) {
            if (records.length > 0 || !owner || !base || !cloudMayHaveRecords()) return false;
            return emptied || (here() && box().get(k.emptied) === emptiedMark());
        }

        // 寫入順序：records → base → stamp → unsynced → emptied；records 寫失敗就不寫後面的
        function persist(records, unsynced) {
            const str = JSON.stringify(records);
            if (!writeRecords(str)) return false;
            lastRaw = str;
            persistSync();
            if (unsynced !== null) setUnsynced(unsynced);   // null：不動標記
            if (emptied) setEmptied(true);
            else if (records.length > 0 || unsynced === false) setEmptied(false);
            return true;
        }

        // 登入著、還沒載入到雲端就改了沒有主人的紀錄：記下是誰改的、改之前是什麼，登出時才知道要清掉、還原成什麼
        function editor() {
            if (lsOwner()) return null;
            try {
                const edit = JSON.parse(store.get(k.signedEdit));
                return edit && typeof edit.uid === 'string' ? edit : null;
            } catch (e) { return null; }
        }
        function noteEditor(uid) {
            if (!uid || lsOwner()) return;
            if (!editor()) {
                const raw = store.get(k.records);
                store.set(k.signedEdit, JSON.stringify({ uid, before: (parseArray(raw) || []).length ? raw : null, line: parked ? parked.newLine() : null }), { silent: true });
            }
            signed = editor();
            line = signed && signed.line;
        }

        function write(records, options) {
            // deleteAll：這次修改讓紀錄變成空的時，是否就是使用者要刪光
            const o = Object.assign({ unsynced: true, edited: true, deleteAll: true }, options);
            if (o.edited) edited = true;
            const markEmptied = () => { emptied = o.edited && o.deleteAll && records.length === 0 && !!base && cloudMayHaveRecords(); };
            // 還在等雲端，別的分頁已經換掉 localStorage 的內容：自己另外收一份，載入後併回
            if (!here() && parked && o.uid && !owner) {
                signed = { uid: o.uid, before: lastRaw, line: parked.newLine() };
                line = signed.line;
            }
            if (!here()) { markEmptied(); detachedDirty = true; return records; }
            if (o.edited && attached()) noteEditor(o.uid);
            records = pull(records).records;
            markEmptied();
            settled = false;
            const saved = persist(records, o.unsynced);
            source = sourceId(aside() ? parked.find(who(), line) : null);
            lostAside = !saved && aside();
            if (lostAside) detachedDirty = true;
            return records;
        }

        // 載入雲端後整組換成這個帳號 (呼叫端已合併過，不先 pull)
        // keepSent：records 保留了本機的修改。改用雲端的就要忘掉送出過的版本，不然晚到的那一版會被當成「這台刪掉的」
        function replaceForCloud(uid, records, newBase, newStamp, unsynced, { keepSent = false } = {}) {
            const prevOwner = store.get(k.lastUid);
            const other = prevOwner && prevOwner !== uid && store.get(k.unsynced) === '1' ? storedFields(prevOwner) : null;
            const edit = editor(), oldLine = store.get(k.line);
            signed = line = null;
            settled = stale = false;
            owner = uid;
            base = clone(newBase);
            stamp = newStamp ? { version: newStamp.version, updatedAt: newStamp.updatedAt } : null;
            detachedDirty = false;
            edited = false;
            // 合併後是空的、雲端還有紀錄：刪光還沒上傳
            emptied = !!unsynced && records.length === 0 && base.length > 0;
            store.set(k.lastUid, uid);
            if (prevOwner && prevOwner !== uid) [k.syncBase, k.syncStamp, k.sent].forEach((key) => store.remove(key + prevOwner));
            if (!keepSent || prevOwner !== uid) saveSent([]);   // 要在寫紀錄之前：寫不進去時也得忘掉
            const str = JSON.stringify(records);
            if (!writeRecords(str)) {
                // 寫不進去：還原擁有者，避免 localStorage 裡「別人的紀錄掛這個帳號」
                if (prevOwner === null) store.remove(k.lastUid); else store.set(k.lastUid, prevOwner);
                line = prevOwner === uid ? lineOf() : parked && parked.newLine();
                source = 'l:' + line;
                detachedDirty = !!unsynced;
                // 這個分頁的內容不是接著 localStorage 那份改的，兩份共同的起點是 localStorage 的同步基準：
                // 用它併入，本機多的那筆會留著，這個分頁或別台刪掉的也不會跑回來
                lastRaw = store.get(k.syncBase + uid) || store.get(k.records);
                return;
            }
            lastRaw = str;
            store.remove(k.signedEdit);
            if (parked) {
                if (other) parked.put(prevOwner, oldLine || parked.newLine(), other);   // 前一個帳號還沒上傳的，留給它下次登入
                if (edit) parked.finish([edit.line]);
                if (prevOwner !== uid) store.remove(k.line);
                line = lineOf();
                source = 'l:' + line;
            }
            persistSync();
            setUnsynced(unsynced);
            setEmptied(emptied);
        }

        function commitCloudSave({ uid, snapshot, written, stamp: newStamp, records, mark = forgets }) {
            if (mark !== forgets) snapshot = [];
            const adoptWritten = () => {
                const snapshotIds = new Set(snapshot.map((r) => r.id));
                const union = snapshot.concat((base || []).filter((r) => !snapshotIds.has(r.id)));
                return mergeRecords(union, records, written).records;
            };
            // 上傳期間那一份已由別的頁接手：先算進這次的結果，再和別的頁的合併，才不會把剛上傳的當成被刪掉
            const handed = here() && handedOver(sourceId(aside() ? parked.find(who(), line) : null)) && !(stamp && stamp.version > newStamp.version);
            if (handed) {
                records = adoptWritten();
                base = clone(written);
                stamp = { version: newStamp.version, updatedAt: newStamp.updatedAt };
            }
            const p = pull(records);
            records = p.records;
            const wasEmptied = isPendingEmpty(records);   // 要在換基準之前判斷
            if (handed) {
                // 上面已經算進去了
            } else if (stamp && newStamp && stamp.version > newStamp.version) {
                // 交易期間別的分頁已存更新的版本：不動 base / stamp
            } else {
                if (p.changed || !sameRecordSet(written, snapshot)) records = adoptWritten();
                base = clone(written);
                stamp = { version: newStamp.version, updatedAt: newStamp.updatedAt };
            }
            stale = false;
            const dirty = !sameRecordSet(records, base);
            edited = dirty;
            // 上傳期間才刪光的留著 (記號跟著換成新版本)；已同步或還有紀錄就取消
            emptied = dirty && records.length === 0 && wasEmptied;
            if (here()) {
                if (!persist(records, dirty) && aside()) detachedDirty = dirty;
                saveSent(sentList());
                source = sourceId(aside() ? parked.find(who(), line) : null);
                if (aside() && !dirty && !sentList().length) dropOwn();
            } else detachedDirty = dirty;
            return { records, dirty };
        }

        function isDirty(records) {
            if (base) return !sameRecordSet(records, base) || sentList().length > 0;   // 送出的還沒確認：雲端可能不是這樣
            return edited || detachedDirty || (here() && box().get(k.unsynced) === '1');
        }

        // 載入雲端時，本機紀錄要不要合併：要有「未上傳」標記或這個分頁改過。
        // 不能只看內容和 base 不同：舊版兩分頁可能留下「已同步、但紀錄比 base 舊」的狀態，拿來合併會誤刪雲端
        function hasLocalEdits(records) {
            if (base && sameRecordSet(records, base) && !sentList().length) return false;
            return edited || detachedDirty || (here() && box().get(k.unsynced) === '1');
        }

        // 別的帳號或未登入時的本機紀錄不可拿這個帳號的基準來合併
        const baseFor = (uid) => (owner !== null && owner === uid ? base : null);

        const storedFields = (uid) => ({ data: store.get(k.records) || '[]', base: store.get(k.syncBase + uid), stamp: store.get(k.syncStamp + uid),
            sent: store.get(k.sent + uid), emptied: store.get(k.emptied), unsynced: '1' });

        // 登出、換帳號、重新讀取之前：把這個分頁還沒上傳的修改收起來，這個帳號下次載入雲端時併回。收好 (或不用收) 回傳 true
        function park(records, uid = who()) {
            if (!parked || !who() || who() !== uid || !line || !here()) return false;
            records = pull(records).records;
            if (!isDirty(records)) {
                if (aside() && parked.find(who(), line)) parked.drop(who(), line);
                return true;
            }
            if (isPendingEmpty(records)) emptied = true;
            if (!persist(records, true)) return false;
            settled = false;
            source = sourceId(aside() ? parked.find(who(), line) : null);
            return aside() || parked.put(who(), line, { ...storedFields(who()), before: signed ? signed.before : null });
        }
        // 使用者選了不要 (已下載備份)：自己的那一份也不留
        const discard = (uid) => { if (parked && who() === uid && line) dropOwn(); };

        // 登出清除：只有 localStorage 還屬於這個帳號才清；之後從 localStorage 重讀
        function clear(uid) {
            const edit = editor();
            const gone = lsOwner() === uid ? store.get(k.line) : edit && edit.uid === uid && edit.line;
            // 裡面是別的分頁改的、還沒收起來的：先收好再清
            if (gone && gone !== line && parked && store.get(k.unsynced) === '1' && !parked.finished(gone) && !parked.find(uid, gone)) {
                parked.put(uid, gone, { ...storedFields(uid), before: edit ? edit.before : null });
            }
            if (gone && parked && store.get(k.unsynced) !== '1') parked.finish([gone]);
            if (lsOwner() === uid) store.clearLocalRecords(uid);
            else if (edit && edit.uid === uid) {
                store.clearLocalRecords(uid);
                if (edit.before) { store.set(k.records, edit.before); store.set(k.unsynced, '1'); }   // 登入前就在這台的，還給這台
            }
            const raw = open();
            return parseArray(raw) || [];
        }

        return {
            open, attached, stored, isStale: () => stale, mark: () => forgets, setUser: (uid) => { user = uid || null; }, park, discard, pull, write, replaceForCloud, commitCloudSave, isDirty, hasLocalEdits, isPendingEmpty, baseFor, clear,
            sentList, noteSent, isSaved,
            getStamp: () => stamp,
            getOwner: () => owner,
            getHolder: who,
            getEditor: () => editor()?.uid ?? null,
            markExported: (records) => { exportedRaw = JSON.stringify(records); },
            alreadyExported: (records) => exportedRaw !== null && exportedRaw === JSON.stringify(records),
        };
    }

    const api = { cloudStampOf, sameStamp, stableStringify, recordKey, sameRecord, sameRecordSet, sentEntry, isOwnWrite, countChanges, mergeRecords, resolveCloudLoad, newDuplicateSlots, duplicateSlotsText, resolveCloudWrite, adoptLocalRecords, conflictText, trustedSent, createTabState };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.GachaSync = api;
})(this);
