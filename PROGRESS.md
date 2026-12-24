# 怪物彈珠工具組 進度板

> 各 Session 只改自己那列；結構、別人的列、介面約定只有主對話能改。新對話先讀本檔與 [VISION.md](VISION.md)；分工流程見 `~/.claude/templates/TEAM.md`。
> 適用 2 個 repo（本機在 `E:\Computer Science\Github\Monster-Strike\`）：`monster-strike-toolbox`（工具箱＋`gacha/`、`fruit-assign/`、`bond/` 子資料夾）與 `monster-strike-gacha-data`；正本與規則檔 [CLAUDE.md](CLAUDE.md) 在本 repo。
> 目前階段：**1（自用）**。每格一句；版本細節看各工具 CHANGELOG，回滾看 [docs/ROLLBACK.md](docs/ROLLBACK.md)，舊紀錄看 [docs/HISTORY.md](docs/HISTORY.md)。

## 元件狀態
| 元件 | 版本 | 狀態 | 負責對話 | 下一步／未驗證 | 回滾 | 更新日 |
|---|---|---|---|---|---|---|
| 主對話 | — | 上線 | local_53ef1e04-1d7a-4341-9176-612082ac4bf2（12-24 接手；前任 local_025e33b4） | 見 [交接](docs/handoffs/主對話_handoff.md)；全站改版五頁與共用 theme.css 都上線，12-22 起依[全面審查修正清單](docs/reports/全面審查修正清單_2026-12-22.md)逐批修，12-23 全部處理完（剩緩做項目與等使用者四項） | — | 2026-12-24 |
| toolbox 工具箱 | 1.25.0 | 上線 | 無（有事才開） | 頂端固定列與目前帳號（[筆記](docs/notes/toolbox/2026-12-24-固定頂列.md)）；App Check 只觀察（[筆記](docs/notes/toolbox/2026-12-24-AppCheck只觀察.md)）；登出清理與匯入檢查（[筆記](docs/notes/toolbox/2026-12-24-登出清理與匯入檢查.md)）、資料庫規則整理（[筆記](docs/notes/toolbox/2026-12-24-資料庫規則整理.md)）；登入時問我、共用存檔流程（[筆記](docs/notes/toolbox/2026-12-22-登入時問我與共用存檔流程.md)）；較早的筆記在 `docs/notes/toolbox/`；1.22.0 共用存檔流程加 `refresh`／`run`（[筆記](docs/notes/gacha/2026-12-23-改用共用存檔流程.md)）；1.23.0 加 `withTimeout`（[筆記](docs/notes/fruit-assign/2026-12-23-改用共用存檔流程.md)）；1.23.1 外觀小統一（[筆記](docs/notes/toolbox/2026-12-23-外觀小差異統一.md)）；真手機、真登入、兩分頁競寫未測 | `git revert` 後 push；對照 tag | 2026-12-24 |
| gacha 抽蛋統計 | 1.28.0 | 上線 | 無（有事才開） | 頂端固定列與目前帳號（[筆記](docs/notes/toolbox/2026-12-24-固定頂列.md)）；登出清理與匯入檢查（[筆記](docs/notes/toolbox/2026-12-24-登出清理與匯入檢查.md)）；登入時問我（[筆記](docs/notes/toolbox/2026-12-22-登入時問我與共用存檔流程.md)）；1.26.0 改用共用存檔流程、斷線自動補傳（[筆記](docs/notes/gacha/2026-12-23-改用共用存檔流程.md)、[交接](docs/handoffs/gacha_handoff.md)）；1.26.1 網路卡住時的刪除與登出（[筆記](docs/notes/gacha/2026-12-23-網路卡住時的登出與刪除.md)）；較早的筆記在 `docs/notes/gacha/`；真登入、Firestore 交易重試、真手機未測 | 程式同上；資料：JSON 備份還原（先問） | 2026-12-24 |
| fruit-assign 果實分配 | 2.17.0 | 上線 | 無（有事才開） | 頂端固定列與目前帳號（[筆記](docs/notes/toolbox/2026-12-24-固定頂列.md)）；2.16.0 固定列顯示目前帳號（[筆記](docs/notes/fruit-assign/2026-12-24-固定列顯示目前帳號.md)）；登出清理與匯入檢查（[筆記](docs/notes/toolbox/2026-12-24-登出清理與匯入檢查.md)）；登入時問我（[筆記](docs/notes/toolbox/2026-12-22-登入時問我與共用存檔流程.md)）；2.14.0 改用共用存檔流程、切回分頁 60 秒內不重讀（[筆記](docs/notes/fruit-assign/2026-12-23-改用共用存檔流程.md)、[交接](docs/handoffs/fruit-assign_handoff.md)）；canTrashUnit 未做；較早的筆記在 `docs/notes/fruit-assign/`；真登入、真手機未測 | 程式：`git revert`；資料：升級前備份還原（先問） | 2026-12-24 |
| gacha-data 轉蛋資料庫 | 1.31.0 | 上線 | local_17dcd299-77a3-46fd-a211-60a07ba398ad（12-24 接手） | 見 [交接](docs/handoffs/gacha-data_handoff.md)；1.31.0 頂端固定列與目前帳號（[筆記](docs/notes/toolbox/2026-12-24-固定頂列.md)）；1.30.2 登出與換帳號不留前一份資料、換用工具箱 1.24.0 共用檔（[筆記](../monster-strike-gacha-data/docs/notes/gacha-data/2026-12-24-登出與換帳號不留前一份資料.md)）；1.30.1 備註很長時不停住（[筆記](../monster-strike-gacha-data/docs/notes/gacha-data/2026-12-24-備註很長時開頁不停住.md)）；1.30.0 編輯名冊改版（[筆記](../monster-strike-gacha-data/docs/notes/gacha-data/2026-12-24-編輯名冊改版.md)）；公用資料改讀檔案（[筆記](docs/notes/toolbox/2026-12-22-公用資料改讀檔案與清單包裝合一.md)）；1.27.2 外觀小統一（[筆記](docs/notes/toolbox/2026-12-23-外觀小差異統一.md)）；1.28.0 帳號改名連動抽卡紀錄（[筆記](../monster-strike-gacha-data/docs/notes/gacha-data/2026-12-23-帳號改名連動抽卡紀錄.md)）；1.29.0 爬蟲讀解禁公告（[筆記](../monster-strike-gacha-data/docs/notes/gacha-data/2026-12-24-爬蟲讀解禁公告.md)）；1.28.1 妲己篇卡池與真獸神化名稱（[筆記](../monster-strike-gacha-data/docs/notes/gacha-data/2026-12-24-妲己篇卡池與真獸神化名稱.md)）；較早的筆記在 gacha-data repo 的 `docs/notes/gacha-data/`；真帳號、真手機未測 | 程式：`git revert`；資料：Firestore 還原（先問）；新增的 8 場活動在管理員介面手動刪 | 2026-12-24 |
| bond 羈絆場次 | 1.11.0 | 上線 | 無（有事才開） | 頂端固定列與目前帳號（[筆記](docs/notes/toolbox/2026-12-24-固定頂列.md)）；1.10.1 打完這場可以連點、逐場復原（[筆記](docs/notes/bond/2026-12-24-打完這場可以連點.md)）；登出清理與匯入檢查（[筆記](docs/notes/toolbox/2026-12-24-登出清理與匯入檢查.md)）；自動補傳、登入時問我、隊友與場次表版面（[筆記](docs/notes/toolbox/2026-12-22-登入時問我與共用存檔流程.md)）；1.9.1 雲端沒回應自動再試（[筆記](docs/notes/gacha/2026-12-23-網路卡住時的登出與刪除.md)）；1.9.2 帳號顏色固定、用詞統一（[筆記](docs/notes/bond/2026-12-23-帳號顏色固定與用詞統一.md)）；較早的筆記在 `docs/notes/bond/`；真帳號、Firebase、真手機未測 | 程式：`git revert`；資料：JSON 載入還原（先問） | 2026-12-24 |

## 待決事項
- 【待辦】App Check 已上線、只觀察：約一週後（2026-12-31 起）看 Firebase 主控台 App Check 的「已驗證」比例，正常再問使用者要不要開強制；開之前先改成等 SDK 載入完。不可自行開啟。
- 【待辦】階段 2 前評估 Firebase 用量：看主控台每日讀寫×預估人數（讀寫次數超量停到隔天，流量是每月額度，超量要等下個月）。公用資料 12-22 已改讀 gacha-data 檔案，再不夠才考慮存使用者 Google 雲端硬碟。
- 【待辦】使用者先實際用一段時間；登入後畫面與寫入類操作（存檔、匯入、管理員存檔、名稱修正面板、bond 自動備份下載、gacha-data「是常駐」寫回）都還沒實測。
- 【待辦】持有角色：`canTrashUnit`（果實在用的角色別處不能丟垃圾桶）要改共用介面，使用者 12-07 決定常誤丟再做；階段 4（觀察後刪果實舊欄位與舊匯入程式）。
- 【待辦】緩做：fruit-assign 未登入兩分頁互蓋（H04，階段 2 前）、theme.css 失敗備援、CDN SRI、角色頁編輯模式按鈕未登入時 ?previewAdmin 看不到（來源：[五工具檢查](docs/reports/五工具代碼檢查Codex_2026-11-30.md)）。
- 【待辦】改版審查沒採用的小建議：抽卡手機表單 Tab 順序、編輯按鈕 aria-expanded、手機工具箱展開底色、果實綠字對比。

## 完成紀錄
最近 5 筆，每筆一句；細節看開發筆記與 [docs/HISTORY.md](docs/HISTORY.md)。

| 日期 | 內容 | 支柱 |
|---|---|---|
| 2026-12-24 | 各工具頂端固定列與目前帳號、App Check 只觀察：toolbox 1.25.0、gacha 1.28.0、fruit 2.17.0、bond 1.11.0、gacha-data 1.31.0（[回報](REPORT/主對話/2026-12-24_固定頂列與AppCheck.md)；1,335 測試過；Codex 各審一輪、必修全修；使用者看圖同意）；真帳號、真手機未測 | 1、2、3 |
| 2026-12-24 | 果實分配頂端固定顯示目前帳號、可直接切換：fruit 2.16.0（[回報](REPORT/fruit-assign/2026-12-24_固定列顯示目前帳號.md)；220 測試過；Codex 審 3 項無必修；使用者看圖同意）；真帳號、真手機未測 | 1、3 |
| 2026-12-24 | 「打完這場」可以連點、「復原這場」可以逐場往回退：bond 1.10.1（[回報](REPORT/bond/2026-12-24_打完這場可以連點.md)；189 測試過；Codex 審 5 項修 4 項）；真帳號、真手機未測 | 1、3 |
| 2026-12-24 | 登出清理、登出沒成功會說明、載入備份前先檢查、資料庫規則整理：toolbox 1.24.0、gacha 1.27.0、fruit 2.15.0、bond 1.10.0（[回報](REPORT/主對話/2026-12-24_登出清理與匯入檢查.md)；877 測試過＋規則 22 項；兩位代理各審 2～3 輪全修）；真帳號、真手機未測 | 1、3 |
| 2026-12-24 | 編輯名冊可勾選合併、疑似重複、一次確認多隻：gacha-data 1.30.0（[回報](REPORT/gacha-data/2026-12-24_編輯名冊改版.md)；410 測試過；Codex 審一輪、Sonnet 審兩輪全修；使用者看改前改後同意）；真帳號、真手機未測 | 2、3 |

## 專案規則
- **介面約定**：全表在 [docs/INTERFACES.md](docs/INTERFACES.md)；改共用介面先經主對話。
- **依賴**：toolbox → Firebase；gacha、bond → toolbox 登入；gacha 也依賴 gacha-data；fruit-assign → toolbox 登入、tools.js、gacha-data；gacha-data → 官網公告（每日爬蟲）。
- **共用名冊**：名冊是唯一的角色資料，各工具用 pools.js 函式查；「我有哪些角色」以持有角色清單為唯一來源（12-07 改，見 INTERFACES）。
- **分工**：
  - 主對話：指派、核對回報、進度板、跨工具與共用介面把關；不直接改各工具程式。
  - 一個工具一個元件 Session（「Monster Strike｜元件：<工具>」），有事才開，做完回報後封存。
  - 小修改：剛做完的後續 → 使用者解除封存直接講；其他小事 → 開新 Session 貼[固定提示詞](docs/notes/toolbox/元件開場提示詞.md)；跨工具或共用介面 → 找主對話。
  - push／部署由負責元件的 Session 做（測試過即 push、打 tag）；子代理與 Codex 不 push。完成回報寫 commit、tag、測試數、未驗證項。
  - 研究、審查、驗收：臨時子代理。成本門檻與並行上限照 delegation skill。
- **發版**：
  - 版本號照 TEAM.md「版本號」；正本是 git tag 與 CHANGELOG 標題（寫發布日期），本表跟著抄。push 時同步打附註 tag，免問。tag：toolbox、gacha-data 用 `v<版本>`，子資料夾加前綴 `gacha-v`、`fruit-v`、`bond-v`。
  - 子資料夾工具只改自己的資料夾、在該資料夾跑 `node --test tests/`；根目錄與 `shared/` 屬 toolbox。只 `git add <資料夾>`（不用 `-A`），push 前 `git pull --rebase`；一次提交只碰一個工具。
  - 同一 repo 一次只由一個 Session 發版；多個元件同時要發，交一個 Session（沒有就主對話）依序做。
  - 新工具連進工具箱前是測試版、不打 tag，連進時定 1.0.0。
  - 回滾：`git revert <壞 commit>` 後 push；對照用 `git diff v<上一版> HEAD`。還原資料（覆蓋 Firestore、載入備份）不可復原，先問使用者。
- **文件位置**：開發筆記 `docs/notes/<工具>/YYYY-MM-DD-主題.md`、報告 `docs/reports/`、交接 `docs/handoffs/<工具>_handoff.md`。
- **有事找誰**：轉蛋資料庫、爬蟲、卡池、名冊、Firestore 共用資料 → gacha-data Session；bond、toolbox、gacha、fruit-assign 的問題或新功能 → 該工具元件 Session（固定提示詞）；跨工具、共用介面、開 Session、改規則、分不清歸誰 → 主對話。
- **換班**：原對話給開場提示詞，新對話先讀本檔；接手前看負責欄，現任既不是前任也不是自己就停手回報。
