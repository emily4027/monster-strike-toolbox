// 持有角色清單。瀏覽器：MSOwned；Node：require('./owned.js')。
// emptyRoster() → { accounts, units }。makeId('a' 或 'u', token) 建立 id。
// addAccount / renameAccount / moveAccount / trashAccount / restoreAccount：回傳新清單。
// addUnit / setUnitTags / trashUnit / restoreUnit：按帳號操作，回傳新清單。
// renameUnit(data, accountId, id, { name, cid, fromName?, fromK?, now })：改名，可一併改抽卡來源名稱及序號。
// addGachaUnits(data, accountId, inputs, now)：批次加入含 from 的角色；呼叫端在 update 內檢查來源。
// characterId(index, name, lookupCharacter) → 名冊編號或 null，可傳入 pools.js 的查詢函式。
// mergeRoster(base, local, remote) 依 id、依欄位三方合併；同一欄有衝突時用 local。
// 同 id 無基準時，相同欄位照留，相異欄位採 updatedAt 較新的值，同時間採 remote。
// 只出現在基準的列不保留。
// mergeLocalIntoCloud(local, cloud, importedLocal?) 以上次匯入的本機清單為基準。
//   同抽卡來源保留雲端角色，併入本機新增註記及明確的狀態變更。
//   本機帳號的角色若全因來源重複而剔除，且合併後為空，將抽卡對應併到保留角色的雲端帳號，再把空帳號移入垃圾桶。
//   對到多個帳號時優先選仍使用的帳號，再依重複角色數、order 和 id 決定。
// createLocalStore({ storage, locks? }) → read(), save(base, edited)。
//   另提供 update(edit)，在本機鎖內以最新清單執行同步編輯函式。
//   read() 遇格式錯誤會拋 LocalRosterFormatError；hasImported() 查本機曾否併入。
//   resetCorrupt(backupRaw) 在本機鎖內重新確認格式，備份原字串後刪除本機清單。
//   重置需要 storage.removeItem；提供 storage.length 與 key(index) 可辨識舊版匯入記號。
// firestoreTransact({ db, doc, runTransaction, appId, uid, check, before? }) → createCloudStore 要的 transact。
//   check() 在登入者已變更時拋錯，每次讀寫前後都會呼叫。before(tx) 可在同一交易先讀別的文件，
//   回傳的函式會在清單寫入後執行（一起提交）。cloudPath(appId, uid, name) 是文件路徑。
// createCloudStore({ localStore, storage, key, uid?, locks?, transact, backup, confirmImport?, onInvalidLocal?, onImportFailed?, now? })
//   → read(), save(base, edited), update(edit), importLocal()。
//   update(edit) 在交易內用最新清單執行同步編輯函式，重試時可能重跑。key 須包含 appId 與登入 uid。
//   uid 預設從 [appId, uid] 取出，其他格式用 key。已併入其他 uid 時，confirmImport({ uid, importedUids }) 回傳 Promise<boolean>；
//   略過或拒絕確認時只讀雲端。遇本機格式錯誤時通知 onInvalidLocal() 並只讀雲端。
//   雲端不收本機清單（例如太大）時通知 onImportFailed() 並只讀雲端，本機清單照留。
//   transact(work) 以交易執行 work({ get(key), set(key, doc) })。
//   文件 key 為 'accounts' 或帳號 id。get 回傳文件物件或 null，set 暫存待提交的文件。
//   backup(cloud) 在既有雲端帳號且匯入有變更時於提交前執行，失敗會阻止提交。
//   匯入已提交時，本機記號寫入失敗不影響回傳結果。
//   純操作所需的 id 與更新時間由呼叫端提供（毫秒）。
(function (root) {
    'use strict';

    const LOCAL_KEY = 'ms.shared.ownedRoster';
    const IMPORT_PREFIX = LOCAL_KEY + '.imported.';
    const IMPORTED_UIDS_KEY = LOCAL_KEY + '.importedUids';
    const ACCOUNT_FIELDS = ['name', 'gachaNames', 'order', 'state'];
    const UNIT_FIELDS = ['name', 'cid', 'tags', 'from', 'state'];
    const ORDER_MAX = 1000000;       // 排序值實際是第幾個帳號
    const CLOUD_ID_MAX = 1400;       // 雲端文件名稱上限 1,500 位元組，扣掉前綴 (和 shared.js 的 LIMITS.id 相同)
    const IMPORT_REFUSED = ['roster-invalid', 'invalid-argument', 'permission-denied', 'resource-exhausted'];
    const emptyRoster = () => ({ accounts: [], units: {} });
    const validId = (id, prefix) => typeof id === 'string' && new RegExp('^' + prefix + '_[\\w-]+$').test(id);
    const makeId = (prefix, token) => {
        const id = prefix + '_' + token;
        if (!['a', 'u'].includes(prefix) || !validId(id, prefix)) throw new Error('無效的識別字');
        return id;
    };
    function cleanName(name) {
        if (typeof name !== 'string' || !name.trim()) throw new Error('請輸入名稱');
        return name.trim();
    }

    const ordered = (accounts) => [...accounts].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    function addAccount(data, { id, name, now }) {
        if (!validId(id, 'a') || data.accounts.some((account) => account.id === id)) throw new Error('帳號識別字無效或重複');
        let { accounts } = data;
        let order = Math.max(-1, ...accounts.map((account) => account.order)) + 1;
        if (order > ORDER_MAX) {   // 排序值大得不正常：照目前的順序重新編號
            const positions = new Map(ordered(accounts).map((account, index) => [account.id, index]));
            accounts = accounts.map((account) => ({ ...account, order: positions.get(account.id), updatedAt: now }));
            order = accounts.length;
        }
        const account = { id, name: cleanName(name), gachaNames: [], order, state: 'owned', updatedAt: now };
        return { ...data, accounts: [...accounts, account] };
    }

    function updateAccount(data, id, changes, now) {
        if (!data.accounts.some((account) => account.id === id)) throw new Error('找不到帳號');
        const accounts = data.accounts.map((account) => account.id === id ? { ...account, ...changes, updatedAt: now } : account);
        return { ...data, accounts };
    }
    const renameAccount = (data, id, name, now) => updateAccount(data, id, { name: cleanName(name) }, now);
    const trashAccount = (data, id, now) => updateAccount(data, id, { state: 'trashed' }, now);
    const restoreAccount = (data, id, now) => updateAccount(data, id, { state: 'owned' }, now);

    function moveAccount(data, id, direction, now) {
        if (direction !== -1 && direction !== 1) throw new Error('無效的排序方向');
        const active = ordered(data.accounts.filter((account) => account.state === 'owned'));
        const index = active.findIndex((account) => account.id === id);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= active.length) return data;
        [active[index], active[target]] = [active[target], active[index]];
        const positions = new Map(active.map((account, order) => [account.id, order]));
        const accounts = data.accounts.map((account) => {
            const order = positions.get(account.id);
            return order === undefined || order === account.order ? account : { ...account, order, updatedAt: now };
        });
        return { ...data, accounts };
    }

    function unitsOf(data, accountId) {
        if (!data.accounts.some((account) => account.id === accountId && account.state === 'owned')) {
            throw new Error('請選擇使用中的帳號');
        }
        return data.units[accountId] || [];
    }

    function addUnit(data, accountId, { id, name, cid = null, now }) {
        const list = unitsOf(data, accountId);
        if (!validId(id, 'u') || list.some((unit) => unit.id === id)) throw new Error('角色識別字無效或重複');
        if (cid !== null && !validCid(cid)) throw new Error('名冊編號無效');
        const unit = { id, name: cleanName(name), cid, tags: [], from: null, state: 'owned', createdAt: now, updatedAt: now };
        return { ...data, units: { ...data.units, [accountId]: [...list, unit] } };
    }

    function addGachaUnits(data, accountId, inputs, now) {
        const list = unitsOf(data, accountId);
        const ids = new Set(list.map(({ id }) => id));
        const units = inputs.map(({ id, name, cid, from }) => {
            if (!validId(id, 'u') || ids.has(id)) throw new Error('角色識別字無效或重複');
            if (cid !== null && !validCid(cid)) throw new Error('名冊編號無效');
            if (!from || typeof from.rid !== 'string' || !from.rid || from.name !== name
                || !Number.isSafeInteger(from.k) || from.k < 1) throw new Error('抽卡來源無效');
            ids.add(id);
            return { id, name: cleanName(name), cid, tags: [], from, state: 'owned', createdAt: now, updatedAt: now };
        });
        return { ...data, units: { ...data.units, [accountId]: [...list, ...units] } };
    }

    function updateUnit(data, accountId, id, changes, now, list = unitsOf(data, accountId)) {
        if (!list.some((unit) => unit.id === id)) throw new Error('找不到角色');
        const units = list.map((unit) => unit.id === id ? { ...unit, ...changes, updatedAt: now } : unit);
        return { ...data, units: { ...data.units, [accountId]: units } };
    }
    function renameUnit(data, accountId, id, { name, cid, fromName, fromK, now }) {
        if (cid !== null && !validCid(cid)) throw new Error('名冊編號無效');
        const list = data.units[accountId] || [];
        const unit = list.find((item) => item.id === id);
        if (!unit) throw new Error('找不到角色');
        const changes = { name: cleanName(name), cid };
        if (fromName !== undefined || fromK !== undefined) {
            if (!unit.from || (fromK !== undefined && (!Number.isSafeInteger(fromK) || fromK < 1))) {
                throw new Error('抽卡來源無效');
            }
            changes.from = { ...unit.from };
            if (fromName !== undefined) changes.from.name = cleanName(fromName);
            if (fromK !== undefined) changes.from.k = fromK;
        }
        return updateUnit(data, accountId, id, changes, now, list);
    }
    function setUnitTags(data, accountId, id, tags, now) {
        return updateUnit(data, accountId, id, { tags: [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))] }, now);
    }
    const trashUnit = (data, accountId, id, now) => updateUnit(data, accountId, id, { state: 'trashed' }, now);
    const restoreUnit = (data, accountId, id, now) => updateUnit(data, accountId, id, { state: 'owned' }, now);
    const characterId = (index, name, lookupCharacter) => lookupCharacter(index, name)?.id || null;

    function same(a, b) {
        if (a === b) return true;
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length
            && keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]));
    }

    function mergeRows(base, local, remote, fields) {
        const byId = (rows) => new Map(rows.map((row) => [row.id, row]));
        const [before, here, there] = [base, local, remote].map(byId);
        const ids = new Set([...there.keys(), ...here.keys()]);
        return Array.from(ids, (id) => {
            const previous = before.get(id);
            const left = here.get(id);
            const right = there.get(id);
            // 只有明確的 state 變更才會移入垃圾桶，缺列時保留仍存在的資料。
            if (!left || !right) return right || left;
            // 無基準時各欄位共用同一個時間判斷，直接選列也保留了兩邊相同的值。
            if (!previous) return left.updatedAt > right.updatedAt ? left : right;
            const combined = { ...right };
            // 連同這版不認得的欄位一起合併，之後加新欄位時舊頁面才不會把修改變回舊值
            for (const field of new Set([...fields, ...Object.keys(left), ...Object.keys(previous)])) {
                if (field === 'id' || field === 'updatedAt' || same(left[field], previous[field])) continue;
                if (Object.hasOwn(left, field)) combined[field] = left[field];
                else delete combined[field];
            }
            combined.updatedAt = Math.max(left.updatedAt, right.updatedAt);
            return combined;
        });
    }

    function mergeRoster(base, local, remote) {
        const accounts = mergeRows(base.accounts, local.accounts, remote.accounts, ACCOUNT_FIELDS);
        const units = {};
        for (const { id } of accounts) {
            const lists = [base, local, remote].map((roster) => roster.units[id] || []);
            const merged = mergeRows(...lists, UNIT_FIELDS);
            if (merged.length) units[id] = merged;
        }
        return { accounts, units };
    }

    function mergeLocalIntoCloud(local, cloud, importedLocal = emptyRoster()) {
        // 同一筆抽卡可能在離線和雲端各自加入。以雲端 unit 為準，併入本機新增註記與明確的垃圾桶變更。
        const sourceKey = ({ rid, name, k }) => JSON.stringify([rid, name, k]);
        const cloudSources = new Map();
        for (const [accountId, units] of Object.entries(cloud.units)) {
            units.forEach((unit) => {
                if (unit.from) cloudSources.set(sourceKey(unit.from), { accountId, unit });
            });
        }

        const duplicates = new Map();
        const units = Object.fromEntries(Object.entries(local.units).map(([accountId, list]) => [
            accountId, list.filter((unit) => {
                const match = unit.from && cloudSources.get(sourceKey(unit.from));
                if (!match || (match.accountId === accountId && match.unit.id === unit.id)) return true;
                const previous = importedLocal.units[accountId]?.find((row) => row.id === unit.id);
                duplicates.set(match.unit, { unit, previous });
                return false;
            })
        ]));
        const merged = mergeRoster(importedLocal, { ...local, units }, cloud);
        if (!duplicates.size) return merged;

        const accounts = new Map(merged.accounts.map((account) => [account.id, account]));
        const cloudAccounts = ordered(cloud.accounts);
        for (const { id } of local.accounts) {
            const original = local.units[id];
            if (!original?.length || units[id].length || merged.units[id]?.length) continue;
            // 此帳號的每隻角色都已由另一份來源相同的雲端列保留。
            const matches = new Map();
            for (const { from } of original) {
                const { accountId } = cloudSources.get(sourceKey(from));
                matches.set(accountId, (matches.get(accountId) || 0) + 1);
            }
            const target = cloudAccounts.filter((account) => matches.has(account.id))
                .sort((a, b) => a.state.localeCompare(b.state) || matches.get(b.id) - matches.get(a.id))[0];
            const source = accounts.get(id);
            const destination = accounts.get(target.id);
            const updatedAt = Math.max(source.updatedAt, destination.updatedAt);
            accounts.set(id, { ...source, state: 'trashed', updatedAt });
            accounts.set(target.id, {
                ...destination, gachaNames: [...new Set([...destination.gachaNames, ...source.gachaNames])], updatedAt
            });
        }
        merged.accounts = [...accounts.values()];

        for (const [accountId, list] of Object.entries(merged.units)) {
            merged.units[accountId] = list.map((unit) => {
                const match = unit.from && cloudSources.get(sourceKey(unit.from));
                const duplicate = match?.accountId === accountId && duplicates.get(match.unit);
                if (!duplicate) return unit;
                const { unit: localUnit, previous } = duplicate;
                const addedTags = localUnit.tags.filter((tag) => !previous?.tags.includes(tag));
                const tags = [...new Set([...unit.tags, ...addedTags])];
                const cid = unit.cid ?? localUnit.cid;
                const changedState = previous ? previous.state !== localUnit.state
                    : localUnit.state === 'trashed' && localUnit.updatedAt > unit.updatedAt;
                const state = changedState ? localUnit.state : unit.state;
                if (same(tags, unit.tags) && cid === unit.cid && state === unit.state) return unit;
                return { ...unit, tags, cid, state, updatedAt: Math.max(unit.updatedAt, localUnit.updatedAt) };
            });
        }
        return merged;
    }

    const validCid = (cid) => typeof cid === 'string' && /^c\d+$/.test(cid);
    const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
    const strings = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');
    const validRow = (row, prefix) => isObject(row) && validId(row.id, prefix)
        && typeof row.name === 'string' && !!row.name.trim()
        && ['owned', 'trashed'].includes(row.state) && Number.isFinite(row.updatedAt);
    const validAccounts = (rows) => Array.isArray(rows)
        && rows.every((row) => validRow(row, 'a') && strings(row.gachaNames) && Number.isSafeInteger(row.order))
        && new Set(rows.map((row) => row.id)).size === rows.length;
    const validUnits = (rows) => Array.isArray(rows) && rows.every((row) => validRow(row, 'u')
        && (row.cid === null || validCid(row.cid)) && strings(row.tags) && Number.isFinite(row.createdAt)
        && (row.from === null || (isObject(row.from) && typeof row.from.rid === 'string'
            && typeof row.from.name === 'string' && Number.isSafeInteger(row.from.k))))
        && new Set(rows.map((row) => row.id)).size === rows.length;

    // 以前存進去的數字超出範圍：讀的時候換成可用的值，不讓整份清單打不開，下次儲存就會改好
    const repairAccounts = (rows) => (Array.isArray(rows) ? rows.map((row) => (typeof row?.order === 'number'
        && !Number.isSafeInteger(row.order) ? { ...row, order: ORDER_MAX } : row)) : rows);
    const repairUnits = (rows) => (Array.isArray(rows) ? rows.map((row) => (typeof row?.from?.k === 'number'
        && !Number.isSafeInteger(row.from.k) ? { ...row, from: { ...row.from, k: Number.MAX_SAFE_INTEGER } } : row)) : rows);
    // 寫入前用讀取時的同一套規則檢查，不會存進一份之後讀不出來的清單
    function assertRoster(data) {
        if (validAccounts(data.accounts) && Object.values(data.units).every(validUnits)) return data;
        throw Object.assign(new Error('持有清單的內容不正確，沒有儲存。'), { code: 'roster-invalid' });
    }

    class LocalRosterFormatError extends Error {
        constructor() {
            super('本機清單格式錯誤');
        }
    }

    function parseJson(raw) {
        try { return JSON.parse(raw); } catch { return null; }
    }

    function parseRoster(raw) {
        if (raw === null) return emptyRoster();
        const parsed = parseJson(raw);
        const roster = isObject(parsed) && isObject(parsed.units) ? { ...parsed, accounts: repairAccounts(parsed.accounts),
            units: Object.fromEntries(Object.entries(parsed.units).map(([id, units]) => [id, repairUnits(units)])) } : parsed;
        if (!isObject(roster) || !validAccounts(roster.accounts) || !isObject(roster.units)
            || Object.entries(roster.units).some(([id, units]) =>
                !roster.accounts.some((account) => account.id === id) || !validUnits(units))) {
            throw new LocalRosterFormatError();
        }
        return roster;
    }

    function uidFromKey(key) {
        const parts = parseJson(key);
        return strings(parts) && parts.length === 2 ? parts[1] : key;
    }

    function importedUids(storage) {
        const stored = parseJson(storage.getItem(IMPORTED_UIDS_KEY));
        const result = new Set(strings(stored) ? stored : []);
        for (let index = 0; index < storage.length; index++) {
            const name = storage.key(index);
            if (!name?.startsWith(IMPORT_PREFIX)) continue;
            // 階段 1 的記號以 [appId, uid] 作為 key，舊用戶也要保留跨帳號確認。
            result.add(uidFromKey(name.slice(IMPORT_PREFIX.length)));
        }
        return result;
    }

    async function withLock(locks, name, task) {
        let started = false;
        try {
            if (locks && typeof locks.request === 'function') {
                return await locks.request(name, () => {
                    started = true;
                    return task();
                });
            }
        } catch (error) {
            if (started) throw error;
        }
        // 雲端仍以交易保護；本機在同一段同步程式內重讀並寫入。
        return task();
    }

    function createLocalStore({ storage, locks }) {
        const read = () => parseRoster(storage.getItem(LOCAL_KEY));
        function save(base, edited) {
            return withLock(locks, LOCAL_KEY, () => {
                const data = assertRoster(mergeRoster(base, edited, read()));
                storage.setItem(LOCAL_KEY, JSON.stringify(data));
                return data;
            });
        }
        function resetCorrupt(backupRaw) {
            return withLock(locks, LOCAL_KEY, async () => {
                const raw = storage.getItem(LOCAL_KEY);
                try {
                    parseRoster(raw);
                } catch (cause) {
                    if (!(cause instanceof LocalRosterFormatError)) throw cause;
                    // 下載啟動失敗時保留原字串，讓使用者可以重試。
                    await backupRaw(raw);
                    if (storage.getItem(LOCAL_KEY) === raw) storage.removeItem(LOCAL_KEY);
                }
            });
        }
        const update = (edit) => withLock(locks, LOCAL_KEY, () => {
            const base = read();
            const data = edit(base);
            if (data !== base) storage.setItem(LOCAL_KEY, JSON.stringify(assertRoster(data)));
            return data;
        });
        return { read, save, update, resetCorrupt, hasImported: () => importedUids(storage).size > 0 };
    }

    // name 為 'accounts' 或帳號 id
    const cloudPath = (appId, uid, name) => ['artifacts', appId, 'users', uid, 'owned_data',
        name === 'accounts' ? 'owned_accounts' : 'owned_units_' + name];

    function firestoreTransact({ db, doc, runTransaction, appId, uid, check, before }) {
        const ref = (name) => doc(db, ...cloudPath(appId, uid, name));
        return (work) => runTransaction(db, async (tx) => {
            check();
            const finish = await before?.(tx);
            const result = await work({
                async get(name) {
                    const snapshot = await tx.get(ref(name));
                    check();
                    return snapshot.exists() ? snapshot.data() : null;
                },
                set(name, data) {
                    check();
                    tx.set(ref(name), data);
                },
            });
            check();
            finish?.();
            return result;
        });
    }

    function createCloudStore({
        localStore, storage, key, uid = uidFromKey(key), locks, transact, backup, confirmImport, onInvalidLocal, onImportFailed, now = Date.now
    }) {
        const importKey = IMPORT_PREFIX + key;
        const locked = (task) => withLock(locks, LOCAL_KEY + '.cloud.' + key, task);

        async function readCloud(transaction, localAccounts = []) {
            const accountDoc = await transaction.get('accounts');
            const accounts = readRows(accountDoc, 'accounts', repairAccounts, validAccounts);
            // 合併只會保留本機或雲端仍列出的帳號，寫入前先讀這些帳號的全部角色文件。
            // 識別字太長的帳號在雲端不可能有角色文件，跳過它，其他帳號照常讀。
            const ids = new Set([...accounts, ...localAccounts].map(({ id }) => id).filter((id) => id.length <= CLOUD_ID_MAX));
            const unitDocs = new Map(await Promise.all(Array.from(ids, async (id) => [id, await transaction.get(id)])));
            const units = {};
            for (const [id, doc] of unitDocs) {
                const list = readRows(doc, 'units', repairUnits, validUnits);
                if (list.length) units[id] = list;
            }
            return { data: { accounts, units }, accountDoc, unitDocs };
        }

        function readRows(doc, field, repair, validate) {
            if (doc === null) return [];
            const rows = repair(doc[field]);
            if (!Number.isSafeInteger(doc.version) || doc.version < 0 || !validate(rows)) {
                throw new Error('雲端持有清單格式錯誤');
            }
            return rows;
        }

        function writeCloud(transaction, remote, data) {
            assertRoster(data);
            const existing = new Set(remote.data.accounts.map(({ id }) => id));
            if (data.accounts.some(({ id }) => id.length > CLOUD_ID_MAX && (!existing.has(id) || data.units[id]))) {
                throw Object.assign(new Error('帳號識別字太長，雲端無法儲存。'), { code: 'roster-invalid' });
            }
            const lastUpdated = now();
            function write(key, oldDoc, field, rows) {
                if (same(oldDoc?.[field] || [], rows)) return;
                const version = (oldDoc?.version || 0) + 1;
                transaction.set(key, { [field]: rows, version, lastUpdated });
            }
            write('accounts', remote.accountDoc, 'accounts', data.accounts);
            for (const [id, units] of Object.entries(data.units)) {
                write(id, remote.unitDocs.get(id), 'units', units);
            }
        }

        const read = () => transact(async (tx) => (await readCloud(tx)).data);
        const save = (base, edited) => locked(() => transact(async (tx) => {
            const remote = await readCloud(tx, edited.accounts);
            const data = mergeRoster(base, edited, remote.data);
            writeCloud(tx, remote, data);
            return data;
        }));

        const update = (edit) => locked(() => transact(async (tx) => {
            const remote = await readCloud(tx);
            const data = edit(remote.data);
            if (data === remote.data) return data;
            // 編輯函式可能新建帳號與角色。所有角色文件仍要在寫入前讀取。
            const newIds = Object.keys(data.units).filter((id) => !remote.unitDocs.has(id));
            await Promise.all(newIds.map(async (id) => {
                const doc = await tx.get(id);
                if (doc !== null) throw new Error('帳號的角色文件已存在，請再試一次。');
                remote.unitDocs.set(id, doc);
            }));
            writeCloud(tx, remote, data);
            return data;
        }));

        function importLocal() {
            // 匯入固定先取本機鎖再取雲端鎖，讓不同 uid 也依序確認並寫入匯入紀錄。
            return withLock(locks, LOCAL_KEY, () => locked(async () => {
                let local;
                try {
                    local = localStore.read();
                } catch (cause) {
                    if (!(cause instanceof LocalRosterFormatError)) throw cause;
                    onInvalidLocal?.();
                    return;
                }
                if (!local.accounts.length) return;
                let imported;
                const marker = storage.getItem(importKey);
                try {
                    imported = parseRoster(marker);
                } catch (cause) {
                    if (!(cause instanceof LocalRosterFormatError)) throw cause;
                    imported = emptyRoster();
                }
                if (same(local, imported)) return;
                const previousUids = importedUids(storage);
                if (marker !== null) previousUids.add(uid);
                if (previousUids.size && !previousUids.has(uid)
                    && await confirmImport?.({ uid, importedUids: [...previousUids] }) !== true) return;

                let backedUp;
                const merge = transact(async (tx) => {
                    const remote = await readCloud(tx, local.accounts);
                    const merged = mergeLocalIntoCloud(local, remote.data, imported);
                    if (!same(remote.data, merged)) {
                        // 交易重跑若讀到另一個版本的清單，提交前備份新的內容。
                        if (remote.data.accounts.length && !same(backedUp, remote.data)) {
                            await backup(remote.data);
                            backedUp = remote.data;
                        }
                        writeCloud(tx, remote, merged);
                    }
                    return merged;
                });
                let data;
                try {
                    data = await merge;
                } catch (cause) {
                    // 雲端不收這份本機清單，再試也一樣：先照常使用雲端清單。連讀都讀不到就由 read() 回報。
                    if (!IMPORT_REFUSED.includes(cause?.code)) throw cause;
                    const cloud = await read();
                    onImportFailed?.();
                    return cloud;
                }

                // 只記錄這次成功匯入的本機內容。雲端資料留在雲端與本分頁記憶體。
                previousUids.add(uid);
                // 各自嘗試保留帳號紀錄和合併基準，寫入失敗時交易已完成。
                try { storage.setItem(IMPORTED_UIDS_KEY, JSON.stringify([...previousUids])); } catch {}
                try { storage.setItem(importKey, JSON.stringify(local)); } catch {}
                return data;
            })).then((data) => data ?? read());
        }
        return { read, save, update, importLocal };
    }

    const api = {
        LOCAL_KEY, CLOUD_ID_MAX, emptyRoster, makeId, ordered, addAccount, renameAccount, moveAccount, trashAccount, restoreAccount,
        addUnit, addGachaUnits, renameUnit, setUnitTags, trashUnit, restoreUnit, characterId, mergeRoster, mergeLocalIntoCloud,
        createLocalStore, createCloudStore, firestoreTransact, cloudPath, LocalRosterFormatError
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.MSOwned = api;
})(this);
