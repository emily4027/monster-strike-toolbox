# 介面約定（從 PROGRESS.md 移出，2026-11-28）

> 只有主對話能改。改共用介面要先經主對話。

| 約定 | 提供者 | 使用者 | 說明 |
|---|---|---|---|
| Firebase 專案與 Google 登入 | toolbox | 全部 | 同一個 Firebase 專案，各工具共用登入狀態 |
| 工具清單 `tools.js` | toolbox | fruit-assign 懸浮工具箱、toolbox 首頁卡片 | 新增工具只加一筆資料 |
| 角色名冊 `characters.json`（2026-11-28 起只放 ★6 合作（非禮包）、限定、期間限定；`lastId` 之後才發新編號，移出的編號不再使用）／屬性表 `elements.json`（`{名稱: 屬性}`，常駐、★5、合作禮包）／`pools.json`、Firestore `shared/roster`、`shared/characters`；名稱解析 `pools.js`（`splitCharacterName`／`baseCharacterName`／`fixCharacterName`）；共用角色查詢（1.5.0）`buildCharacterIndex(roster, { fixes })`＋`lookupCharacter(index, name)` → `{ id, name, element, kind }` 或 null（先拆同名編號與註記、套名稱修正，再比對名稱／別名／形態；名冊外一律 null，呼叫端不連結；各工具存名稱、讀取時才查） | gacha-data | gacha 角色按鈕、fruit-assign 匯入 | 名稱修正一處改、各工具跟著用；取消修正不會改回紀錄，出錯靠每日備份還原 |
| 名冊修改檔 Firestore `shared/roster`（2026-11-30 主對話核准，gacha-data 1.11.3 已上線）：`chars[編號]` 多選填 `base`（開表單時顯示的那隻 characters.json 內容）；`roster.js` 的 `applyEdits`／`foldEdits`／`pruneEdits` 共用同一個三方合併，`foldEdits` 與 `applyEdits`（1.12.0 起）多回傳 `conflicts`，`conflictText` 轉成說明文字 | gacha-data 角色頁編輯模式 | gacha-data 爬蟲寫回 | 只套用使用者改過的欄位；兩邊改成不同值時名冊維持現值、使用者值留在修改檔並印 `::warning::`；沒有 `base`（舊格式、舊快取網頁）只補不刪、不同就當衝突；`base` 不可流進 characters.json；firestore.rules 不變 |
| 名冊修改檔的卡池與待新增（2026-11-30 主對話核准並核對，gacha-data 1.13.0 已上線）：`pools`／`unpools` 選填 `variant`（字串，`''`＝一般版）、`pools` 選填 `create: true`（該月已有特別版時，明確另建一般版）；op `cancelAdd`（`{ name }`）取消待新增；`roster.js` 多匯出 `poolEditConflicts`、`poolVersions`、`poolVariant`，`applyOp` 第 4 個參數選填 `poolsData`；`readPools` 第 3 個參數選填 `{ rawVariant }` | gacha-data 角色頁編輯模式 | gacha-data 爬蟲寫回 | 預覽、寫回、清除、存檔共用同一個找版本的函式；分不清哪一版就不套用、不清除、列衝突；沒有 `variant`（舊快取網頁）遇到多版或只有特別版的「加」也列衝突；「拿掉」時這隻已不在該月任何版本就算完成；該月沒有版本時「加」送 `variant: ''`、不帶 `create`；`adds` 遇到同名角色只補缺的欄位，不同的列衝突並留在修改檔；firestore.rules 不變 |
| 角色名稱顯示（2026-11-29 主對話核准，gacha-data 1.10.0 已上線）：`pools.js` 的 `displayForms`／`displayName`（從 roster.js 搬來，roster.js 轉呼叫）、`displayCharacterName(index, 名稱, mode)` → `{ name, translated }`、模式清單 `NAME_MODES`（`[{ value, label }]`）、`NAME_MODE_KEY`、`readNameMode(get)`（get：key → 字串或 null；新鍵優先、沒有才看舊鍵、不認得就 base）；索引 entry 多帶 `forms`。設定鍵 localStorage `ms.shared.nameMode` | gacha-data | gacha-data 角色頁、gacha、fruit-assign | 只換畫面文字，不可回填輸入框、紀錄、存檔、匯出、比對或搜尋鍵。mode 是 `base`／不認得的值、查不到、沒有那個形態：原樣回傳輸入的名稱；換名時保留同名編號與註記；`translated` 要標「譯」，換名後要看得到本名。設定值存純字串，選 `base` 也要寫入（不刪 key）；讀不到才看舊鍵 `characters_name_mode_v1`（只讀不刪），都沒有就 `base`。其他工具遇到舊快取沒有這個函式時顯示原名 |
| 活動清單 Firestore `shared/events`（備援 `monster-strike-gacha/events.json`） | gacha-data（爬蟲＋管理員） | gacha、gacha-data 行事曆 | 爬蟲只新增不重複 |
| 本機存檔命名 `ms.<工具>.<項目>`（2026-11-27 使用者核准） | 各工具 `store` 自動加前綴 | 全部 | 多工具共用的用 `ms.shared.<項目>`；搬移只複製、舊 key 保留；`gachaRecords` 暫維持原名，第 4 件 shared.js 時改 `ms.shared.gachaRecords`；bond、gacha-data 尚未改 |
| 共用 Firebase 與工具函式 `/monster-strike-toolbox/shared/firebase.js`（唯一一份設定）、`shared/shared.js`（`MSShared.loadToolboxMenu`／`waitFor`／`PATHS` Firestore 路徑）（2026-11-28 使用者核准漸進版） | toolbox | 全部 | 一律根相對路徑；改 API 要先經主對話、5 個工具都實測才 push；各工具保留「shared.js 沒載入」的備援（含路徑字串） |
| 懸浮工具箱與外觀切換（toolbox 1.6.0／1.7.0，2026-11-28） | toolbox `shared/shared.js`、`theme.css` | 全部 | `MSShared.initToolboxFloat()` 載入自動執行（點按鈕開關、點外面／Esc 關、aria-expanded）；按鈕順序由 theme.css 的 CSS order 決定（工具箱最靠角、再 GitHub、再工具自己的），與 HTML 順序無關；外觀函式 getThemePref／setThemePref／applyTheme／buildThemeSwitchHtml／initThemeSwitch；設定存 localStorage `ms.shared.theme`（純字串 light／dark，選系統就刪 key，不經 store 的 JSON 包裝）；各工具 `<head>` 在 theme.css 前有一行內聯碼先套用、避免閃；各工具 HTML 保留開關備援 |
| 管理員名單 Firestore `admins/{uid}` | 共用 | gacha、gacha-data | 存在即為管理員 |
| Firestore 安全規則 `firestore.rules`（toolbox，2026-11-28 從主控台抄下） | Firebase 主控台（正本） | 全部 | 使用者只讀寫自己的 uid、`shared/*` 只有管理員可寫、`admins/*` 前端不能寫；改規則時主控台與 repo 副本同步 |
| 附屬工具 `tools.js` 的 `parent` 欄位（toolbox 1.5.0） | toolbox | 首頁卡片、5 個工具懸浮選單 | 有 parent 的掛在主工具卡片下緣、選單縮排（`toolbox-sub`）；各工具 HTML 內建備援連結要同步補 |
| 共用 CSS `theme.css`（Claude 版，2026-11-27 使用者核准） | toolbox | 全部（線上引用 `https://emily4027.github.io/monster-strike-toolbox/theme.css`） | 各工具只覆寫 `--ms-accent`；改 theme.css 要先經主對話、5 個工具都看過畫面才 push；壞了 revert |
