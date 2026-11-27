# 怪物彈珠工具組 進度板

> 只有主對話能改。新對話先讀本檔與 [VISION.md](VISION.md)。分工與流程見 `~/.claude/templates/TEAM.md`。
> 適用 5 個 repo（本機都在 `E:\Computer Science\Github\Monster-Strike\` 底下），正本放工具箱 repo 隨專案上傳；根目錄 `PROGRESS.md` 只是指標。
> 目前階段：**1（自用）**。

## 介面約定
| 約定 | 提供者 | 使用者 | 說明 |
|---|---|---|---|
| Firebase 專案與 Google 登入 | toolbox | 全部 | 同一個 Firebase 專案，各工具共用登入狀態 |
| 工具清單 `tools.js` | toolbox | fruit-assign 懸浮工具箱、toolbox 首頁卡片 | 新增工具只加一筆資料 |
| 角色名冊 `characters.json`（2026-11-28 起只放 ★6 合作（非禮包）、限定、期間限定；`lastId` 之後才發新編號，移出的編號不再使用）／屬性表 `elements.json`（`{名稱: 屬性}`，常駐、★5、合作禮包）／`pools.json`、Firestore `shared/roster`、`shared/characters`；名稱解析 `pools.js`（`splitCharacterName`／`baseCharacterName`／`fixCharacterName`） | gacha-data | gacha 角色按鈕、fruit-assign 匯入 | 名稱修正一處改、各工具跟著用；取消修正不會改回紀錄，出錯靠每日備份還原 |
| 活動清單 Firestore `shared/events`（備援 `monster-strike-gacha/events.json`） | gacha-data（爬蟲＋管理員） | gacha、gacha-data 行事曆 | 爬蟲只新增不重複 |
| 本機存檔命名 `ms.<工具>.<項目>`（2026-11-27 使用者核准） | 各工具 `store` 自動加前綴 | 全部 | 多工具共用的用 `ms.shared.<項目>`；搬移只複製、舊 key 保留；`gachaRecords` 暫維持原名，第 4 件 shared.js 時改 `ms.shared.gachaRecords`；bond、gacha-data 尚未改 |
| 共用 Firebase 與工具函式 `/monster-strike-toolbox/shared/firebase.js`（唯一一份設定）、`shared/shared.js`（`MSShared.loadToolboxMenu`／`waitFor`／`PATHS` Firestore 路徑）（2026-11-28 使用者核准漸進版） | toolbox | 全部 | 一律根相對路徑；改 API 要先經主對話、5 個工具都實測才 push；各工具保留「shared.js 沒載入」的備援（含路徑字串） |
| 管理員名單 Firestore `admins/{uid}` | 共用 | gacha、gacha-data | 存在即為管理員 |
| Firestore 安全規則 `firestore.rules`（toolbox，2026-11-28 從主控台抄下） | Firebase 主控台（正本） | 全部 | 使用者只讀寫自己的 uid、`shared/*` 只有管理員可寫、`admins/*` 前端不能寫；改規則時主控台與 repo 副本同步 |
| 附屬工具 `tools.js` 的 `parent` 欄位（toolbox 1.5.0） | toolbox | 首頁卡片、5 個工具懸浮選單 | 有 parent 的掛在主工具卡片下緣、選單縮排（`toolbox-sub`）；各工具 HTML 內建備援連結要同步補 |
| 共用 CSS `theme.css`（Claude 版，2026-11-27 使用者核准） | toolbox | 全部（線上引用 `https://emily4027.github.io/monster-strike-toolbox/theme.css`） | 各工具只覆寫 `--ms-accent`；改 theme.css 要先經主對話、5 個工具都看過畫面才 push；壞了 revert |

## 元件狀態
| 元件 | 狀態 | 目前工作 | 依賴 | 回滾方式 | 更新日 |
|---|---|---|---|---|---|
| toolbox 工具箱 1.5.0 | 上線 | 無 | Firebase | `git revert` 壞掉的 commit 後 push，GitHub Pages 自動重新部署；對照用 tag `v<版本>` | 2026-11-28 |
| gacha 抽蛋統計 1.9.6 | 上線 | 無 | toolbox 登入、gacha-data 名冊／活動 | 同上；使用者資料用「下載／載入備份」JSON 還原 | 2026-11-28 |
| fruit-assign 果實分配 1.10.5 | 上線 | 無 | toolbox 登入與 tools.js、gacha-data 名稱修正 | 同上；存檔衝突自動下載 JSON 備份，可「載入備份」還原 | 2026-11-28 |
| gacha-data 轉蛋資料庫 1.3.0 | 上線（首頁掛在抽卡統計底下） | 無 | 官網公告（爬蟲每日 GitHub Actions） | 程式與 json：`git revert` 後 push；爬蟲壞掉先停用 workflow；Firestore 共用資料：爬蟲每日備份到 `backup/firestore/`，先用 Actions「備份比較（只讀）」確認，再在本機用 `scraper/restore.js --yes` 還原 | 2026-11-28 |
| bond 羈絆場次 1.0.1 | 上線 | 無 | toolbox 登入 | `git revert` 後 push；使用者資料用 JSON 下載／載入還原（登出、載入備份前會自動下載備份） | 2026-11-28 |

## 分工與成本門檻（2026-11-27 使用者確認，2026-11-28 改：主對話只指派）
- 主對話：只負責指派、核對回報、進度板、跨工具判斷與共用介面把關；不直接改各工具程式。
- 常駐 Session：
  - **gacha-data**（爬蟲、Firestore 共用資料、管理員流程），對話名「Monster Strike｜元件：gacha-data」（Opus，2026-11-27 開）。
  - **bond**（羈絆場次工具的問題、修正與新功能），對話名「Monster Strike｜元件：bond」（Opus，2026-11-28 開）。
- 一個工具一個元件 Session（2026-11-28 使用者決定）：toolbox、gacha、fruit-assign 目前沒有常駐 Session，有工作時主對話開「Monster Strike｜元件：<工具>」交辦；跨多個工具的修改分頭交給各自的 Session。
- 各元件 Session 都自己 push：測試通過（沒有自動測試就實際跑過）即 push，照發版規則打 tag，免問主對話；改共用介面（theme.css、shared/、tools.js、名冊格式、Firestore 路徑或規則）要先經主對話。完成後回報主對話（commit、tag、測試數、未驗證項目），進度板由主對話更新。
- ~~常駐 Session：代碼與畫面優化~~ 2026-11-27 收案（使用者核准），剩餘項目見待決事項；原範圍：5 個工具的代碼優化先出報告、使用者選了才改；畫面先定共用風格（Claude、Codex 各出一版，在 toolbox 首頁示範給使用者選），選定後放 toolbox 共用 CSS 再逐一套用。gacha-data 的改動回報主對話轉交；共用 CSS 等共用介面先回報主對話。
- 研究、代碼審查、獨立驗收、回饋整理：臨時子代理，不常駐。
- 成本門檻（用量制）：每週額度剩不到三成就停下來問；單次任務要開 3 個以上子代理／Codex 任務先問。

## 有事找誰
| 情況 | 找誰 |
|---|---|
| 轉蛋資料庫、爬蟲、卡池／活動清單、角色名冊、Firestore 共用資料 | gacha-data Session |
| 畫面風格、代碼優化 | 該工具所屬 Session；改 theme.css 等共用介面先經主對話 |
| bond 的問題或新功能 | bond Session |
| toolbox、gacha、fruit-assign 的問題或新功能 | 主對話開該工具的元件 Session 交辦 |
| 跨工具、改共用介面（登入、名冊格式、tools.js）、要開新 Session、改分工或規則 | 主對話 |
| 分不清歸誰 | 主對話（它判斷後轉交）；知道是哪個工具就直接到該元件 Session 回報（目前 2 個元件 Session，不開客服） |
| 對話太長要換班 | 原對話給開場提示詞；新對話開工先讀本檔 |

## 待決事項
- 優化剩餘 4 項（碰資料讀寫／登入，由主對話排程；細節見 docs/devnotes/2026-11-27-代碼與畫面盤點.md 第 6～9 列），建議順序：~~① #9 本機存檔加前綴~~（2026-11-27 完成）~~② #6 重複抓取~~（2026-11-27 縮小做完成：實測 pools.json 已靠 ETag 回 304，不做版本號）~~③ #8 名稱解析規則統一~~（2026-11-28 完成）~~④ #7 共用 shared.js＋#10 路徑常數~~（2026-11-28 漸進版完成；登入按鈕與登入後同步仍留各工具）。
- ~~空資料夾 `.worktrees\toolbox-style-gpt`~~（2026-11-28 已刪；`.worktrees\` 其餘為優化時的截圖、對照頁、補丁，非 git 追蹤，留或刪待決）。
- 角色頁「編輯模式」按鈕在 #user-info 裡，未登入時 ?previewAdmin 看不到（舊問題，gacha-data Session 回報）；名稱修正面板與管理員存檔這次未實測。
- ~~要不要每次發版打 tag~~（2026-11-28 使用者決定：只打上線的 toolbox、gacha、fruit-assign，見下方發版規則）。
- gacha-data 1.3.0 後續（gacha-data Session）：舊合作回補 PR #6（https://github.com/emily4027/monster-strike-gacha-data/pull/6，+79 -13，14 個舊合作卡池、名冊新增 15 隻 ★6 合作）等使用者確認後 Merge；編輯模式「是常駐」存檔與隔天寫回 elements.json 未實測。
- ~~各工具改用 shared.js 後未實際登入測試~~（2026-11-28 線上實測讀取正常，見完成紀錄）；寫入（存檔、匯入、管理員存檔）仍未實測，等下次實際使用時留意。
- 可上線後再補（2026-11-28 上線前審查）：bond 雲端連線失敗不自動重試、同瀏覽器多分頁互相覆蓋、載入雲端時衝突筆數沒顯示（2026-11-28 bond 1.0.1 完成）。~~gacha-data 爬蟲 push 衝突、卡池孤兒編號~~（2026-11-28 1.0.1 完成）。

## 發版規則（2026-11-28 使用者核准）
- 5 個工具都已上線（2026-11-28 起 bond、gacha-data 也是 1.0.0）：每次版本號 push 時，同步打附註 tag `v<版本>` 並推上去，免再問；CHANGELOG 標題同時寫上發布日期（不留「未發布」）。
- 新工具未連進工具箱前是測試版、不打 tag；連進工具箱定 1.0.0 時開始打。
- 回滾：`git revert <壞掉的 commit>` 後 push；要對照上一版用 `git diff v<上一版> HEAD`。

## 完成紀錄（最近 10 筆，舊的移到 docs/HISTORY.md）
| 日期 | 內容 | 支柱 |
|---|---|---|
| 2026-11-28 | gacha-data 1.3.0（使用者直接在 gacha-data Session 提出；2730525，tag v1.3.0，134 測試）：活動清單（2023-08-26 起）之前的合作公告直接建合作卡池、只收 ★6；合作祭典的合作卡池改用作品名稱；線上回補從 2022-10-01 跑完（run 46059972858），開 PR #6 待使用者 Merge | 支柱 1 |
| 2026-11-28 | gacha-data 1.2.0（使用者直接在 gacha-data Session 提出；3df8be1，tag v1.2.0，131 測試）：名冊只放 ★6 合作（非禮包）、限定、期間限定；435 隻移到 elements.json（441 名稱），characters.json 加 lastId、拿掉 kind regular；爬蟲名冊外角色只寫屬性；編輯模式加「是常駐」（shared/roster 多 regulars 欄位，規則不用改）。pools.json 格式不變，其他工具只用 shared/roster 路徑常數、不受影響（主對話已查）；workflow 實跑成功 | 支柱 1、3 |
| 2026-11-28 | gacha-data 1.1.0（使用者直接在 gacha-data Session 提出；6c6fd6a，tag v1.1.0，129 測試）：新系列轉蛋只收限定角色（α／期間限定段落／名冊標限定），常駐不收並在 PR 標出；拿掉「銀河冒險 II」卡池，鄭和、伊能忠敬、瓦斯科・達伽馬標常駐，抽卡統計不再出現這 3 隻按鈕；既有 28 期季節卡池 84 隻不變 | 支柱 1 |
| 2026-11-28 | bond 1.0.1（bond Session，564dd5d，tag v1.0.1，40 測試）：雲端載入失敗於網路恢復時自動重試（也補存之前失敗的修改）、多分頁改資料時停止寫入並提示重新整理、載入合併顯示衝突筆數；本機兩分頁實測多分頁偵測、無錯誤；登入後真斷網重連、衝突提示畫面未實測 | 支柱 1 |
| 2026-11-28 | gacha-data 1.0.1（1abd031，tag v1.0.1，125 測試）：爬蟲 push 前 `pull --rebase --autostash`；卡池孤兒編號改成找回名稱或從卡池拿掉並 ::warning::，不再讓寫回失敗；poolsToIds 去重。正式資料跑 fold 輸出不變；真實孤兒與正式 rebase 情境未實際遇到 | 支柱 1 |
| 2026-11-28 | gacha-data 1.0.0 正式上線（gacha-data Session：36de8c2 還原腳本測試＋寫入檢查、上線檢查表、改名自動加別名、選單補羈絆；1c34f95 版本號；tag v1.0.0；123 測試；正式資料比較模式 3 份一致，未跑 --yes）；線上確認頁面、選單縮排、無錯誤。5 個工具全部上線 | 支柱 1、3 |
| 2026-11-28 | bond 1.0.0 正式上線（修合併後隊伍／歷史重複、非手動登出與載入備份前自動備份；37 測試）；toolbox 1.5.0 首頁與選單支援附屬工具，加入羈絆與轉蛋資料庫（21 測試）、存 firestore.rules；gacha 1.9.6、fruit-assign 1.10.5 備援選單補連結；本機實測首頁 3 卡片、子入口點擊、各工具選單縮排、手機寬與淺色；Firestore 規則主控台確認無漏洞 | 支柱 1、3 |
| 2026-11-28 | 線上登入實測（只讀不寫）：工具箱顯示登入名；gacha 雲端就緒、397 筆；fruit-assign 4 存檔、69 角色；bond 雲端就緒、隊友名單；gacha-data 163 場活動、管理員身分；角色頁登入後「編輯模式」可見；各頁除 Google 登入彈窗的 COOP 警告外無錯誤 | 支柱 1、3 |
| 2026-11-28 | 補 tag：toolbox v1.4.0（79ec01f）、gacha v1.9.5（20b5a05）、fruit-assign v1.10.4（b8b6b37，順手把 CHANGELOG 1.10.2～1.10.4 的「未發布」補上日期）；刪空資料夾 `.worktrees\toolbox-style-gpt` | 支柱 1 |
| 2026-11-28 | #7＋#10 共用 shared.js（漸進版）：toolbox 1.4.0（79ec01f）新增 shared/firebase.js、shared/shared.js；bond（329f3f9）、gacha 1.9.5（20b5a05）、fruit-assign 1.10.4（43f3ad2）、gacha-data（9356174）改用，刪各自的 Firebase 設定、選單、等待輪詢；路徑對照新舊相同；各工具本機實測選單、全域、登入按鈕、無錯誤；未實際登入 | 支柱 3 |
