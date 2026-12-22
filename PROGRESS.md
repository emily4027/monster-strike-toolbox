# 怪物彈珠工具組 進度板

> 各 Session 只改自己那列；結構、別人的列、介面約定只有主對話能改。新對話先讀本檔與 [VISION.md](VISION.md)；分工流程見 `~/.claude/templates/TEAM.md`。
> 適用 2 個 repo（本機在 `E:\Computer Science\Github\Monster-Strike\`）：`monster-strike-toolbox`（工具箱＋`gacha/`、`fruit-assign/`、`bond/` 子資料夾）與 `monster-strike-gacha-data`；正本與規則檔 [CLAUDE.md](CLAUDE.md) 在本 repo。
> 目前階段：**1（自用）**。每格一句；版本細節看各工具 CHANGELOG，回滾看 [docs/ROLLBACK.md](docs/ROLLBACK.md)，舊紀錄看 [docs/HISTORY.md](docs/HISTORY.md)。

## 元件狀態
| 元件 | 版本 | 狀態 | 負責對話 | 下一步／未驗證 | 回滾 | 更新日 |
|---|---|---|---|---|---|---|
| 主對話 | — | 上線 | local_34d81cce-6b38-4802-931e-f161deab1f38（12-22 接手；前任 local_a9d7da5d） | 見 [交接](docs/handoffs/主對話_handoff.md)；全站改版五頁與共用 theme.css 都上線，12-22 起依[全面審查修正清單](docs/reports/全面審查修正清單_2026-12-22.md)逐批修 | — | 2026-12-19 |
| toolbox 工具箱 | 1.20.0 | 上線 | 無（有事才開） | 公用資料改讀檔案、清單包裝合一（[筆記](docs/notes/toolbox/2026-12-22-公用資料改讀檔案與清單包裝合一.md)）；逾時後也能登入（[筆記](docs/notes/toolbox/2026-12-22-逾時後也能登入.md)）；全部工具備份與還原（[筆記](docs/notes/toolbox/2026-12-22-全部工具備份與還原.md)）；狀態燈、標題、頁尾統一（[筆記](docs/notes/toolbox/2026-12-22-狀態燈標題頁尾統一.md)）；共用登入登出、清理（[筆記](docs/notes/toolbox/2026-12-22-共用登入與清理.md)）；持有清單合併保留新欄位（[筆記](docs/notes/gacha/2026-12-22-同步與資料修正.md)）；改用共用樣式（[筆記](docs/notes/toolbox/2026-12-19-共用樣式整理.md)）；首頁整頁改版、工具名稱改短、版本鎖定（[筆記](docs/notes/toolbox/2026-12-19-首頁改版.md)）；真手機、真登入、兩分頁競寫未測 | `git revert` 後 push；對照 tag | 2026-12-22 |
| gacha 抽蛋統計 | 1.24.0 | 上線 | 無（有事才開） | 公用資料改讀檔案、清單包裝合一（[筆記](docs/notes/toolbox/2026-12-22-公用資料改讀檔案與清單包裝合一.md)）；逾時後也能登入（[筆記](docs/notes/toolbox/2026-12-22-逾時後也能登入.md)）；手機歷史與復原刪除（[筆記](docs/notes/gacha/2026-12-22-手機歷史與復原刪除.md)）；表單與改帳號（[筆記](docs/notes/gacha/2026-12-22-表單與改帳號.md)）；兩台同一筆與換帳號（[筆記](docs/notes/gacha/2026-12-22-兩台同一筆與換帳號.md)）；同步與資料修正（[筆記](docs/notes/gacha/2026-12-22-同步與資料修正.md)）；改用共用樣式（[筆記](docs/notes/toolbox/2026-12-19-共用樣式整理.md)）；整頁改版試作＋未存／批次加入防呆（[筆記](docs/notes/gacha/2026-12-18-整頁改版試作.md)）；真登入、Firestore 交易重試、真手機未測 | 程式同上；資料：JSON 備份還原（先問） | 2026-12-22 |
| fruit-assign 果實分配 | 2.12.2 | 上線 | 無（有事才開） | 公用資料改讀檔案、清單包裝合一（[筆記](docs/notes/toolbox/2026-12-22-公用資料改讀檔案與清單包裝合一.md)）；逾時後也能登入（[筆記](docs/notes/toolbox/2026-12-22-逾時後也能登入.md)）；讀不到雲端與刪除保護（[筆記](docs/notes/fruit-assign/2026-12-22-讀不到雲端與刪除保護.md)）；註記校正與換新（[筆記](docs/notes/fruit-assign/2026-12-22-註記校正與換新.md)）；資料正確性修正（[筆記](docs/notes/fruit-assign/2026-12-22-資料正確性修正.md)）；果實選單統一寬度（[筆記](docs/notes/fruit-assign/2026-12-19-果實選單統一寬度.md)）；改用共用樣式（[筆記](docs/notes/toolbox/2026-12-19-共用樣式整理.md)）；整頁改版：工作列、缺額摘要、按鈕改名、狀態篩選（[筆記](docs/notes/fruit-assign/2026-12-19-整頁改版.md)）；canTrashUnit 未做；真登入、真手機未測 | 程式：`git revert`；資料：升級前備份還原（先問） | 2026-12-22 |
| gacha-data 轉蛋資料庫 | 1.27.0 | 上線 | local_a113a4a9-cd9f-442f-b38f-84eb0c670de6（Opus） | 公用資料改讀檔案、清單包裝合一（[筆記](docs/notes/toolbox/2026-12-22-公用資料改讀檔案與清單包裝合一.md)）；名稱截斷與有狀況（[筆記](../monster-strike-gacha-data/docs/notes/gacha-data/2026-12-22-名稱截斷與有狀況篩選.md)）；主對話做一天三次與表單防丟失（[筆記](../monster-strike-gacha-data/docs/notes/gacha-data/2026-12-22-一天三次與表單防丟失.md)）；一篇多轉蛋、讀屬性顏色、無聲失敗（[筆記](../monster-strike-gacha-data/docs/notes/gacha-data/2026-12-22-一篇多轉蛋與無聲失敗.md)）；主對話做資料正確性修正（[筆記](../monster-strike-gacha-data/docs/notes/gacha-data/2026-12-22-資料正確性修正.md)）；改用共用樣式（[筆記](docs/notes/toolbox/2026-12-19-共用樣式整理.md)）；12-19 主對話做三頁整頁改版：精簡頁首、「角色」改名「抽到的角色」、行事曆淡色色條（[筆記](../monster-strike-gacha-data/docs/notes/gacha-data/2026-12-19-三頁整頁改版.md)）；舊彈合成一組按鈕交主對話（gacha 畫面）；真帳號、真手機未測 | 程式：`git revert`；資料：Firestore 還原（先問）；新增的 8 場活動在管理員介面手動刪 | 2026-12-22 |
| bond 羈絆場次 | 1.8.3 | 上線 | 無（有事才開） | 修好無法登入（[筆記](docs/notes/bond/2026-12-22-登入程式版本誤改.md)）；復原這場與手機版面（[筆記](docs/notes/bond/2026-12-22-復原這場與手機版面.md)）；排法與讀不到雲端（[筆記](docs/notes/bond/2026-12-22-排法與讀不到雲端.md)）；兩台合併與場數（[筆記](docs/notes/bond/2026-12-22-兩台合併與場數.md)）；資料正確性修正（[筆記](docs/notes/bond/2026-12-22-資料正確性修正.md)）；今天一起打電腦版重排、換人、排程改版（[筆記](docs/notes/bond/2026-12-22-今天一起打重排.md)）；同行隊友格子表（[筆記](docs/notes/bond/2026-12-21-同行隊友格子表.md)）；改用共用樣式（[筆記](docs/notes/toolbox/2026-12-19-共用樣式整理.md)）；整頁改版，今天一起打置頂（[筆記](docs/notes/bond/2026-12-18-整頁改版.md)）；真帳號、Firebase、真手機未測 | 程式：`git revert`；資料：JSON 載入還原（先問） | 2026-12-22 |

## 待決事項
- 【待辦】階段 2 前評估 Firebase 用量：看主控台每日讀寫×預估人數（讀寫次數超量停到隔天，流量是每月額度，超量要等下個月）。公用資料 12-22 已改讀 gacha-data 檔案，再不夠才考慮存使用者 Google 雲端硬碟。
- 【待辦】使用者先實際用一段時間；登入後畫面與寫入類操作（存檔、匯入、管理員存檔、名稱修正面板、bond 自動備份下載、gacha-data「是常駐」寫回）都還沒實測。
- 【待辦】持有角色：`canTrashUnit`（果實在用的角色別處不能丟垃圾桶）要改共用介面，使用者 12-07 決定常誤丟再做；階段 4（觀察後刪果實舊欄位與舊匯入程式）。
- 【待辦】緩做：fruit-assign 未登入兩分頁互蓋（H04，階段 2 前）、theme.css 失敗備援、CDN SRI、角色頁編輯模式按鈕未登入時 ?previewAdmin 看不到（來源：[五工具檢查](docs/reports/五工具代碼檢查Codex_2026-11-30.md)）。
- 【待辦】改版審查沒採用的小建議：抽卡手機表單 Tab 順序、編輯按鈕 aria-expanded、手機工具箱展開底色、果實綠字對比。

## 完成紀錄
最近 5 筆，每筆一句；細節看開發筆記與 [docs/HISTORY.md](docs/HISTORY.md)。

| 日期 | 內容 | 支柱 |
|---|---|---|
| 2026-12-22 | 公用資料改讀檔案、持有清單包裝合一：toolbox 1.20.0、gacha 1.24.0、fruit 2.12.2、gacha-data 1.27.0（[回報](REPORT/主對話/2026-12-22_公用資料改讀檔案.md)；841 測試過；Sonnet 審 3 項；假雲端與每日排程實跑）；真帳號、真手機未測 | 1、4 |
| 2026-12-22 | 登入服務逾時後也能登入：toolbox 1.19.0、gacha 1.23.1、fruit 2.12.1、bond 1.8.3（[回報](REPORT/主對話/2026-12-22_逾時後也能登入.md)；659 測試過；Sonnet 審 5 項全修；假雲端實測）；真帳號、真手機未測 | 1、4 |
| 2026-12-22 | 首頁「備份與還原全部工具」上線：toolbox 1.18.0（[回報](REPORT/主對話/2026-12-22_全部工具備份與還原.md)；122 測試過；Codex 審 12 項全修；假雲端與兩萬組隨機資料實測；使用者看改前改後同意）；真帳號、真手機未測 | 1、4 |
| 2026-12-22 | 全面審查第 3 批上線：toolbox 1.17.0、gacha 1.23.0、fruit 2.12.0、gacha-data 1.26.0；bond 1.8.2 修好 1.6.2 起無法登入（[回報](REPORT/主對話/2026-12-22_第三批外觀與羈絆登入修正.md)；958 測試過；Sonnet 審兩輪；使用者看改前改後同意）；真帳號、真手機未測 | 1、2 |
| 2026-12-22 | 羈絆 1.8.0 上線：復原這場、連點只記一場、手機版面小修（[筆記](docs/notes/bond/2026-12-22-復原這場與手機版面.md)；148 測試過；Sonnet 審 5 則修 4；假雲端實測復原後雲端一致；使用者看改前改後同意）；真帳號、真手機未測 | 1、2 |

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
