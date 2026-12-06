// 持有角色清單。瀏覽器：MSOwned；Node：require('./owned.js')。
// emptyRoster() → { accounts, units }。makeId('a' 或 'u', token) 建立 id。
// addAccount / renameAccount / moveAccount / trashAccount / restoreAccount：回傳新清單。
// addUnit / setUnitTags / trashUnit / restoreUnit：按帳號操作，回傳新清單。
// characterId(index, name, lookupCharacter) → 名冊編號或 null，可傳入 pools.js 的查詢函式。
// mergeRoster(base, local, remote) 依 id、依欄位三方合併；同一欄有衝突時用 local。
// mergeLocalIntoCloud(local, cloud, importedLocal?) 以上次匯入的本機清單為基準。
// createLocalStore({ storage, locks? }) → read(), save(base, edited)。
// createCloudStore({ localStore, storage, key, locks?, transact, backup, now? })
//   → read(), save(base, edited), importLocal()。key 須包含 appId 與登入 uid。
//   transact(work) 以交易執行 work({ get(key), set(key, doc) })。
//   文件 key 為 'accounts' 或帳號 id。get 回傳文件物件或 null，set 暫存待提交的文件。
//   backup(cloud) 於匯入有變更且提交前執行，接收雲端清單。失敗時拋錯會阻止提交。
//   純操作所需的 id 與更新時間由呼叫端提供（毫秒）。
(function (root) {
    'use strict';

    const LOCAL_KEY = 'ms.shared.ownedRoster';
    const ACCOUNT_FIELDS = ['name', 'gachaNames', 'order', 'state'];
    const UNIT_FIELDS = ['name', 'cid', 'tags', 'from', 'state'];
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
        const order = Math.max(-1, ...data.accounts.map((account) => account.order)) + 1;
        const account = { id, name: cleanName(name), gachaNames: [], order, state: 'owned', updatedAt: now };
        return { ...data, accounts: [...data.accounts, account] };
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

    function updateUnit(data, accountId, id, changes, now) {
        const list = unitsOf(data, accountId);
        if (!list.some((unit) => unit.id === id)) throw new Error('找不到角色');
        const units = list.map((unit) => unit.id === id ? { ...unit, ...changes, updatedAt: now } : unit);
        return { ...data, units: { ...data.units, [accountId]: units } };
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
        const ids = new Set([...there.keys(), ...here.keys(), ...before.keys()]);
        return Array.from(ids, (id) => {
            const previous = before.get(id);
            const left = here.get(id);
            const right = there.get(id);
            // 只有明確的 state 變更才會移入垃圾桶，缺列時保留仍存在的資料。
            if (!left || !right) return right || left || previous;
            const combined = { ...right };
            for (const field of fields) {
                if (!previous || !same(left[field], previous[field])) combined[field] = left[field];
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
            if (lists.some((list) => list.length)) units[id] = mergeRows(...lists, UNIT_FIELDS);
        }
        return { accounts, units };
    }

    function mergeLocalIntoCloud(local, cloud, importedLocal = emptyRoster()) {
        return mergeRoster(importedLocal, local, cloud);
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

    function readStored(storage, key) {
        const raw = storage.getItem(key);
        if (raw === null) return emptyRoster();
        const roster = JSON.parse(raw);
        if (!isObject(roster) || !validAccounts(roster.accounts) || !isObject(roster.units)
            || Object.entries(roster.units).some(([id, units]) =>
                !roster.accounts.some((account) => account.id === id) || !validUnits(units))) {
            throw new Error('本機持有清單格式錯誤');
        }
        return roster;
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
        const read = () => readStored(storage, LOCAL_KEY);
        function save(base, edited) {
            return withLock(locks, LOCAL_KEY, () => {
                const data = mergeRoster(base, edited, read());
                storage.setItem(LOCAL_KEY, JSON.stringify(data));
                return data;
            });
        }
        return { read, save };
    }

    function createCloudStore({ localStore, storage, key, locks, transact, backup, now = Date.now }) {
        const importKey = LOCAL_KEY + '.imported.' + key;
        const locked = (task) => withLock(locks, LOCAL_KEY + '.cloud.' + key, task);

        async function readCloud(transaction) {
            const accountDoc = await transaction.get('accounts');
            const accounts = readRows(accountDoc, 'accounts', validAccounts);
            const unitDocs = new Map(await Promise.all(accounts.map(async ({ id }) => [id, await transaction.get(id)])));
            const units = {};
            for (const [id, doc] of unitDocs) {
                const list = readRows(doc, 'units', validUnits);
                if (list.length) units[id] = list;
            }
            return { data: { accounts, units }, accountDoc, unitDocs };
        }

        function readRows(doc, field, validate) {
            if (doc === null) return [];
            if (!Number.isSafeInteger(doc.version) || doc.version < 0 || !validate(doc[field])) {
                throw new Error('雲端持有清單格式錯誤');
            }
            return doc[field];
        }

        function writeCloud(transaction, remote, data) {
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
            const remote = await readCloud(tx);
            const data = mergeRoster(base, edited, remote.data);
            writeCloud(tx, remote, data);
            return data;
        }));

        function importLocal() {
            return locked(async () => {
                const local = localStore.read();
                const imported = readStored(storage, importKey);
                if (!local.accounts.length || same(local, imported)) return read();

                let backedUp;
                const data = await transact(async (tx) => {
                    const remote = await readCloud(tx);
                    const merged = mergeLocalIntoCloud(local, remote.data, imported);
                    if (!same(remote.data, merged)) {
                        // 交易重跑若讀到另一個版本的清單，提交前備份新的內容。
                        if (!same(backedUp, remote.data)) {
                            await backup(remote.data);
                            backedUp = remote.data;
                        }
                        writeCloud(tx, remote, merged);
                    }
                    return merged;
                });

                // 只記錄這次成功匯入的本機內容。雲端資料留在雲端與本分頁記憶體。
                storage.setItem(importKey, JSON.stringify(local));
                return data;
            });
        }
        return { read, save, importLocal };
    }

    const api = {
        LOCAL_KEY, emptyRoster, makeId, ordered, addAccount, renameAccount, moveAccount, trashAccount, restoreAccount,
        addUnit, setUnitTags, trashUnit, restoreUnit, characterId, mergeRoster, mergeLocalIntoCloud,
        createLocalStore, createCloudStore
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.MSOwned = api;
})(this);
