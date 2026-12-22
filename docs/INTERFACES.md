# 介面約定（從 PROGRESS.md 移出，2026-11-28）

> 只有主對話能改。改共用介面要先經主對話。

| 約定 | 提供者 | 使用者 | 說明 |
|---|---|---|---|
| Firebase 專案與 Google 登入 | toolbox | 全部 | 同一個 Firebase 專案，各工具共用登入狀態；登入、登出與錯誤說明一律用 `MSShared.signInWithGoogle(sdk)`／`signOutOfGoogle(sdk)`（1.16.0，成功或使用者自己關掉視窗回傳 null，失敗回傳說明文字） |
| 工具清單 `tools.js` | toolbox | 5 個工具的工具箱選單、toolbox 首頁入口 | 新增工具只加一筆資料。（toolbox 1.14.0）`name` 用短名，和各工具頁面大標題一致；`color` 是該工具的淺色主色；選填 `pages: [{ name, description, url, icon }]`＝這個工具裡可以直接打開的頁面，首頁會把有 `pages` 的工具排成獨立區塊，選單不讀這個欄位 |
| toolbox 首頁與說明頁的版本鎖定（1.14.0） | toolbox | toolbox 首頁、說明頁 | `index.html`、`help.html` 的 `application-version`、本地資源的 `?v=`、首頁頁尾版本要等於 `CHANGELOG.md` 最新版，`tests/home.test.js` 會比對；改 `theme.css`、`shared/` 發版時也要同步 |
| 角色名冊 `characters.json`（2026-11-28 起只放 ★6 限定、期間限定與合作（非禮包）；2026-12-18 起合作收 ★5、★6（非禮包），★4 不收；`lastId` 之後才發新編號，移出的編號不再使用）／屬性表 `elements.json`（`{名稱: 屬性}`，常駐、本家 ★5、★4、合作禮包）／`pools.json`、Firestore `shared/roster`、`shared/characters`；名稱解析 `pools.js`（`splitCharacterName`／`baseCharacterName`／`fixCharacterName`）；共用角色查詢（1.5.0）`buildCharacterIndex(roster, { fixes })`＋`lookupCharacter(index, name)` → `{ id, name, element, kind }` 或 null（先拆同名編號與註記、套名稱修正，再比對名稱／別名／形態；名冊外一律 null，呼叫端不連結；各工具存名稱、讀取時才查）；`characterKey(index, name, fallback?)` → `cid:<id>`，查不到就沿用原名稱鍵（預設去掉同名編號與註記）；`characterNames(index, name)` → 本名、形態名、別名，查不到則回傳 `[name]` | gacha-data | gacha 角色按鈕、fruit-assign 匯入 | 名稱修正一處改、各工具跟著用；取消修正不會改回紀錄，出錯靠每日備份還原 |
| `pools.json` match「年-月月=名稱」（2026-12-18 主對話核准，gacha-data 1.21.0）：活動年月相同、去掉年月後名稱完全相同才算（例 `"2026-12月=五等分的新娘"`）；只加不改，舊的 `"=名稱"`、`"年-月月+關鍵字"` 結果不變；解析只在 `pools.js`（readPools／matchingPools） | gacha-data | gacha 角色按鈕、gacha-data 行事曆與角色頁 | 舊快取的 pools.js 讀到新寫法只會對不到（那幾場暫時不列卡池按鈕），不會錯列；同一篇公告的轉蛋名稱互相包含時用 |
| 名冊修改檔 Firestore `shared/roster`（2026-11-30 主對話核准，gacha-data 1.11.3 已上線）：`chars[編號]` 多選填 `base`（開表單時顯示的那隻 characters.json 內容）；`roster.js` 的 `applyEdits`／`foldEdits`／`pruneEdits` 共用同一個三方合併，`foldEdits` 與 `applyEdits`（1.12.0 起）多回傳 `conflicts`，`conflictText` 轉成說明文字 | gacha-data 角色頁編輯模式 | gacha-data 爬蟲寫回 | 只套用使用者改過的欄位；兩邊改成不同值時名冊維持現值、使用者值留在修改檔並印 `::warning::`；沒有 `base`（舊格式、舊快取網頁）只補不刪、不同就當衝突；`base` 不可流進 characters.json；firestore.rules 不變 |
| 名冊修改檔的卡池與待新增（2026-11-30 主對話核准並核對，gacha-data 1.13.0 已上線）：`pools`／`unpools` 選填 `variant`（字串，`''`＝一般版）、`pools` 選填 `create: true`（該月已有特別版時，明確另建一般版）；op `cancelAdd`（`{ name }`）取消待新增；`roster.js` 多匯出 `poolEditConflicts`、`poolVersions`、`poolVariant`，`applyOp` 第 4 個參數選填 `poolsData`；`readPools` 第 3 個參數選填 `{ rawVariant }` | gacha-data 角色頁編輯模式 | gacha-data 爬蟲寫回 | 預覽、寫回、清除、存檔共用同一個找版本的函式；分不清哪一版就不套用、不清除、列衝突；沒有 `variant`（舊快取網頁）遇到多版或只有特別版的「加」也列衝突；「拿掉」時這隻已不在該月任何版本就算完成；該月沒有版本時「加」送 `variant: ''`、不帶 `create`；`adds` 遇到同名角色只補缺的欄位，不同的列衝突並留在修改檔；firestore.rules 不變 |
| 角色名稱顯示（2026-11-29 主對話核准，gacha-data 1.10.0 已上線）：`pools.js` 的 `displayForms`／`displayName`（從 roster.js 搬來，roster.js 轉呼叫）、`displayCharacterName(index, 名稱, mode)` → `{ name, translated }`、模式清單 `NAME_MODES`（`[{ value, label }]`）、`NAME_MODE_KEY`、`readNameMode(get)`（get：key → 字串或 null；新鍵優先、沒有才看舊鍵、不認得就 base）；索引 entry 多帶 `forms`。設定鍵 localStorage `ms.shared.nameMode` | gacha-data | gacha-data 角色頁、gacha、fruit-assign | 只換畫面文字，不可回填輸入框、紀錄、存檔、匯出、比對或搜尋鍵。mode 是 `base`／不認得的值、查不到、沒有那個形態：原樣回傳輸入的名稱；換名時保留同名編號與註記；`translated` 要標「譯」，換名後要看得到本名。設定值存純字串，選 `base` 也要寫入（不刪 key）；讀不到才看舊鍵 `characters_name_mode_v1`（只讀不刪），都沒有就 `base`。其他工具遇到舊快取沒有這個函式時顯示原名 |
| 持有角色清單（2026-12-07 使用者定稿，設計見 [持有角色設計](notes/toolbox/持有角色設計.md)；階段 1～3 已上線）：Firestore `owned_data/owned_accounts`（帳號）＋`owned_data/owned_units_{accountId}`（一個帳號一份角色）；`MSShared.PATHS.ownedAccounts(appId, uid)`／`ownedUnits(appId, uid, accountId)`；未登入存 localStorage `ms.shared.ownedRoster`；讀寫、合併、名冊對應放 toolbox `shared/owned.js`（`MSOwned`：純操作 addAccount／renameAccount／moveAccount／trashAccount／restoreAccount／addUnit／renameUnit／setUnitTags／trashUnit／restoreUnit／addGachaUnits、合併 mergeRoster／mergeLocalIntoCloud、store createLocalStore／createCloudStore（read／save／update／importLocal，注入 transact、backup、confirmImport、onInvalidLocal）；完整簽名見檔頭；toolbox 1.8.0 起） | toolbox `shared/owned.js`、gacha-data「我的角色」頁 | gacha-data（階段 1，1.14.0 起）、gacha（階段 2，1.13.0 起）、fruit-assign（階段 3，2.0.0 起：存檔 `schema: 2` 存 unit id、`ownedAccountId` 綁帳號、舊欄位保留到階段 4；`ownedMigrationDeferred` 為保留舊版唯讀）；bond 不接 | 「我有哪些角色」的唯一來源，每隻一個 unit（id 不改、`name` 存原名、`cid` 對不到就 null、`tags` 註記、`from` 來源抽卡紀錄、只標 `trashed` 不真刪）；帳號有自己的 id，一個帳號只綁一個果實存檔；逐隻依 id 三方合併＋版本號、兩分頁用瀏覽器鎖（照 bond 1.1.1）；未登入→登入時本機併入雲端、併入前先下載雲端備份；firestore.rules 不變 |
| 活動清單 Firestore `shared/events`（備援 `monster-strike-toolbox/gacha/events.json`） | gacha-data（爬蟲＋管理員） | gacha、gacha-data 行事曆 | 爬蟲只新增不重複 |
| 本機存檔命名 `ms.<工具>.<項目>`（2026-11-27 使用者核准） | 各工具 `store` 自動加前綴 | 全部 | 多工具共用的用 `ms.shared.<項目>`；搬移只複製、舊 key 保留；例外維持原名：抽卡 `gachaRecords`、羈絆 `bond_*`、gacha-data 各鍵 |
| 共用 Firebase 與工具函式 `/monster-strike-toolbox/shared/firebase.js`（唯一一份設定）、`shared/shared.js`（`MSShared.loadToolboxMenu`／`waitFor`／`recoverLateLogin`（1.14.1，登入服務逾時後晚到：沒操作過就重新整理一次，操作過只提示；呼叫端用 `?.` 容許舊快取）／`PATHS` Firestore 路徑）（2026-11-28 使用者核准漸進版） | toolbox | 全部 | 一律根相對路徑；改 API 要先經主對話、5 個工具都實測才 push；各工具保留「shared.js 沒載入」的備援（含路徑字串） |
| 工具箱選單與外觀切換（toolbox 1.6.0／1.7.0；1.15.0 起在頂列） | toolbox `shared/shared.js`、`theme.css` | 全部 | `MSShared.initToolboxFloat()` 載入自動執行（點按鈕開關、點外面／Esc 關、aria-expanded）；按鈕順序由 theme.css 的 CSS order 決定（工具箱最靠角、再 GitHub、再工具自己的），與 HTML 順序無關；外觀函式 getThemePref／setThemePref／applyTheme／buildThemeSwitchHtml／initThemeSwitch；設定存 localStorage `ms.shared.theme`（純字串 light／dark，選系統就刪 key，不經 store 的 JSON 包裝）；各工具 `<head>` 在 theme.css 前有一行內聯碼先套用、避免閃；各工具 HTML 保留開關備援 |
| 管理員名單 Firestore `admins/{uid}` | 共用 | gacha、gacha-data | 存在即為管理員 |
| Firestore 安全規則 `firestore.rules`（toolbox，2026-11-28 從主控台抄下） | Firebase 主控台（正本） | 全部 | 使用者只讀寫自己的 uid、`shared/*` 只有管理員可寫、`admins/*` 前端不能寫；改規則時主控台與 repo 副本同步 |
| 附屬工具 `tools.js` 的 `parent` 欄位（toolbox 1.5.0） | toolbox | 首頁卡片、5 個工具懸浮選單 | 選單裡排在主工具正後方並縮排（`toolbox-sub`）；首頁上，有 `parent` 沒 `pages` 的掛在主工具卡片下緣，有 `pages` 的自成一塊（目前的轉蛋資料庫）；各工具 HTML 內建備援連結要同步補 |
| 共用 CSS `theme.css`（Claude 版，2026-11-27 使用者核准） | toolbox | 全部（根相對路徑 `/monster-strike-toolbox/theme.css?v=<toolbox 版本>`） | 各工具只設 `--ms-accent: var(--ms-tool-<id>)`（1.15.0 起工具色、字級 `--ms-fs-*`、控制項高度 `--ms-control-h`、`--ms-danger-text`、頂列／收合區／頁尾都在這裡，工具不可重複定義，`tests/theme.test.js` 會擋；gacha-data 有三個刻意覆寫）；發版時五個工具各頁的 `?v=` 要一起更新，先推 toolbox 再推 gacha-data；改 theme.css 要先經主對話、5 個工具都看過畫面才 push；壞了 revert |

## 個人資料格式表（2026-12-22）

路徑都在 `artifacts/{appId}/users/{uid}/` 底下，用 `MSShared.PATHS` 取得。**`version` 是寫入次數（擋互蓋用），不是格式版本**；目前只有果實存檔有格式版本 `schema`。

| 文件 | 內容 | 格式版本 | 誰會寫 |
|---|---|---|---|
| `data/gacha_records` | `{ records: [紀錄], version, lastUpdated }`；紀錄＝`{ id 數字, date 'YYYY-MM-DD', event, account, pulls 數字, notes '角色*數量、角色', tag 'honke'\|'collab'\|'free'\|'orb'\|'none' }` | 無 | gacha；fruit、gacha-data「我的角色」只在改角色名時一起改 `notes`（版本照樣加 1） |
| `owned_data/owned_accounts` | `{ accounts: [{ id 'a_…', name, gachaNames: [抽卡帳號名], order, state 'owned'\|'trashed', updatedAt }], version }` | 無 | gacha、fruit、gacha-data，一律經 `MSOwned` |
| `owned_data/owned_units_{帳號 id}` | `{ units: [{ id 'u_…', name 原名, cid 名冊編號或 null, tags: [註記], from: { rid 紀錄 id 字串, name, k 第幾隻 } 或 null, state, createdAt, updatedAt }], version }` | 無 | 同上 |
| `fruit_data/fruit_slots` | `{ slots: [{ id, name }], version }` | 無 | fruit |
| `fruit_data/fruit_assign[_{存檔 id}]` | 2.0：`{ schema: 2, ownedAccountId, units, storageUnits, unitFruits, unitObtained, storageUnitFruits, bankAssignments, fruitCategories, recordName, version }`；1.x 沒有 `schema`，用角色名稱當鍵（`characters`、`fruitAssignments`…） | `schema`；看到比自己新的一律停止編輯 | fruit |
| `bond_data/bond_tracker` | `{ settings: { staminaPerGame }, roster: [玩家 { id, social, note, members: [{ id, name, level }] }], accounts: [{ id, name, level, bonds: [羈絆], history: [羈絆] }], version, lastUpdated }`，欄位見 `bond/bond.js` 的 `sanitize*` | 無 | bond |

- 加欄位：讀到不認得的欄位一律原樣保留（各工具的清洗、合併都已這樣做），先上線會保留的版本，之後才開始寫新欄位。
- 抽卡 `notes` 的解析規則有三份，要一起改：`gacha/notes.js`、`fruit-assign/script.js`（parseGachaCharacters）、gacha-data `js/catalog.js`。
- `gacha/notes.js`、`gacha/owned-sync.js` 雖在抽卡資料夾，果實分配與「我的角色」也會載入：改這兩檔要跑 fruit-assign 與 gacha-data 的測試，並更新兩邊的 `?v=`。
- 備份檔目前是各工具各自的 JSON，沒有工具名與格式版本；持有清單的備份只能下載、還沒有頁面能載回（第 4 批處理）。
