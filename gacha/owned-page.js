// 持有清單的登入切換、對話框與表格提示。
(function (root) {
    'use strict';

    function createOwnedPage({ getRecords, refreshDraws, canUse, render, notify, downloadJson, lookupCid, prepareLookup, renameName }) {
        const O = root.MSOwned;
        const syncApi = root.GachaOwnedSync;
        const button = document.getElementById('owned-add-pending');
        const dialog = document.getElementById('owned-account-dialog');
        const renameDialog = document.getElementById('owned-rename-dialog');
        const batchDialog = document.getElementById('owned-batch-dialog');
        if (!button || !dialog) return null;
        const notice = document.getElementById('owned-notice');
        const select = document.getElementById('owned-account-select');
        const storage = {
            getItem: (key) => root.localStorage.getItem(key),
            setItem: (key, value) => root.localStorage.setItem(key, value),
            get length() { return root.localStorage.length; },
            key: (index) => root.localStorage.key(index)
        };
        const locks = root.navigator.locks;
        const localStore = O?.createLocalStore({ storage, locks });
        const channel = O && typeof root.BroadcastChannel === 'function' ? new root.BroadcastChannel(O.LOCAL_KEY) : null;
        let active;
        let data = null;
        let preview = null;
        const savingEdits = new Map();
        const undoApi = root.GachaUndoDelete;
        let writeStamp = 0;   // 最近一次寫入持有清單用的時間，刪除復原靠它認出是哪幾隻

        function showNotice(message = '') {
            notice.textContent = message;
            notice.hidden = !message;
        }

        function chooseAccount(name, accounts) {
            document.getElementById('owned-account-message').textContent = '選擇「' + name + '」對應的持有帳號。';
            // 已有同名帳號就預設選它；沒有才預設新建，直接按確定時不會把角色記到別的帳號
            const sameName = accounts.find((account) => account.name === name);
            select.replaceChildren(
                new Option('新建同名帳號「' + name + '」', 'new', !sameName, !sameName),
                ...accounts.map((account) => new Option(account.name, account.id, account === sameName, account === sameName))
            );
            return new Promise((resolve) => {
                dialog.returnValue = '';
                dialog.showModal();
                dialog.addEventListener('close', () => {
                    resolve(dialog.returnValue !== 'apply' ? null
                        : select.value === 'new' ? { create: true } : { accountId: select.value });
                }, { once: true });
            });
        }

        function confirmRename({ oldText, newText, count }) {
            document.getElementById('owned-rename-message').textContent =
                '這筆紀錄少了 ' + count + ' 隻「' + oldText + '」，多了 ' + count + ' 隻「' + newText + '」。';
            document.getElementById('owned-rename-apply').textContent = '改名：持有清單那 ' + count + ' 隻跟著改名';
            return new Promise((resolve) => {
                renameDialog.returnValue = '';
                renameDialog.showModal();
                renameDialog.addEventListener('close', () => {
                    const choice = renameDialog.returnValue;
                    resolve(choice === 'different' ? false : choice === 'apply' ? true : null);
                }, { once: true });
            });
        }

        const sync = syncApi?.createOwnedSync({
            owned: O, chooseAccount, lookupCid, renameName, confirmRename,
            confirmTrash: (message) => root.confirm(message),
            confirmMove: ({ units, account }) => root.confirm('這筆紀錄的 ' + units.length + ' 隻持有角色要不要一起搬到「' + account.name + '」？\n'
                + units.slice(0, 5).map(({ name }) => name).join('、') + (units.length > 5 ? '等' : '')
                + '\n\n原帳號的會移到垃圾桶（可還原）。已在「果實分配」使用的角色，搬過去後要在新帳號重新選。'),
            newId: (prefix) => O.makeId(prefix, root.crypto.randomUUID()),
            now: () => (writeStamp = Date.now())
        });

        function cloudStore(context) {
            const { uid, key } = context;
            const appId = root.envAppId || 'default-app-id';
            const paths = root.MSShared?.PATHS;
            const ref = (name) => {
                const path = name === 'accounts' ? paths?.ownedAccounts?.(appId, uid) : paths?.ownedUnits?.(appId, uid, name);
                return root.doc(root.db, ...(path || ['artifacts', appId, 'users', uid, 'owned_data',
                    name === 'accounts' ? 'owned_accounts' : 'owned_units_' + name]));
            };
            const checkAuth = () => {
                if (active !== context || root.firebaseAuth.currentUser?.uid !== uid) throw new Error('登入狀態已變更。');
            };
            const transact = (work) => root.runTransaction(root.db, async (transaction) => {
                checkAuth();
                const result = await work({
                    async get(name) {
                        const snapshot = await transaction.get(ref(name));
                        checkAuth();
                        return snapshot.exists() ? snapshot.data() : null;
                    },
                    set(name, value) {
                        checkAuth();
                        transaction.set(ref(name), value);
                    }
                });
                checkAuth();
                return result;
            });
            return O.createCloudStore({
                localStore, storage, locks, key, uid, transact,
                async confirmImport() {
                    checkAuth();
                    return root.confirm('這台裝置的本機清單已併入另一個帳號，要也併入目前登入的帳號嗎？');
                },
                onInvalidLocal() {
                    checkAuth();
                    showNotice('本機持有清單格式錯誤，未併入雲端。');
                },
                backup(cloud) {
                    checkAuth();
                    downloadJson(cloud, 'owned_cloud_backup_' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
                }
            });
        }

        function enqueue(work, failure, isChange = false) {
            const context = active;
            if (!context?.store || !sync || typeof context.store.update !== 'function') {
                showNotice('無法載入持有角色清單，請重新整理頁面。');
                return Promise.resolve();
            }
            const checkActive = () => {
                if (active !== context || (isChange && !canUse())) throw new Error('抽卡資料的登入狀態已變更或尚未就緒。');
            };
            const setData = (loaded) => {
                checkActive();
                data = loaded;
                render();
            };
            context.queue = context.queue.then(async () => {
                if (active !== context) return;
                checkActive();
                if (!context.ready) {
                    showNotice();
                    const loaded = context.uid ? await context.store.importLocal() : await context.store.read();
                    setData(loaded);
                    context.ready = true;
                    if (context.uid) channel?.postMessage(context.key);
                }
                await work(context, setData, checkActive);
            }).catch((cause) => {
                if (active !== context) return;
                console.warn('[OWNED]', cause);
                const message = failure + (cause.message ? ' ' + cause.message : '');
                showNotice(message);
                if (isChange) notify(message);
                render();
                if (cause.code === 'stale-preview') refresh();
            });
            return context.queue;
        }

        function refresh() {
            return enqueue(async (context, setData) => {
                if (context.ready) setData(await context.store.read());
            }, '無法讀取持有清單。');
        }

        function open(user) {
            const uid = user?.uid || null;
            if (active && active.uid === uid) return;
            const key = JSON.stringify([root.envAppId || 'default-app-id', uid]);
            if (dialog.open) dialog.close();
            if (renameDialog?.open) renameDialog.close();
            if (batchDialog?.open) batchDialog.close();
            preview = null;
            savingEdits.clear();
            data = null;
            active = { uid, key, queue: Promise.resolve(), ready: false };
            active.store = uid ? O && cloudStore(active) : localStore;
            showNotice();
            render();
            enqueue(() => {}, '無法讀取或併入持有清單。');
        }

        function apply(change, batch = null) {
            showNotice();
            return enqueue(async (context, setData, checkActive) => {
                const changes = change();
                const edited = changes.after.find(({ id }) => id === changes.editedRecordId);
                const original = changes.before?.find(({ id }) => id === changes.editedRecordId);
                const { trashLog } = changes;   // 刪除紀錄時記下丟了哪幾隻，給 restoreTrashed 用
                let dataBefore;
                const stale = '篩選範圍或資料已變更，請重新確認待加入的紀錄。';
                const result = await sync.apply(context.store, {
                    ...changes, prepareLookup, confirmedMissing: batch?.missing,
                    checkActive() {
                        checkActive();
                        if (!batch) return;
                        // 等候帳號選擇期間也可能有跨分頁改動，絕不改用新一批紀錄。
                        const current = getRecords().filter(({ id }) => batch.ids.has(id) && !savingEdits.has(id));
                        if (batch.scope !== preview?.scope || !root.GachaSync.sameRecordSet(current, changes.after)) {
                            throw new Error(stale);
                        }
                    },
                    checkRename() {
                        if (edited && !getRecords().some(({ id, notes, tag }) =>
                            id === edited.id && notes === edited.notes && tag === edited.tag)) {
                            throw new Error('這筆抽卡紀錄已再次變更，請重新確認紀錄與持有清單。');
                        }
                    },
                    onRenameCancelled() {
                        showNotice(changes.cancelEdit(original, edited, showNotice));
                    },
                    onSaved(loaded, changed) {
                        if (trashLog && !changed) dataBefore = loaded;
                        else if (trashLog && undoApi) trashLog.trashed = undoApi.trashedBy(dataBefore, loaded, trashLog.rid, writeStamp);
                        setData(loaded);
                        // 第一次回呼是同步流程既有的讀取，尚未寫入。連同部分已加入的隻數一起核對。
                        if (batch && !changed && JSON.stringify(preview?.missing) !== JSON.stringify(batch.missing)) {
                            throw new Error(stale);
                        }
                        if (context.uid && changed) channel?.postMessage(context.key);
                    }
                });
                if (trashLog) Object.assign(trashLog, { context, done: true });
                if (batch && active === context) {
                    const remaining = syncApi.pendingSummary(changes.after, result, renameName);
                    if (remaining.total) notify(`這批還有 ${remaining.records.length} 筆、${remaining.total} 隻角色待加入。`, 'info');
                    else notify(`這批 ${changes.after.length} 筆紀錄的角色都已加入持有清單。`, 'success');
                }
            }, '持有清單更新失敗，請確認抽卡紀錄與持有角色。', true);
        }

        function commit(saveRecords, change) {
            if (!syncApi) {
                saveRecords();
                showNotice('無法載入持有角色清單，請重新整理頁面。');
                return;
            }
            return syncApi.saveThenSync(saveRecords, (saved) => {
                const changes = change(saved);
                const { editedRecordId } = changes;
                if (editedRecordId === undefined) return apply(() => changes);
                savingEdits.set(editedRecordId, changes);
                return apply(() => changes).finally(() => {
                    if (savingEdits.get(editedRecordId) !== changes) return;
                    savingEdits.delete(editedRecordId);
                    render();
                });
            });
        }

        // 復原刪除的紀錄：把那次丟進垃圾桶、之後沒再動過的角色還原。回傳 { restored, skipped }，沒做成回傳 null (已提示)
        async function restoreTrashed(trashLog) {
            let outcome = null;
            await enqueue(async (context, setData, checkActive) => {
                if (trashLog.context !== context) throw new Error('登入狀態已變更。');
                let result;
                const loaded = await context.store.update((latest) => {
                    checkActive();
                    result = undoApi.restoreUnits(latest, trashLog.trashed, Date.now());
                    return result.data;
                });
                setData(loaded);
                if (context.uid) channel?.postMessage(context.key);
                outcome = { restored: result.restored, skipped: result.skipped };
            }, '紀錄已復原，但持有角色還在垃圾桶，請到「我的角色」還原。', true);
            return outcome;
        }

        button.addEventListener('click', async () => {
            if (!preview?.records.length || !canUse() || !batchDialog) return;
            const batch = preview;
            const context = active;
            const after = batch.records.map((record) => ({ ...record }));
            document.getElementById('owned-batch-scope').textContent = '目前篩選　' + batch.scope;
            document.getElementById('owned-batch-total').textContent =
                '將處理 ' + after.length + ' 筆待加入紀錄，共 ' + batch.total.toLocaleString() + ' 隻角色。';
            document.getElementById('owned-batch-accounts').replaceChildren(...Array.from(batch.accounts, ([account, count]) => {
                const item = document.createElement('li');
                item.textContent = account + '　' + count + ' 筆';
                return item;
            }));
            batchDialog.returnValue = '';
            batchDialog.showModal();
            await new Promise((resolve) => batchDialog.addEventListener('close', resolve, { once: true }));
            if (batchDialog.returnValue !== 'apply' || context !== active) return;
            button.disabled = true;
            try {
                await apply(() => ({ after, manual: true }), batch);
            } finally {
                button.disabled = false;
            }
        });
        root.addEventListener('storage', (event) => {
            if (event.key === O?.LOCAL_KEY && !active?.uid) refresh();
        });
        // 切回視窗：登入時 60 秒內不重讀整份雲端清單 (同一台的其他分頁改了會另外通知，存檔時也會再比對雲端)
        let lastFocusRead = 0;
        root.addEventListener('focus', () => {
            if (active?.uid && Date.now() - lastFocusRead < 60 * 1000) return;
            lastFocusRead = Date.now();
            refresh();
        });
        if (channel) channel.onmessage = (event) => {
            if (!active?.uid || event.data !== active.key) return;
            enqueue(async (context, setData, checkActive) => {
                const loaded = await context.store.read();
                checkActive();
                if (data && canUse()) {
                    const records = getRecords();
                    const alreadyPending = new Set(syncApi.pendingRecords(records, data, renameName));
                    // 果實分配可能剛在同一筆交易改了雲端抽卡紀錄和角色來源。
                    if (syncApi.pendingRecords(records, loaded, renameName).some((record) => !alreadyPending.has(record))) {
                        await refreshDraws();
                    }
                }
                setData(loaded);
            }, '無法讀取持有清單。');
        };

        // 紀錄合併時拿掉的重複筆 (見 sync.js mergeRecords 的 replaced)：持有清單多出來的角色一起收掉
        function mergeSources(replaced, records) {
            if (!replaced?.length || !syncApi?.mergeSources) return;
            return enqueue(async (context, setData) => {
                await prepareLookup?.();   // 名稱對照載入後才認得舊名
                let trashed = [];
                const loaded = await context.store.update((latest) => {
                    const result = syncApi.mergeSources(latest, replaced, records, Date.now(), renameName);
                    trashed = result.trashed;
                    return result.data;
                });
                setData(loaded);
                if (context.uid) channel?.postMessage(context.key);
                if (trashed.length) notify(`兩台裝置記了同一筆紀錄，已合併成一筆；持有角色多出的 ${trashed.length} 隻（${trashed.slice(0, 5).join('、')}${trashed.length > 5 ? '等' : ''}）已移到垃圾桶，可到「我的角色」還原。`, 'info');
            }, '紀錄已合併成一筆，但持有清單可能多了重複的角色，請到「我的角色」確認。');
        }

        return {
            open, commit, refresh, mergeSources, restoreTrashed,
            pendingIds(records, scope) {
                const summary = data && canUse() && syncApi?.pendingSummary
                    ? syncApi.pendingSummary(records.filter(({ id }) => !savingEdits.has(id)), data, renameName) : null;
                const ids = new Set(summary?.records.map(({ id }) => id));
                preview = summary && { ...summary, scope, ids };
                button.hidden = !ids.size || !batchDialog;
                return ids;
            }
        };
    }

    root.GachaOwnedPage = { createOwnedPage };
})(this);
