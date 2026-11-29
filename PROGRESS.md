# 怪物彈珠工具組 進度板

> 各 Session 只改自己那列；結構、別人的列、介面約定只有主對話能改。新對話先讀本檔與 [VISION.md](VISION.md)；分工與流程見 `~/.claude/templates/TEAM.md`。
> 適用 5 個 repo（本機在 `E:\Computer Science\Github\Monster-Strike\`），正本放工具箱 repo；規則檔 [CLAUDE.md](CLAUDE.md) 也在本 repo，上層資料夾的 `CLAUDE.md` 只引用它。
> 目前階段：**1（自用）**。每格一句，回滾細節在 [docs/ROLLBACK.md](docs/ROLLBACK.md)；舊紀錄在 [docs/HISTORY.md](docs/HISTORY.md)。

## 元件狀態
| 元件 | 版本 | 狀態 | 負責對話 | 下一步 | 回滾 | 更新日 |
|---|---|---|---|---|---|---|
| 主對話 | — | 上線 | local_1e3df72c-b05b-40ce-8543-9cc3a1702cc2（前任 local_aa4972c3-f1e1-41e7-acbc-48185503bbc6） | 2026-11-30 03:49 後等使用者說跑 Codex 檢查；toolbox、bond 的文件提交待 push（隨下一批） | — | 2026-11-29 |
| toolbox 工具箱 | 1.7.0 | 上線 | 無（有事才開） | — | `git revert` 後 push；對照 tag | 2026-11-28 |
| gacha 抽蛋統計 | 1.11.1 | 上線 | 無（有事才開；前任 local_9b03703b） | 真帳號兩分頁存檔待實際使用確認；更新後舊分頁要重新整理 | 同上；JSON 備份還原 | 2026-11-29 |
| fruit-assign 果實分配 | 1.13.1 | 上線 | 無（有事才開；前任 local_ec23dbf8） | B2／B5 已修（b9773fd，29 測試）；真帳號存檔待實際使用確認 | 同上；衝突自動下載備份 | 2026-11-29 |
| gacha-data 轉蛋資料庫 | 1.9.0 | 上線 | local_67931a6a-1a4c-46ba-8db0-4578990035c6（前任 local_1f33596c） | 1.9.0（13e51d5，154 測試）待主對話核對；名稱顯示要不要接到 gacha、fruit-assign 等主對話；看 2026-11-29 爬蟲 | 見 ROLLBACK（含 Firestore 還原） | 2026-11-29 |
| bond 羈絆場次 | 1.1.0 | 上線 | 無（有事才開） | — | `git revert`；JSON 下載／載入 | 2026-11-28 |

## 待決事項
- 【待辦】名稱顯示接到 gacha、fruit-assign（使用者 2026-11-29 要求）：介面已審過（見 INTERFACES.md），順序 gacha-data 1.10.0 上線 → gacha 1.12.0 → fruit-assign 1.14.0；選單位置先給使用者看截圖。
- 【待辦】五工具代碼優化／瘦身檢查（只讀）：Fable 2026-11-29 先跑；Codex 週額度 2026-11-30 03:49 重置後獨立再跑一次（使用者決定），交叉比對後用選項問要改哪些；gacha 1.11.1、fruit-assign 1.13.1 修正後的程式一併看（fruit script.js 淨增約 750 行是否可縮、審查後的修正未再獨立審查；gacha 少數已刪紀錄可能復活）。
- 【待辦】角色頁「編輯模式」按鈕未登入時 ?previewAdmin 看不到（舊問題）；名稱修正面板與管理員存檔未實測。
- 【待辦】寫入類操作未實測：存檔、匯入、管理員存檔、bond 自動備份下載；等實際使用時留意。
- 【待辦】toolbox 首頁在 shared.js 沒載入時報 MSShared is not defined（舊問題，toolbox Session 回報）；懸浮選單與外觀切換真手機未實測。
- 【待辦】gacha-data「是常駐」存檔與隔天寫回 elements.json 未實測。

## 完成紀錄
最近 10 筆；舊的在 [docs/HISTORY.md](docs/HISTORY.md)。

| 日期 | 內容 | 支柱 |
|---|---|---|
| 2026-11-29 | gacha-data 1.9.0（13e51d5，154 測試主對話重跑全過、tag 已推、線上檔案相符）：角色頁可選形態名稱顯示與搜尋，名冊 264 隻有形態；畫面與譯名內容主對話未逐一核對；1.8.1、1.8.2 未另行核對 | 1、2 |
| 2026-11-29 | fruit-assign 1.13.1（b9773fd，29 測試主對話重跑全過、tag 已推、線上檔案相符）：登入後未存成功的修改留本機草稿、重新登入自動補存（B2、B5）；真帳號與真手機未測 | 1 |
| 2026-11-29 | gacha 1.11.1（ca49968，65 測試主對話重跑全過、tag 已推、線上檔案相符）：兩分頁不再互刪紀錄、別分頁登出先備份（B1、B3）；真帳號未測，上傳途中刪除的紀錄少數情況會再出現 | 1 |
| 2026-11-29 | gacha-data 1.8.0（04ec084，149 測試主對話重跑全過、tag 已推）：角色頁可依第一次推出、當前卡池排序，名冊加第一次推出年月；登入後實際紀錄未測，約 15 隻年月為推定 | 1、2 |
| 2026-11-29 | fruit-assign 1.12.0（7585617）、1.13.0（0304679，10 測試主對話在該 commit 重跑全過、tag 已推）：果實 4 預設收起可勾選；手機加角色／庫存／分配分頁、暫存箱同分配表排法；截圖使用者同意（Session 回報）；真手機與登入後未測 | 2 |
| 2026-11-29 | 桌機放寬到 1600px、排列照原本：gacha 1.11.0（9cf4bd0，47 測試，另加「抽到最多的角色」）、fruit-assign 1.11.1（3194bcd，10 測試）；使用者看過截圖同意；登入後畫面未測 | 2 |
| 2026-11-29 | gacha-data 1.6.0／1.7.0（e284c40、ff335b1；主對話只核對 tag 與 CHANGELOG）：名冊以外角色可加回、打錯或簡寫可改紀錄、常駐角色的造型不收 | 1 |
| 2026-11-28 | gacha-data 1.5.0（6515dd4、fcbd943，136 測試）：pools.js 共用角色查詢 buildCharacterIndex／lookupCharacter；名稱上色改用；主對話瀏覽器實測同名編號、註記、形態名都查得到 | 3 |
| 2026-11-28 | 懸浮工具箱（toolbox 1.6.0 等 5 個 repo）：開關變色＋✕、點外面／Esc 關、按鈕順序統一；無頭 Chrome 6 頁×桌機／手機×深淺色實測；真手機未測 | 2、3 |
| 2026-11-28 | 外觀切換（toolbox 1.7.0、gacha 1.10.0、fruit 1.11.0、bond 1.1.0、gacha-data 1.4.0）：選單加淺／深／系統三選一，跨工具、重整維持、不閃；真手機未測 | 2、3 |

## 專案規則
- **介面約定**：全表在 [docs/INTERFACES.md](docs/INTERFACES.md)（Firebase 登入、tools.js／parent、名冊與屬性表、活動清單、存檔命名、shared.js、管理員、Firestore 規則、theme.css）。改共用介面要先經主對話。
- **依賴**：toolbox → Firebase；gacha → toolbox 登入、gacha-data；fruit-assign → toolbox 登入、tools.js、gacha-data；gacha-data → 官網公告（每日爬蟲）；bond → toolbox 登入。
- **共用名冊**（2026-11-28 使用者決定）：各工具照舊存名稱，用 pools.js 函式查名冊連結，查不到不連結；不發屬性表 ID、果實不做 2.0.0 存檔轉換。評估見 gacha-data repo `docs/notes/gacha-data/2026-11-28-共用名冊評估.md`。
- **分工**（2026-11-27 確認，2026-11-28 改：主對話只指派）：
  - 主對話：指派、核對回報、進度板、跨工具判斷與共用介面把關；不直接改各工具程式。
  - 一個工具一個元件 Session，對話名「Monster Strike｜元件：<工具>」，沒工作不常駐、有事才開；做完回報後封存。
  - 小修改（2026-11-29 使用者決定）：剛做完的後續小修 → 使用者解除封存直接講；其他小事 → 使用者開新 Session 貼[固定提示詞](docs/notes/toolbox/元件開場提示詞.md)；跨工具或共用介面 → 找主對話，由主對話給提示詞。
  - push／部署由負責該元件的 Session 做（測試通過即 push、照發版規則打 tag），子代理與 Codex 不 push；改共用介面先經主對話；完成回報 commit、tag、測試數、未驗證項。
  - 研究、代碼審查、獨立驗收、回饋整理：臨時子代理，不常駐。
- **成本門檻**：每週額度剩不到三成就停下來問；單次要開 3 個以上子代理／Codex 先問。
- **發版**（2026-11-28 使用者核准）：
  - 版本號怎麼跳照 `~/.claude/templates/TEAM.md`「版本號」段；版本正本是 git tag 與 CHANGELOG 標題，本表「版本」欄跟著抄。
  - 5 個工具都已上線：版本號 push 時同步打附註 tag `v<版本>` 並推上去，免再問；CHANGELOG 標題寫發布日期。
  - 新工具未連進工具箱前是測試版、不打 tag；連進工具箱定 1.0.0 時開始打。
  - 回滾：`git revert <壞掉的 commit>` 後 push；對照上一版用 `git diff v<上一版> HEAD`。
- **文件位置**（照 TEAM.md「目錄」）：開發筆記 `docs/notes/<工具>/YYYY-MM-DD-主題.md`（各 repo 舊的 `更新筆記.md` 已凍結）、報告 `docs/reports/`、交接 `docs/handoffs/<工具>_handoff.md`（需要時才建，目前只有 gacha-data 有）。
- **有事找誰**：

| 情況 | 找誰 |
|---|---|
| 轉蛋資料庫、爬蟲、卡池／活動、名冊、Firestore 共用資料 | gacha-data Session（不在就用固定提示詞開） |
| bond 的問題或新功能 | bond Session（不在就用固定提示詞開） |
| toolbox、gacha、fruit-assign 的問題或新功能、畫面風格 | 使用者開該工具的元件 Session（固定提示詞） |
| 跨工具、改共用介面、開新 Session、改分工或規則 | 主對話 |
| 分不清歸誰 | 主對話判斷後轉交（元件 Session 少，不開客服） |
| 對話太長要換班 | 原對話給開場提示詞；新對話先讀本檔 |
