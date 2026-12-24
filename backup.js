// 全部工具的備份與還原（首頁用）。只處理登入後的雲端資料；各工具仍有自己的單一備份。
// 前半是不碰畫面的純邏輯（tests/backup.test.js），後半是首頁的按鈕。
(function (root) {
    'use strict';

    const FORMAT = 'ms-toolbox-backup';
    const FORMAT_VERSION = 1;
    const FRUIT_SCHEMA = 2;   // 果實存檔看得懂的最新格式，同 fruit-assign/owned-slot.js
    const DEFAULT_SLOTS = ['default', 'slot2', 'slot3', 'slot4'];   // 果實還沒存過清單時的預設存檔

    const shared = () => root?.MSShared || require('./shared/shared.js');
    const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
    const list = (value) => (Array.isArray(value) ? value : []);
    const clone = (value) => JSON.parse(JSON.stringify(value));
    const live = (row) => row.state !== 'trashed';

    // version、lastUpdated 是寫入次數與時間，不屬於內容
    function content(doc) {
        if (!doc) return null;
        const { version, lastUpdated, ...rest } = doc;
        return clone(rest);
    }

    // =====================================================
    // 讀取：read(key) 回傳文件內容或 null。
    // key：gacha、accounts、units:<帳號>、slots、save:<存檔>、bond
    // =====================================================
    const slotIds = (doc) => (doc ? list(doc.slots).map((slot) => slot?.id).filter((id) => typeof id === 'string' && id) : DEFAULT_SLOTS);

    // extra：備份檔裡的資料；它的帳號與存檔也要一起讀，才知道現在有沒有
    async function readAll(read, extra) {
        const [gacha, accounts, slots, bond] = await Promise.all(['gacha', 'accounts', 'slots', 'bond'].map(read));
        const accountIds = new Set([...list(accounts?.accounts), ...list(extra?.accounts?.accounts)].map((row) => row.id)
            .filter((id) => String(id).length <= (shared().LIMITS?.id ?? 1400)));   // 編號太長的帳號在雲端不可能有角色文件，讀了會讓整份備份失敗
        const saveIds = new Set(['default', ...slotIds(slots), ...Object.keys(extra?.saves || {})]);
        const load = async (ids, prefix) => Object.fromEntries((await Promise.all([...ids].map(async (id) => [id, await read(prefix + id)])))
            .filter(([, doc]) => doc));
        const [units, saves] = await Promise.all([load(accountIds, 'units:'), load(saveIds, 'save:')]);
        return { gacha, accounts, units, slots, saves, bond };
    }

    const mapValues = (map, fn) => Object.fromEntries(Object.entries(map || {}).map(([key, value]) => [key, fn(value)]));
    const contents = (raw) => ({
        gacha: content(raw.gacha), accounts: content(raw.accounts), units: mapValues(raw.units, content),
        slots: content(raw.slots), saves: mapValues(raw.saves, content), bond: content(raw.bond),
    });

    const makeBackup = (raw, now = new Date()) => ({
        format: FORMAT, formatVersion: FORMAT_VERSION, exportedAt: now.toISOString(), data: contents(raw),
    });

    // =====================================================
    // 檢查備份檔：看不懂就丟錯，不寫入任何資料
    // =====================================================
    const validId = (id, prefix) => typeof id === 'string' && new RegExp(`^${prefix}_[\\w-]+$`).test(id);
    const texts = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');
    const validRow = (row, prefix) => isObject(row) && validId(row.id, prefix) && typeof row.name === 'string' && !!row.name.trim()
        && ['owned', 'trashed'].includes(row.state) && Number.isFinite(row.updatedAt);
    // 和 shared/owned.js 的 validAccounts、validUnits 同一套規則：不合的寫進雲端，持有清單會整份打不開
    const validAccount = (row) => validRow(row, 'a') && texts(row.gachaNames) && Number.isSafeInteger(row.order);
    const validUnit = (row) => validRow(row, 'u') && (row.cid === null || (typeof row.cid === 'string' && /^c\d+$/.test(row.cid)))
        && texts(row.tags) && Number.isFinite(row.createdAt)
        && (row.from === null || (isObject(row.from) && typeof row.from.rid === 'string'
            && typeof row.from.name === 'string' && Number.isSafeInteger(row.from.k)));
    const unique = (rows) => new Set(rows.map((row) => String(row.id))).size === rows.length;
    // 抽卡、羈絆頁讀取時會丟掉看不懂的列；這裡用同一套條件先略過並告訴使用者，才不會以為還原了、打開卻是空的
    function validDate(value) {
        const match = typeof value === 'string' && value.trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
        if (!match) return false;
        const [y, m, d] = match.slice(1).map(Number);
        const date = new Date(Date.UTC(y, m - 1, d));
        return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
    }
    const validRecord = (row) => isObject(row) && validDate(row.date) && typeof row.event === 'string' && !!row.event.trim()
        && typeof row.account === 'string' && !!row.account;
    const hasId = (row) => isObject(row) && typeof row.id === 'string' && !!row.id;
    const nested = (value, inArray = false) => (Array.isArray(value) ? inArray || value.some((item) => nested(item, true))
        : isObject(value) && Object.values(value).some((item) => nested(item)));
    // 和 fruit-assign/owned-slot.js 的 validate、assertBackup 同一套規則（tests/backup.test.js 會比對）
    const mapOf = (value, valid, key = /^/) => isObject(value) && Object.entries(value).every(([id, item]) => key.test(id) && valid(item));
    const cells = (type) => (value) => Array.isArray(value) && value.every((item) => item == null || typeof item === type);
    const optional = (value, valid) => value == null || valid(value);
    function validSave(save) {
        if (!isObject(save) || !optional(save.recordName, (value) => typeof value === 'string') || !optional(save.bankAssignments, cells('string')) || !optional(save.fruitCategories, (value) => mapOf(value, texts))) return false;
        if (save.schema === FRUIT_SCHEMA) {
            const ids = [save.units, save.storageUnits];
            return validId(save.ownedAccountId, 'a') && ids.every((rows) => Array.isArray(rows) && rows.every((id) => validId(id, 'u')))
                && new Set(ids.flat()).size === ids.flat().length
                && ['unitFruits', 'storageUnitFruits'].every((field) => mapOf(save[field], cells('string'), /^u_[\w-]+$/))
                && mapOf(save.unitObtained, cells('boolean'), /^u_[\w-]+$/);
        }
        return save.schema === undefined && optional(save.characters, texts) && optional(save.storageCharacters, texts)
            && ['fruitAssignments', 'storageAssignments'].every((field) => optional(save[field], (value) => mapOf(value, cells('string'))))
            && optional(save.fruitObtained, (value) => mapOf(value, (item) => item == null || typeof item === 'object'));
    }

    // 存檔編號會當成文件名稱與物件的鍵，不能和內建的名稱相同
    const validSaveId = (id) => typeof id === 'string' && /^[\w-]{1,100}$/.test(id) && !(id in {});

    function parseBackup(file) {
        const fail = (text) => { throw new Error(text); };
        if (!isObject(file)) fail('這不是工具箱的備份檔。');
        let data;
        if (file.format === FORMAT) {
            if (!Number.isInteger(file.formatVersion) || file.formatVersion < 1) fail('備份檔的格式版本不正確。');
            if (file.formatVersion > FORMAT_VERSION) fail('這份備份來自較新的版本，請重新整理頁面後再試。');
            data = file.data;
        } else if (Array.isArray(file.accounts) && isObject(file.units) && !Array.isArray(file.roster)) {
            data = { accounts: { accounts: file.accounts }, units: mapValues(file.units, (units) => ({ units })) };   // 「我的角色」自動下載的備份
        } else fail('這不是工具箱的全部備份。單一工具的備份，請到那個工具的「資料管理與備份」載入。');
        if (!isObject(data)) fail('備份檔的內容不完整。');
        const check = (kind, part, name) => {
            const problem = part && shared().importProblem?.(kind, part);
            if (problem) fail(`備份檔裡「${name}」${problem}，沒有還原任何資料。`);
        };
        check('gacha', data.gacha?.records, '抽卡紀錄');
        check('owned', data.accounts && { accounts: data.accounts.accounts, units: Object.fromEntries(Object.entries(data.units || {}).map(([id, doc]) => [id, doc?.units])) }, '我的角色');
        const saveCount = Object.keys(data.saves || {}).length;
        if (saveCount > (shared().LIMITS?.saves ?? Infinity)) fail(`備份檔裡「果實分配」存檔太多（${saveCount}），沒有還原任何資料。`);
        Object.values(data.saves || {}).forEach((save) => check('fruit', save, '果實分配'));
        check('bond', data.bond, '羈絆場次');
        data = clone(data);
        const { repairOwnedAccounts = (rows) => rows, repairOwnedUnits = (rows) => rows } = shared();
        if (isObject(data.accounts)) data.accounts.accounts = repairOwnedAccounts(data.accounts.accounts);
        for (const doc of Object.values(data.units || {})) if (isObject(doc)) doc.units = repairOwnedUnits(doc.units);

        const bad = (name) => fail(`備份檔裡「${name}」的內容不正確，沒有還原任何資料。`);
        const { gacha = null, accounts = null, units = {}, slots = null, saves = {}, bond = null } = data;
        if (gacha && !(Array.isArray(gacha.records))) bad('抽卡紀錄');
        if (accounts && !(Array.isArray(accounts.accounts) && accounts.accounts.every(validAccount) && unique(accounts.accounts))) bad('我的角色');
        // 資料庫不收「清單裡直接放清單」，有就代表檔案壞了
        for (const [part, name] of [[gacha, '抽卡紀錄'], [[accounts, units], '我的角色'], [[slots, saves], '果實分配'], [bond, '羈絆場次']]) {
            if (list(part).length ? part.some((item) => nested(item)) : nested(part)) bad(name);
        }
        if (!isObject(units)) bad('我的角色');
        const known = new Set(list(accounts?.accounts).map((row) => row.id));
        for (const [id, doc] of Object.entries(units)) {
            if (!known.has(id)) { delete units[id]; continue; }   // 帳號清單沒有的角色文件用不到
            if (!isObject(doc) || !Array.isArray(doc.units) || !doc.units.every(validUnit) || !unique(doc.units)) bad('我的角色');
        }
        if (!isObject(saves) || (slots && !(Array.isArray(slots.slots) && slots.slots.every((slot) => isObject(slot) && validSaveId(slot.id) && optional(slot.name, (name) => typeof name === 'string'))))) bad('果實分配');
        for (const [id, save] of Object.entries(saves)) {
            if (save?.schema > FRUIT_SCHEMA) fail('備份檔裡的果實存檔來自較新的版本，請重新整理頁面後再試。');
            if (!validSaveId(id) || !validSave(save)) bad('果實分配');
        }
        if (bond && !(Array.isArray(bond.accounts) && Array.isArray(bond.roster))) bad('羈絆場次');
        let skipped = 0;
        const keep = (rows, valid) => { const good = rows.filter(valid); skipped += rows.length - good.length; return good; };
        if (gacha) gacha.records = keep(gacha.records, validRecord);
        if (bond) Object.assign(bond, { accounts: keep(bond.accounts, hasId), roster: keep(bond.roster, hasId) });
        return { gacha, accounts, units, slots, saves, bond, skipped };
    }

    // =====================================================
    // 各工具現在有多少資料
    // =====================================================
    const isEmptySave = (save) => !save || !['units', 'storageUnits', 'characters', 'storageCharacters', 'bankAssignments']
        .some((field) => list(save[field]).some(Boolean));
    // 補回時能不能放進這個位置：沒有角色與鳥籠，而且綁定、名稱、自訂果實備份裡都有，換掉不會少東西
    function replaceable(save, wanted) {
        if (!isEmptySave(save)) return false;
        if (!save) return true;
        const sameOrNone = (field) => !save[field] || save[field] === wanted[field];
        return sameOrNone('ownedAccountId') && sameOrNone('recordName') && Object.entries(save.fruitCategories || {})
            .every(([name, fruits]) => fruits.every((fruit) => list(wanted.fruitCategories?.[name]).includes(fruit)) && !!wanted.fruitCategories?.[name]);
    }
    const listed = (data) => { const ids = new Set(['default', ...slotIds(data.slots)]); return Object.entries(data.saves).filter(([id]) => ids.has(id)); };

    function summarize(data) {
        const owned = list(data.accounts?.accounts).filter(live);
        return {
            gacha: list(data.gacha?.records).length,
            owned: owned.reduce((sum, row) => sum + list(data.units[row.id]?.units).filter(live).length, 0),
            fruit: listed(data).filter(([, save]) => !isEmptySave(save)).length,
            bond: list(data.bond?.accounts).length,
        };
    }

    const TOOLS = [
        { id: 'gacha', name: '抽卡紀錄', unit: '筆' },
        { id: 'owned', name: '我的角色', unit: '隻' },
        { id: 'fruit', name: '果實分配', unit: '個存檔' },
        { id: 'bond', name: '羈絆場次', unit: '個帳號' },
    ];
    // 備份裡有沒有東西：垃圾桶裡的角色、羈絆只有隊友名單也算
    const hasData = (data, id) => ({
        gacha: list(data.gacha?.records).length > 0,
        owned: list(data.accounts?.accounts).length > 0,
        fruit: Object.values(data.saves).some((save) => !isEmptySave(save)),
        bond: list(data.bond?.accounts).length + list(data.bond?.roster).length > 0,
    }[id]);
    const hasDoc = (data, id) => ({ gacha: !!data.gacha, owned: !!data.accounts, fruit: Object.keys(data.saves).length > 0, bond: !!data.bond }[id]);

    // 可以選的做法，第一個是預設。備份當時就是空的：預設不動，但可以換回空的（用「還原前備份」退回時需要）
    function choices(current, backup, id) {
        if (!hasDoc(backup, id)) return ['keep'];
        if (!hasData(backup, id)) return ['keep', 'replace'];
        if (id === 'bond') return hasData(current, id) ? ['keep', 'replace'] : ['replace', 'keep'];
        return ['add', 'keep', 'replace'];
    }

    // =====================================================
    // 還原計畫：回傳要寫入的文件 { key: 內容 }（只列有變的）與說明
    // modes：{ gacha, owned, fruit, bond } 各是 keep（不動）、add（補回缺少的）、replace（換成備份）
    // =====================================================
    function planRestore(current, backup, modes, now = Date.now()) {
        const notes = [];
        const next = clone(current);
        const saves = clone(backup.saves);   // 角色編號可能要改成現有的那一隻
        const mode = { ...modes };
        // 抽卡、果實會用到「我的角色」的編號：至少補回缺少的，才不會對不到角色
        if (mode.owned === 'keep' && hasData(backup, 'owned') && (mode.gacha !== 'keep' || mode.fruit !== 'keep')) mode.owned = 'add';

        if (mode.gacha === 'replace') next.gacha = backup.gacha;
        if (mode.gacha === 'add') {
            const have = new Set(list(current.gacha?.records).map((row) => String(row.id)));
            next.gacha = { ...backup.gacha, ...current.gacha,
                records: [...list(current.gacha?.records), ...backup.gacha.records.filter((row) => !have.has(String(row.id)))] };
        }

        if (mode.owned === 'add') addOwned(next, backup, saves, now);
        if (mode.owned === 'replace') replaceOwned(next, backup, now);
        if (mode.fruit !== 'keep') restoreSaves(next, { ...backup, saves }, mode.fruit, notes);
        if (mode.owned !== 'keep' || mode.fruit !== 'keep') keepSavesUsable(current, next, now);
        if (mode.bond === 'replace') next.bond = backup.bond;

        const flat = (data) => ({
            gacha: data.gacha, accounts: data.accounts, slots: data.slots, bond: data.bond,
            ...Object.fromEntries(Object.entries(data.units).map(([id, doc]) => ['units:' + id, doc])),
            ...Object.fromEntries(Object.entries(data.saves).map(([id, doc]) => ['save:' + id, doc])),
        });
        const before = flat(current);
        const docs = Object.fromEntries(Object.entries(flat(next))
            .filter(([key, doc]) => doc && JSON.stringify(doc) !== JSON.stringify(before[key] ?? null)));
        return { docs: clone(docs), notes };
    }

    const sameSource = (a, b) => !!a && !!b && a.rid === b.rid && a.name === b.name && a.k === b.k;

    function addOwned(next, backup, saves, now) {
        const accounts = list(next.accounts?.accounts);
        const have = new Set(accounts.map((row) => row.id));
        const used = new Set(accounts.filter(live).flatMap((row) => row.gachaNames));   // 同一個抽卡帳號只能對到一個持有帳號
        const added = backup.accounts.accounts.filter((row) => !have.has(row.id))
            .map((row) => ({ ...row, gachaNames: row.gachaNames.filter((name) => !used.has(name)), updatedAt: now }));
        next.accounts = { ...backup.accounts, ...next.accounts, accounts: [...accounts, ...added] };
        for (const [id, doc] of Object.entries(backup.units)) {
            const units = list(next.units[id]?.units);
            const ids = new Set(units.map((row) => row.id));
            // 編號不同但來自同一筆抽卡的同一隻：已經有了，不再加一隻
            const same = new Map();   // 備份的編號 → 現有的編號
            const missing = doc.units.filter((row) => {
                if (ids.has(row.id)) return false;
                const found = units.find((unit) => sameSource(unit.from, row.from));
                if (found) same.set(row.id, found.id);
                return !found;
            });
            if (same.size) Object.values(saves).filter((save) => save.ownedAccountId === id).forEach((save) => renumber(save, same));
            if (missing.length) next.units[id] = { ...doc, ...next.units[id], units: [...units, ...missing.map((row) => ({ ...row, updatedAt: now }))] };
        }
    }

    // 果實存檔裡的角色編號換成現有的；換完重複的只留第一隻
    function renumber(save, same) {
        const to = (id) => same.get(id) || id;
        const seen = new Set();
        for (const field of ['units', 'storageUnits']) {
            save[field] = save[field].map(to).filter((id) => !seen.has(id) && seen.add(id));
        }
        for (const field of ['unitFruits', 'unitObtained', 'storageUnitFruits']) {
            const map = {};
            Object.entries(save[field]).forEach(([id, value]) => { if (!same.has(id) || !Object.hasOwn(save[field], to(id))) map[to(id)] = value; });
            save[field] = map;
        }
    }

    // 換成備份：備份沒有的帳號與角色移到垃圾桶，不真的刪除
    function replaceOwned(next, backup, now) {
        const merge = (rows, wanted) => {
            const ids = new Set(wanted.map((row) => row.id));
            return [...wanted.map((row) => ({ ...row, updatedAt: now })),
                ...rows.filter((row) => !ids.has(row.id)).map((row) => (live(row) ? { ...row, state: 'trashed', updatedAt: now } : row))];
        };
        next.accounts = { ...next.accounts, ...backup.accounts, accounts: merge(list(next.accounts?.accounts), backup.accounts.accounts) };
        for (const { id } of backup.accounts.accounts) {
            const rows = merge(list(next.units[id]?.units), list(backup.units[id]?.units));
            if (rows.length) next.units[id] = { ...next.units[id], ...backup.units[id], units: rows };
        }
    }

    function restoreSaves(next, backup, mode, notes) {
        const names = new Map([...list(backup.slots?.slots), ...list(next.slots?.slots)].map((slot) => [slot.id, typeof slot.name === 'string' ? slot.name : '']));
        const ids = [...new Set(['default', ...slotIds(next.slots)])];
        const order = [...new Set([...slotIds(backup.slots), ...Object.keys(backup.saves)])].filter((id) => backup.saves[id]);
        const nameOf = (id) => names.get(id) || backup.saves[id]?.recordName || id;
        const accounts = new Set(list(next.accounts?.accounts).map((row) => row.id));
        let wanted = order.filter((id) => (mode === 'replace' ? ids.includes(id) || !isEmptySave(backup.saves[id])
            : !isEmptySave(backup.saves[id]) && (!ids.includes(id) || replaceable(next.saves[id], backup.saves[id]))));
        // 一個帳號只能綁一個存檔。略過一個存檔時，它原本的內容會留著、又佔住一個帳號，所以每次略過都從頭再檢查
        for (;;) {
            const taken = new Map(ids.filter((id) => !wanted.includes(id) && next.saves[id]?.ownedAccountId).map((id) => [next.saves[id].ownedAccountId, id]));
            const clash = wanted.find((id) => {
                const account = backup.saves[id].ownedAccountId;
                if (!account) return false;
                if (!accounts.has(account)) { notes.push(`果實存檔「${nameOf(id)}」沒有還原：找不到它的持有帳號。`); return true; }
                if (taken.has(account)) { notes.push(`果實存檔「${nameOf(id)}」沒有還原：它的帳號現在綁在「${nameOf(taken.get(account))}」。`); return true; }
                taken.set(account, id);
                return false;
            });
            if (!clash) break;
            wanted = wanted.filter((id) => id !== clash);
        }
        for (const id of wanted) {
            next.saves[id] = backup.saves[id];
            if (!ids.includes(id)) ids.push(id);
        }
        const current = new Map(list(next.slots?.slots).map((slot) => [slot.id, slot]));
        if (next.slots ? ids.some((id) => !current.has(id)) : wanted.length) {
            const all = next.slots ? ids : [...new Set([...DEFAULT_SLOTS, ...ids])];
            next.slots = { ...next.slots, slots: all.map((id) => current.get(id) || { id, name: names.get(id) || '' }) };
        }
    }

    // 果實存檔綁定的帳號、用到的角色不能在垃圾桶，否則存檔會打不開。
    // 只處理這次還原的存檔，和原本好好的、被這次還原移進垃圾桶的；放回來的帳號不能搶別人的抽卡帳號
    function keepSavesUsable(current, next, now) {
        for (const [id, save] of listed(next)) {
            const row = list(next.accounts?.accounts).find((account) => account.id === save.ownedAccountId);
            if (!row) continue;
            const restored = JSON.stringify(save) !== JSON.stringify(current.saves[id]);
            const wasLive = (rows, rowId) => list(rows).some((old) => old.id === rowId && live(old));
            if (!live(row) && (restored || wasLive(current.accounts?.accounts, row.id))) {
                const used = new Set(next.accounts.accounts.filter(live).flatMap((account) => account.gachaNames));
                Object.assign(row, { state: 'owned', updatedAt: now, gachaNames: row.gachaNames.filter((name) => !used.has(name)) });
            }
            const units = new Set([...list(save.units), ...list(save.storageUnits)]);
            list(next.units[row.id]?.units).forEach((unit) => {
                if (units.has(unit.id) && !live(unit) && (restored || wasLive(current.units[row.id]?.units, unit.id))) Object.assign(unit, { state: 'owned', updatedAt: now });
            });
        }
    }

    // 內容有沒有變：下載備份後、真正寫入前，如果別的裝置又改過就不能寫
    const signature = (data) => JSON.stringify(data, (key, value) => (isObject(value)
        ? Object.fromEntries(Object.keys(value).sort().map((name) => [name, value[name]])) : value));

    // tx：{ get(key), set(key, data) }；seen：剛下載成備份的內容
    async function applyRestore(tx, { backup, modes, seen, now = Date.now() }) {
        const raw = await readAll((key) => tx.get(key), backup);
        const current = contents(raw);
        if (signature(current) !== signature(seen)) {
            throw Object.assign(new Error('資料剛被其他裝置或分頁改過，沒有還原。請再按一次「開始還原」。'), { code: 'changed' });
        }
        if (Object.values(current.saves).some((save) => save.schema > FRUIT_SCHEMA)) throw new Error('雲端的果實存檔是較新的格式，請重新整理頁面後再試。');
        const { docs, notes } = planRestore(current, backup, modes, now);
        const versions = { gacha: raw.gacha, accounts: raw.accounts, slots: raw.slots, bond: raw.bond };
        for (const [key, data] of Object.entries(docs)) {
            const [kind, id] = key.split(/:(.*)/s);
            const old = kind === 'units' ? raw.units[id] : kind === 'save' ? raw.saves[id] : versions[key];
            const lastUpdated = kind === 'units' || kind === 'accounts' ? now : new Date(now);   // 持有清單的時間一直是數字
            tx.set(key, { ...data, version: (Number.isSafeInteger(old?.version) ? old.version : 0) + 1, lastUpdated });
        }
        return { changed: Object.keys(docs).length, notes };
    }

    // =====================================================
    // 以下碰畫面，只在首頁執行
    // =====================================================
    // 這台裝置還有沒上傳的修改：等一下會和還原後的資料合併，可能又把還原的東西刪掉，所以先擋
    const unsyncedTools = (storage, uid) => shared().unsyncedTools(storage, uid);

    const MODE_TEXT = { add: '補回缺少的', keep: '不動', replace: '換成備份' };

    function initBackup(win) {
        const doc = win.document;
        const byId = (id) => doc.getElementById(id);
        const el = { box: byId('backup-box'), download: byId('backup-download'), pick: byId('backup-pick'), file: byId('backup-file'),
            login: byId('backup-login'), plan: byId('backup-plan'), rows: byId('backup-rows'), info: byId('backup-info'),
            start: byId('backup-start'), cancel: byId('backup-cancel'), status: byId('backup-status') };
        if (Object.values(el).some((node) => !node) || !win.MSShared) return;

        let uid = null;
        let busy = false;
        let pending = null;   // 選好的備份檔 { backup, name }

        const say = (text, error = false) => { el.status.textContent = text; el.status.classList.toggle('is-error', error); };
        function refresh() {
            el.login.hidden = !!uid;
            [el.download, el.pick].forEach((button) => { button.disabled = !uid || busy; });
            [el.start, el.cancel].forEach((button) => { button.disabled = busy; });
            el.rows.querySelectorAll('select').forEach((select) => { select.disabled = busy || select.options.length < 2; });
            el.plan.hidden = !pending;
        }
        function closePlan() { pending = null; el.rows.textContent = ''; refresh(); }

        // keep：重新整理數量時沿用已經選好的做法
        function showRows(current, backup, keep = {}) {
            const have = summarize(current);
            const inside = summarize(backup);
            el.rows.replaceChildren(...TOOLS.map((tool) => {
                const row = doc.createElement('div');
                row.className = 'backup-row';
                const label = Object.assign(doc.createElement('label'), { htmlFor: 'backup-mode-' + tool.id, textContent: tool.name });
                const count = Object.assign(doc.createElement('span'), { className: 'backup-count',
                    textContent: `備份 ${inside[tool.id]}・現在 ${have[tool.id]} ${tool.unit}` });
                const select = Object.assign(doc.createElement('select'), { id: 'backup-mode-' + tool.id, className: 'form-select' });
                select.append(...choices(current, backup, tool.id).map((mode) => new win.Option(MODE_TEXT[mode], mode)));
                if ([...select.options].some((option) => option.value === keep[tool.id])) select.value = keep[tool.id];
                row.append(label, count, select);
                return row;
            }));
        }

        async function run(task) {
            if (busy || !uid) return;
            busy = true;
            refresh();
            try {
                await task(uid);
            } catch (error) {
                console.error('[BACKUP]', error);
                say(error.code === 'changed' || error.user ? error.message
                    : win.navigator.onLine === false || error.code === 'unavailable' ? '連不上雲端，資料沒有更動。請檢查網路後再試一次。'
                        : `沒有完成，資料沒有更動：${error.message}`, true);
            } finally {
                busy = false;
                refresh();
            }
        }

        const checkUser = (id) => {
            if (win.firebaseAuth?.currentUser?.uid !== id) throw Object.assign(new Error('登入的帳號已變更，沒有更動任何資料。'), { user: true });
        };
        async function cloud(id) {
            const sdk = await win.loadFirestore();
            checkUser(id);
            const { PATHS } = win.MSShared;
            const app = win.__app_id;
            const ref = (key) => {
                const [kind, name] = key.split(/:(.*)/s);
                const path = { gacha: () => PATHS.gachaRecords(app, id), accounts: () => PATHS.ownedAccounts(app, id), units: () => PATHS.ownedUnits(app, id, name),
                    slots: () => PATHS.fruitSlotList(app, id), save: () => PATHS.fruitSave(app, id, name), bond: () => PATHS.bondTracker(app, id) }[kind]();
                return sdk.doc(sdk.db, ...path);
            };
            const value = (snap) => (snap.exists() ? snap.data() : null);
            return {
                read: async (key) => value(await sdk.getDocFromServer(ref(key))),
                transact: (task) => sdk.runTransaction(sdk.db, (tx) => task({ get: async (key) => value(await tx.get(ref(key))), set: (key, data) => tx.set(ref(key), data) })),
            };
        }
        function save(raw, label) {
            const now = new Date();
            const pad = (n) => String(n).padStart(2, '0');
            const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
            const url = win.URL.createObjectURL(new win.Blob([JSON.stringify(makeBackup(raw, now), null, 2)], { type: 'application/json' }));
            const link = Object.assign(doc.createElement('a'), { href: url, download: `怪物彈珠工具箱_${label}_${stamp}.json` });
            doc.body.appendChild(link);
            link.click();
            link.remove();
            win.setTimeout(() => win.URL.revokeObjectURL(url), 10000);
        }
        const countText = (data) => { const sum = summarize(data); return TOOLS.map((tool) => `${tool.name} ${sum[tool.id]} ${tool.unit}`).join('、'); };

        el.download.addEventListener('click', () => run(async (id) => {
            say('正在讀取雲端資料…');
            const raw = await readAll((await cloud(id)).read);
            checkUser(id);
            if (!TOOLS.some((tool) => hasData(contents(raw), tool.id))) return say('雲端還沒有資料，沒有東西可以備份。');
            save(raw, '全部備份');
            try { if (parseBackup(makeBackup(raw)).skipped) throw new Error('有幾筆資料內容不完整，還原時會略過。'); } catch (error) { return say(`已下載，但還原時可能不完整：${error.message}`, true); }
            say(`已下載：${countText(contents(raw))}。`);
        }));

        el.pick.addEventListener('click', () => el.file.click());
        el.file.addEventListener('change', () => {
            const [file] = el.file.files;
            el.file.value = '';
            if (!file) return;
            closePlan();
            run(async (id) => {
                say('正在檢查備份檔…');
                let parsed;
                try { parsed = JSON.parse(await file.text()); } catch { throw Object.assign(new Error('這個檔案打不開，不是備份檔。'), { user: true }); }
                let backup;
                try { backup = parseBackup(parsed); } catch (error) { throw Object.assign(error, { user: true }); }
                if (!TOOLS.some((tool) => hasDoc(backup, tool.id))) throw Object.assign(new Error('這份備份是空的，沒有東西可以還原。'), { user: true });
                const current = contents(await readAll((await cloud(id)).read, backup));
                checkUser(id);
                showRows(current, backup);
                const date = new Date(parsed.exportedAt);
                el.info.textContent = `${file.name}${Number.isNaN(date.getTime()) ? '' : `（${date.toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' })} 備份）`}`;
                pending = { backup, seen: current };
                say(backup.skipped ? `備份檔裡有 ${backup.skipped} 筆內容不完整，會略過。` : '', !!backup.skipped);
            });
        });
        el.cancel.addEventListener('click', () => { closePlan(); say(''); });

        el.start.addEventListener('click', () => {
            if (!pending || busy) return;
            const { backup, seen: shown } = pending;
            const modes = Object.fromEntries(TOOLS.map((tool) => [tool.id, byId('backup-mode-' + tool.id).value]));
            if (Object.values(modes).every((mode) => mode === 'keep')) return say('全部都選「不動」，沒有要還原的資料。');
            const inside = summarize(backup);
            const lines = TOOLS.filter((tool) => modes[tool.id] !== 'keep').map((tool) => `・${tool.name}：${MODE_TEXT[modes[tool.id]]}（備份有 ${inside[tool.id]} ${tool.unit}）`);
            if (!win.confirm(`確定要還原嗎？\n${lines.join('\n')}\n\n會先下載一份現在的資料，再開始還原。所有裝置都會看到還原後的內容。`)) return;
            run(async (id) => {
                const unsynced = unsyncedTools(win.localStorage, id);
                if (unsynced.length) {
                    throw Object.assign(new Error(`這台裝置的「${unsynced.join('、')}」還有沒上傳的修改。請先打開它，等到顯示「已同步雲端」再還原。`), { user: true });
                }
                say('正在下載現在的資料…');
                const store = await cloud(id);
                const raw = await readAll(store.read, backup);
                checkUser(id);
                const seen = contents(raw);
                if (signature(seen) !== signature(shown)) {   // 選好之後資料又變了：畫面上的數量是舊的，請使用者重新看過
                    showRows(seen, backup, modes);
                    pending = { backup, seen };
                    throw Object.assign(new Error('資料剛被其他裝置或分頁改過，上面的數量已更新。請確認後再按一次「開始還原」。'), { code: 'changed' });
                }
                if (TOOLS.some((tool) => hasDoc(seen, tool.id))) save(raw, '還原前備份');
                say('正在還原…');
                const result = await store.transact((tx) => { checkUser(id); return applyRestore(tx, { backup, modes, seen }); });
                closePlan();
                say([result.changed ? '還原完成。其他已經打開的工具頁，請重新整理。' : '現在的資料已經包含備份的內容，沒有需要還原的。', ...result.notes].join(' '));
            });
        });

        refresh();
        win.MSShared.waitFor(() => win.firebaseAuth && win.onAuthStateChanged, { interval: 100, timeout: 35000 }).then((ready) => {
            if (!ready) return;
            win.onAuthStateChanged(win.firebaseAuth, (user) => {
                if ((user?.uid || null) !== uid) { uid = user?.uid || null; closePlan(); if (!busy) say(''); }
                refresh();
            });
        });
    }

    const api = { FORMAT, FORMAT_VERSION, readAll, contents, makeBackup, parseBackup, summarize, choices, planRestore, applyRestore, signature, unsyncedTools };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root && root.document) {
        const start = () => initBackup(root);
        if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', start);
        else start();
    }
})(typeof window !== 'undefined' ? window : undefined);
