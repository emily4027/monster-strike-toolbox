# 怪物彈珠工具組 進度板

> 只有主對話能改。新對話先讀本檔與 [VISION.md](VISION.md)。分工與流程見 `~/.claude/templates/TEAM.md`。
> 適用 5 個 repo（本機都在 `E:\Computer Science\Github\Monster-Strike\` 底下），正本放工具箱 repo 隨專案上傳；根目錄 `PROGRESS.md` 只是指標。
> 目前階段：**1（自用）**。

## 介面約定
| 約定 | 提供者 | 使用者 | 說明 |
|---|---|---|---|
| Firebase 專案與 Google 登入 | toolbox | 全部 | 同一個 Firebase 專案，各工具共用登入狀態 |
| 工具清單 `tools.js` | toolbox | fruit-assign 懸浮工具箱、toolbox 首頁卡片 | 新增工具只加一筆資料 |
| 角色名冊 `characters.json`／`pools.json`、Firestore `shared/roster`、`shared/characters` | gacha-data | gacha 角色按鈕、fruit-assign 匯入 | 名稱修正一處改、各工具跟著用；取消修正不會改回紀錄，出錯靠每日備份還原 |
| 活動清單 Firestore `shared/events`（備援 `monster-strike-gacha/events.json`） | gacha-data（爬蟲＋管理員） | gacha、gacha-data 行事曆 | 爬蟲只新增不重複 |
| 管理員名單 Firestore `admins/{uid}` | 共用 | gacha、gacha-data | 存在即為管理員 |
| 共用 CSS `theme.css`（Claude 版，2026-11-27 使用者核准） | toolbox | 全部（線上引用 `https://emily4027.github.io/monster-strike-toolbox/theme.css`） | 各工具只覆寫 `--ms-accent`；改 theme.css 要先經主對話、5 個工具都看過畫面才 push；壞了 revert |

## 元件狀態
| 元件 | 狀態 | 目前工作 | 依賴 | 回滾方式 | 更新日 |
|---|---|---|---|---|---|
| toolbox 工具箱 1.2.0 | 上線 | 合併 `style-claude`（theme.css），再依序套用 gacha → fruit → bond | Firebase | `git revert` 壞掉的 commit 後 push，GitHub Pages 自動重新部署 | 2026-11-27 |
| gacha 抽蛋統計 1.8.2 | 上線 | 無 | toolbox 登入、gacha-data 名冊／活動 | 同上；使用者資料用「下載／載入備份」JSON 還原 | 2026-11-27 |
| fruit-assign 果實分配 1.9.2 | 上線 | 無 | toolbox 登入與 tools.js、gacha-data 名稱修正 | 同上；存檔衝突自動下載 JSON 備份，可「載入備份」還原 | 2026-11-27 |
| gacha-data 轉蛋資料庫 | 測試版（未發布） | 無（PR #5 已 Merge） | 官網公告（爬蟲每日 GitHub Actions） | 程式與 json：`git revert` 後 push；爬蟲壞掉先停用 workflow；Firestore 共用資料：爬蟲每日備份到 `backup/firestore/`，用 `scraper/restore.js` 還原 | 2026-11-27 |
| bond 羈絆場次 | 測試版（未連進工具箱） | 今天一起打流程 | toolbox 登入 | `git revert` 後 push；使用者資料用 JSON 下載／載入還原 | 2026-11-27 |

## 分工與成本門檻（2026-11-27 使用者確認）
- 常駐 Session：只開 **gacha-data**（爬蟲、Firestore 共用資料、管理員流程），對話名「Monster Strike｜元件：gacha-data」（Opus，2026-11-27 開）。
- 常駐 Session：**代碼與畫面優化**（2026-11-27 使用者要求開）：5 個工具的代碼優化先出報告、使用者選了才改；畫面先定共用風格（Claude、Codex 各出一版，在 toolbox 首頁示範給使用者選），選定後放 toolbox 共用 CSS 再逐一套用。gacha-data 的改動回報主對話轉交；共用 CSS 等共用介面先回報主對話。
- 其餘 4 個（toolbox、gacha、fruit-assign、bond）的一般問題與功能由主對話處理；某個工具出現連續多天的工作再開元件 Session。
- 研究、代碼審查、獨立驗收、回饋整理：臨時子代理，不常駐。
- 成本門檻（用量制）：每週額度剩不到三成就停下來問；單次任務要開 3 個以上子代理／Codex 任務先問。

## 有事找誰
| 情況 | 找誰 |
|---|---|
| 轉蛋資料庫、爬蟲、卡池／活動清單、角色名冊、Firestore 共用資料 | gacha-data Session |
| 畫面風格、代碼優化（5 個工具） | 代碼與畫面優化 Session |
| toolbox、gacha、fruit-assign、bond 的問題或新功能 | 主對話 |
| 跨工具、改共用介面（登入、名冊格式、tools.js）、要開新 Session、改分工或規則 | 主對話 |
| 分不清歸誰 | 主對話（它判斷後轉交） |
| 對話太長要換班 | 原對話給開場提示詞；新對話開工先讀本檔 |

## 待決事項
- 5 個 repo 都沒有 tag，回滾只能靠 `git revert`。要不要每次發版打 tag？

## 完成紀錄（最近 10 筆，舊的移到 docs/HISTORY.md）
| 日期 | 內容 | 支柱 |
|---|---|---|
| 2026-11-27 | 使用者選定 Claude 版共用風格、核准共用 theme.css；刪除未選上的 `style-gpt`（106d0e3） | 支柱 3 |
| 2026-11-27 | 代碼小修：gacha 1.8.2（b0efbf6）、fruit-assign 1.9.2（9e8abab，首次上傳改 transaction，未登入實測）、bond（966d189）；localStorage 保護、錯誤提示、開頁加速 | 支柱 1、2 |
| 2026-11-27 | gacha-data：卡池比對時，名稱只是別的卡池名稱一部分的不算（新娘 5、學院 2～6 等；115 測試全過、真實公告實測） | 支柱 1 |
| 2026-11-27 | gacha-data：Firestore 共用資料每日備份＋還原腳本；修好卡池 PR 追加失敗、漏抓新卡池（112 測試全過、Actions 實跑 2 次） | 支柱 1 |
| 2026-11-27 | 導入全域規則：VISION.md 定版、建立本進度板 | 全部 |
