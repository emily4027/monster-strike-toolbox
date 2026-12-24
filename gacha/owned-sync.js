// 抽卡紀錄以 rid 與修正後的角色名稱比對持有數量，序號保留在原始來源。瀏覽器：GachaOwnedSync。
(function (root) {
    'use strict';

    const { getCleanNotes, parseCharacterList, NOT_CHARACTER } = typeof module !== 'undefined' && module.exports
        ? require('./notes.js') : root.GachaNotes;
    const identity = (name) => name;
    const SOURCE_K_MAX = 1000000;      // 來源序號實際是同一筆紀錄裡的第幾隻
    const ACCOUNT_UNITS_MAX = 5000;    // 一個帳號的角色數 (雲端一份文件約放得下 5,800 隻)

    function counts(record, renameName) {
        const result = new Map();
        if (record.tag === 'orb') return result;
        for (const { name, count } of parseCharacterList(getCleanNotes(record.notes), '')) {
            if (NOT_CHARACTER.test(name)) continue;
            const canonical = renameName(name);
            result.set(canonical, (result.get(canonical) || 0) + count);
        }
        return result;
    }

    function changedSpelling(from, to, canonical, renameName) {
        let spelling = canonical;
        let largest = 0;
        for (const [name, count] of to) {
            const delta = count - (from.get(name) || 0);
            if (delta > largest && renameName(name) === canonical) {
                spelling = name;
                largest = delta;
            }
        }
        return spelling;
    }

    function detectRename(before, after, renameName = identity) {
        if (!before || !after || String(before.id) !== String(after.id)) return null;
        const previous = counts(before, renameName);
        const current = counts(after, renameName);
        const removed = [...previous].filter(([name, count]) => count > (current.get(name) || 0));
        const added = [...current].filter(([name, count]) => count > (previous.get(name) || 0));
        if (removed.length !== 1 || added.length !== 1) return null;
        const [[oldName, beforeCount]] = removed;
        const [[newName, afterCount]] = added;
        const remaining = current.get(oldName) || 0;
        const count = beforeCount - remaining;
        if (!Number.isSafeInteger(count) || count !== afterCount - (previous.get(newName) || 0)) return null;
        const rawBefore = counts(before, identity);
        const rawAfter = counts(after, identity);
        return {
            rid: String(after.id), oldName, newName, count, remaining,
            oldText: changedSpelling(rawAfter, rawBefore, oldName, renameName),
            newText: changedSpelling(rawBefore, rawAfter, newName, renameName)
        };
    }

    function sourceIndex(data, renameName) {
        const index = new Map();
        for (const [accountId, units] of Object.entries(data.units)) {
            for (const unit of units) {
                const { from } = unit;
                if (!from || from.k < 1) continue;
                if (!index.has(from.rid)) index.set(from.rid, new Map());
                const names = index.get(from.rid);
                const name = renameName(from.name);
                if (!names.has(name)) names.set(name, []);
                names.get(name).push({ accountId, unit });
            }
        }
        return index;
    }

    function missingGroups(records, previous, index, renameName) {
        const groups = [];
        for (const record of records) {
            const rid = String(record.id);
            for (const [name, count] of counts(record, renameName)) {
                const seen = index.get(rid)?.get(name) || [];
                const missing = count - Math.max(previous.get(rid)?.get(name) || 0, seen.length);
                if (missing > 0) groups.push({ rid, name, count, missing, seen });
            }
        }
        return groups;
    }

    function pendingRecords(records, data, renameName = identity) {
        const index = sourceIndex(data, renameName);
        const previous = new Map();
        return records.filter((record) => missingGroups([record], previous, index, renameName).length > 0);
    }

    function quantities(groups) {
        return groups.map(({ rid, name, missing }) => ({ rid, name, quantity: missing }));
    }

    // 預覽沿用手動補入的比對規則，同筆紀錄可能只缺部分角色。
    function pendingSummary(records, data, renameName = identity) {
        const missing = quantities(missingGroups(records, new Map(), sourceIndex(data, renameName), renameName));
        const ids = new Set(missing.map(({ rid }) => rid));
        const pending = records.filter((record) => ids.has(String(record.id)));
        const accounts = new Map();
        for (const { account } of pending) accounts.set(account, (accounts.get(account) || 0) + 1);
        return { records: pending, accounts, missing, total: missing.reduce((sum, group) => sum + group.quantity, 0) };
    }

    function mappedAccount(data, name) {
        return data.accounts.filter((account) => account.state === 'owned' && account.gachaNames.includes(name))
            .map((account) => ({ account, count: (data.units[account.id] || []).filter(({ state }) => state === 'owned').length }))
            .sort((a, b) => b.count - a.count || a.account.order - b.account.order
                || a.account.id.localeCompare(b.account.id))[0]?.account;
    }

    function renameMapping(data, { oldName, newName }, now) {
        const source = mappedAccount(data, oldName)
            || data.accounts.find((account) => account.gachaNames.includes(oldName));
        const target = mappedAccount(data, newName);
        if (!source || (target && target.id !== source.id)) return data;
        const gachaNames = [...new Set([...source.gachaNames.filter((name) => name !== oldName), newName])];
        return { ...data, accounts: data.accounts.map((account) =>
            account.id === source.id ? { ...account, gachaNames, updatedAt: now } : account) };
    }

    // 階段 3 接果實分配的 unit id 引用檢查，有引用的角色要保留並通知使用者。
    function canTrashUnit() {
        return true;
    }

    const orderSources = (rows) => [...rows].sort((a, b) => a.unit.state.localeCompare(b.unit.state)
        || a.unit.from.k - b.unit.from.k || a.unit.id.localeCompare(b.unit.id));

    function stateChanges(index, previous, current) {
        const trash = [];
        const restore = [];
        for (const [rid, names] of index) {
            const previousNames = previous.get(rid);
            if (!previousNames) continue;
            for (const [name, seen] of names) {
                const before = previousNames.get(name) || 0;
                const after = current.get(rid)?.get(name) || 0;
                if (before === after) continue;
                // 優先保留仍持有的角色，再按來源序號排列，避免改名後序號碰撞。
                const ordered = orderSources(seen);
                if (after < before) {
                    trash.push(...ordered.slice(after, before).filter(({ unit }) => unit.state === 'owned' && canTrashUnit(unit)));
                } else {
                    restore.push(...ordered.slice(before, after).filter(({ unit }) => unit.state === 'trashed'));
                }
            }
        }
        return { trash, restore };
    }

    function trashMessage(data, removed) {
        const accountIds = new Set(removed.map(({ accountId }) => accountId));
        const accounts = data.accounts.filter(({ id }) => accountIds.has(id)).map(({ name }) => '「' + name + '」');
        const names = removed.slice(0, 5).map(({ unit }) => unit.name).join('、');
        const count = removed.length;
        const summary = count > 5 ? names + '等 ' + count + ' 隻' : names;
        return '要不要把對應的 ' + count + ' 隻持有角色一併丟垃圾桶？\n' + summary
            + '\n持有帳號 ' + accounts.join('、');
    }

    // 兩台各記了同一筆、紀錄合併成一筆後 (sync.js 的 replaced)：同一筆的角色只留紀錄寫的隻數，
    // 多的移到垃圾桶 (可還原)。優先留有註記的 (多半已分配果實)，再留原本就屬於留下那筆的。
    //   回傳 { data, trashed: [角色名稱] }；沒有要改的時 data 原樣回傳
    function mergeSources(data, replaced, records, now, renameName = identity) {
        const byId = new Map(records.map((record) => [String(record.id), record]));
        const trashed = [];
        const updates = new Map();
        const index = sourceIndex(data, renameName);
        const targets = new Map();
        for (const { from, to } of replaced) targets.set(String(to), [...(targets.get(String(to)) || []), String(from)]);
        for (const [to, froms] of targets) {
            const wanted = byId.has(to) ? counts(byId.get(to), renameName) : new Map();
            for (const [name, count] of wanted) {
                const kept = index.get(to)?.get(name) || [];
                const extra = froms.flatMap((from) => index.get(from)?.get(name) || []);
                if (!extra.length) continue;
                const owned = [...kept, ...extra].filter(({ unit }) => unit.state === 'owned')
                    .sort((a, b) => (b.unit.tags?.length || 0) - (a.unit.tags?.length || 0));
                // 留下那筆裡使用者自己丟掉的不補回來
                const limit = Math.max(0, count - kept.filter(({ unit }) => unit.state !== 'owned').length);
                // 序號大得不正常的不拿來接續，免得算出存不進去的數字
                let k = kept.reduce((max, { unit }) => (unit.from.k > SOURCE_K_MAX ? max : Math.max(max, unit.from.k)), 0);
                owned.forEach(({ unit }, i) => {
                    const moved = unit.from.rid === to ? {} : { from: { ...unit.from, rid: to, k: ++k } };
                    if (i < limit) { if (moved.from) updates.set(unit.id, { ...unit, ...moved, updatedAt: now }); return; }
                    trashed.push(unit.name);
                    updates.set(unit.id, { ...unit, state: 'trashed', updatedAt: now });
                });
            }
        }
        if (!updates.size) return { data, trashed };
        const units = Object.fromEntries(Object.entries(data.units).map(([accountId, list]) =>
            [accountId, list.map((unit) => updates.get(unit.id) || unit)]));
        return { data: { ...data, units }, trashed };
    }

    // 紀錄改到別的帳號時，把這筆的持有角色也搬過去。
    // 同步規則是「缺列時保留」，直接從原帳號拿掉會被別台帶回來：原帳號那隻移到垃圾桶 (可還原)，新帳號建一隻一樣的。
    // 移到垃圾桶的不再連著這筆紀錄，之後改抽卡紀錄才不會把它還原。
    function unitsOutside(data, rid, targetId) {
        return Object.entries(data.units).filter(([accountId]) => accountId !== targetId)
            .flatMap(([, list]) => list.filter(({ state, from }) => state === 'owned' && from?.rid === rid));
    }
    function moveRecordUnits(data, rid, targetId, newId, now) {
        const moving = new Set(unitsOutside(data, rid, targetId));
        if (!moving.size) return data;
        const units = Object.fromEntries(Object.entries(data.units).map(([accountId, list]) => [accountId,
            list.map((unit) => moving.has(unit) ? { ...unit, from: null, state: 'trashed', updatedAt: now } : unit)]));
        units[targetId] = [...(units[targetId] || []),
            ...Array.from(moving, (unit) => ({ ...unit, id: newId('u'), createdAt: now, updatedAt: now }))];
        return { ...data, units };
    }

    function createOwnedSync({
        owned, chooseAccount, confirmTrash, confirmMove = () => false, confirmRename, lookupCid, newId, now = Date.now, renameName = identity
    }) {
        const skipped = new Set();
        const byRecord = (records) => new Map(records.map((record) => [String(record.id), counts(record, renameName)]));

        async function apply(store, {
            before = [], after = [], accountChange, add = true, manual = false, editedRecordId, confirmedMissing,
            checkActive = () => {}, checkRename = () => {}, onRenameCancelled = () => {},
            onSaved = () => {}, prepareLookup = () => {}, onAccountMove = () => {}
        }) {
            await prepareLookup();
            checkActive();
            let data = await store.read();
            checkActive();
            onSaved(data);

            const previous = byRecord(before);
            const current = byRecord(after);
            let index = sourceIndex(data, renameName);
            const candidate = confirmRename && editedRecordId !== undefined && detectRename(
                before.find(({ id }) => id === editedRecordId), after.find(({ id }) => id === editedRecordId), renameName);
            const renameChoice = candidate && index.get(candidate.rid)?.has(candidate.oldName)
                ? await confirmRename(candidate) : false;
            checkActive();
            if (renameChoice === null) {
                onRenameCancelled();
                return data;
            }
            if (renameChoice) {
                const { rid, oldName, newName, newText, count, remaining } = candidate;
                const cid = lookupCid(newName);
                data = await store.update((latest) => {
                    checkActive();
                    checkRename();
                    const names = sourceIndex(latest, renameName).get(rid);
                    const source = orderSources(names?.get(oldName) || []);
                    // 舊名仍有抽到時，保留對應前幾隻，只改這次減少的角色。
                    const moved = source.slice(remaining, remaining + count);
                    let k = (names?.get(newName) || []).reduce((max, { unit }) => Math.max(max, unit.from.k), 0);
                    if (!Number.isSafeInteger(k + moved.length)) throw new Error('抽卡來源序號超出範圍。');
                    const stamp = now();
                    for (const { accountId, unit } of moved) {
                        latest = owned.renameUnit(latest, accountId, unit.id, {
                            name: newText, cid, fromName: newText, fromK: ++k, now: stamp
                        });
                    }
                    return latest;
                });
                // 這兩個名稱已依改名處理，略過垃圾桶、還原及新增。
                previous.set(rid, new Map(current.get(rid)));
                checkActive();
                index = sourceIndex(data, renameName);
                onSaved(data, true);
            }
            const { trash, restore } = stateChanges(index, previous, current);
            let rename;
            let mapNewAccount = false;
            if (accountChange) {
                const { id, oldName, newName, oldNameStillUsed, targetExists } = accountChange;
                const source = mappedAccount(data, oldName);
                const target = mappedAccount(data, newName);
                const otherTarget = target && target.id !== source?.id;
                if (!oldNameStillUsed && !targetExists && !otherTarget) rename = accountChange;
                mapNewAccount = oldNameStillUsed && !targetExists && !target && current.get(String(id))?.size > 0;
            }

            const approved = trash.length && await confirmTrash(trashMessage(data, trash));
            checkActive();
            if (rename || approved || (add && restore.length)) {
                const unitKey = ({ accountId, unit }) => JSON.stringify([accountId, unit.id]);
                const approvedIds = new Set(approved ? trash.map(unitKey) : []);
                data = await store.update((latest) => {
                    checkActive();
                    const stamp = now();
                    const changes = stateChanges(sourceIndex(latest, renameName), previous, current);
                    const updates = new Map();
                    for (const row of changes.trash) {
                        const key = unitKey(row);
                        if (approvedIds.has(key)) updates.set(key, 'trashed');
                    }
                    if (add) {
                        for (const row of changes.restore) updates.set(unitKey(row), 'owned');
                    }
                    if (updates.size) {
                        const units = Object.fromEntries(Object.entries(latest.units).map(([accountId, list]) => [
                            accountId, list.map((unit) => {
                                const state = updates.get(unitKey({ accountId, unit }));
                                return state ? { ...unit, state, updatedAt: stamp } : unit;
                            })
                        ]));
                        latest = { ...latest, units };
                    }
                    return rename ? renameMapping(latest, rename, stamp) : latest;
                });
                checkActive();
                onSaved(data, true);
            }

            if (!add) return data;
            const byAccount = new Map();
            for (const record of after) {
                if (!byAccount.has(record.account)) byAccount.set(record.account, []);
                byAccount.get(record.account).push(record);
            }

            for (const [name, entries] of byAccount) {
                const linkOnly = mapNewAccount && accountChange.newName === name;
                if (!linkOnly && !missingGroups(entries, previous, sourceIndex(data, renameName), renameName).length) continue;
                const mapped = mappedAccount(data, name);
                if (!mapped && !manual && skipped.has(name)) continue;
                const choice = mapped ? { accountId: mapped.id } : await chooseAccount(name,
                    owned.ordered(data.accounts.filter((account) => account.state === 'owned')));
                checkActive();
                if (!choice) {
                    skipped.add(name);
                    continue;
                }
                skipped.delete(name);

                const ids = new Set(entries.map(({ id }) => String(id)));
                const expected = confirmedMissing?.filter(({ rid }) => ids.has(rid));
                data = await store.update((latest) => {
                    checkActive();
                    const missing = missingGroups(entries, previous, sourceIndex(latest, renameName), renameName);
                    // 交易重試時也要重新核對，連缺額變成零都不能略過。
                    if (expected && JSON.stringify(quantities(missing)) !== JSON.stringify(expected)) {
                        const error = new Error('持有資料已變更，請重新預覽並確認待加入的紀錄。');
                        error.code = 'stale-preview';
                        throw error;
                    }
                    if (!linkOnly && !missing.length) return latest;
                    const stamp = now();
                    let account = mappedAccount(latest, name);
                    if (!account) {
                        if (choice.create) {
                            const id = newId('a');
                            latest = owned.addAccount(latest, { id, name, now: stamp });
                            account = latest.accounts.find((entry) => entry.id === id);
                        } else {
                            account = latest.accounts.find((entry) => entry.id === choice.accountId && entry.state === 'owned');
                        }
                        if (!account) throw new Error('對應的持有帳號已變更，請再試一次。');
                        latest = { ...latest, accounts: latest.accounts.map((entry) => entry.id === account.id
                            ? { ...entry, gachaNames: [...new Set([...entry.gachaNames, name])], updatedAt: stamp } : entry) };
                    }

                    // 先看總數再產生，數量不正常時頁面不會停住
                    const total = missing.reduce((sum, group) => sum + group.missing, 0) + (latest.units[account.id]?.length || 0);
                    if (missing.length && !(total <= ACCOUNT_UNITS_MAX)) {
                        throw new Error(`加入後「${account.name}」會超過 ${ACCOUNT_UNITS_MAX.toLocaleString()} 隻角色，角色數量過大，沒有加入。請先檢查抽卡紀錄。`);
                    }
                    const inputs = [];
                    for (const { rid, name: character, count, missing: quantity, seen } of missing) {
                        const maxK = seen.reduce((max, { unit }) => Math.max(max, unit.from.k), 0);
                        // 防止來源序號超出安全整數。
                        if (!Number.isSafeInteger(count) || !Number.isSafeInteger(maxK + quantity)) {
                            throw new Error('單筆紀錄的角色數量過大，請修正抽卡紀錄後再加入。');
                        }
                        const cid = lookupCid(character);
                        for (let i = 1; i <= quantity; i++) {
                            inputs.push({ id: newId('u'), name: character, cid, from: { rid, name: character, k: maxK + i } });
                        }
                    }
                    return inputs.length ? owned.addGachaUnits(latest, account.id, inputs, stamp) : latest;
                });
                checkActive();
                onSaved(data, true);
            }

            if (accountChange && !rename) {
                const rid = String(accountChange.id);
                const target = mappedAccount(data, accountChange.newName);
                const outside = unitsOutside(data, rid, target?.id);
                const move = outside.length && target && await confirmMove({ units: outside, account: target });
                checkActive();
                if (move) {
                    data = await store.update((latest) => {
                        checkActive();
                        if (!latest.accounts.some(({ id, state }) => id === target.id && state === 'owned')) {
                            throw new Error('對應的持有帳號已變更，請再試一次。');
                        }
                        return moveRecordUnits(latest, rid, target.id, newId, now());
                    });
                    checkActive();
                    onSaved(data, true);
                } else if (outside.length) onAccountMove();
            }
            return data;
        }

        return { apply };
    }

    // 先走抽卡原有的存檔流程。持有清單的讀寫、確認對話框與錯誤都在之後。
    function saveThenSync(saveRecords, syncRecords) {
        const saved = saveRecords();
        if (saved !== null) return syncRecords(saved);
    }

    const api = { createOwnedSync, mergeSources, detectRename, pendingRecords, pendingSummary, saveThenSync };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.GachaOwnedSync = api;
})(this);
