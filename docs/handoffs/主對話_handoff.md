# 主對話交接（2026-12-22，由 local_a9758a2d-685b-4856-9608-5c2efcfe0bee 更新）

## 已完成（全部已提交、已推送、已打 tag；沒有改到一半的檔案）
- Opus 5.6 全面審查（五工具＋雲端硬碟評估）完成；使用者說「照優先順序開始修」。清單與狀態：`docs/reports/全面審查修正清單_2026-12-22.md`（正本，修完一批就更新）。
- 第 1 批已上線：bond 1.6.1、gacha 1.21.0、fruit 2.10.2、toolbox 1.15.1、gacha-data 1.24.1，和聖誕節轉蛋 6 場。

## 下一步
1. 第 1 批 12-22 全部上線。使用者 12-22：「審查完修好就上線……一直做下去，做到都完成」。一個工具一批，測試與審查過就上線，免問。
2. 接著第 2 批（不動外觀的不順）、第 3 批（動外觀，先給改前改後圖）、第 4 批（對接性）。
3. 每項的行號、重現方式、改法在 `E:\Computer Science\Data\Monster-Strike\outputs\2026-12-22-全面審查\<工具>\report.md`；報告含弱點細節，不要提交進公開 repo。
4. 週報 `docs/reports/feedback_2026-12-20.md`（未追蹤、不是主對話建的）還沒處理；週報處理到：無紀錄，從這份開始。

## 第 1 批收尾狀態（12-22）
- 線上版本已確認：fruit 2.10.3、gacha-data 1.24.2、gacha 1.21.1、bond 1.6.2。沒有做到一半的程式。
- 還沒做的小事：`docs/handoffs/gacha-data_handoff.md`（在 gacha-data repo）沒更新；gacha-data 每日爬蟲下次跑完看一次 Actions 是否正常（新加了測試關卡與 10 天沒公告就失敗）；週報 2026-12-20 未處理。
- 回歸工具（不公開）：`E:\Computer Science\Data\Monster-Strike\outputs\2026-12-22-全面審查\回歸工具\`：`news/` 222 篇歷史公告、`regress.js`／`reapply.js` 新舊解析比對（引數用 `C:/`、`E:/` 路徑；舊版程式用 `git archive <tag>` 取到暫存夾）、`g1.mjs` 抽卡兩台裝置實測。
- 審查：Codex 5 小時額度滿時改由 Sonnet 子代理審（照 delegation 四欄）。

## 等使用者
見修正清單「等使用者」三項（取消亞絲娜名稱修正、羈絆換日歸零實測、Firebase 用量與自動索引）。

## 還沒驗證
- 這批都沒用真帳號、真手機測；雲端情境用假雲端＋無頭 Chrome 模擬。抽卡第二輪審查的修正有補測試與實測，沒有再送審。
- Safari、Firefox。

## 做法（使用者已定案）
- 改版與美觀調整交給誰、用什麼強度：照 `~/.claude/skills/delegation/codex-models.md`（正本，這裡不抄）。
- 設計稿附錄若已是實測過的定稿程式（首頁就是），直接套用再交 Codex 審，可省一次施工。
- 改版一定先給改前改後截圖，使用者同意才提交、上線。
- 工具箱發版要同步改 `index.html`、`help.html` 的版本字串（測試會擋）；改到各工具的 `script.js` 或 `shared.js` 時，也要改各頁 `?v=`。
- 發版前根目錄與各工具的測試都要跑。

## 工具
- 本機預覽：在上層資料夾起 `jwebserver -p 8001`，用完關。
- 說明圖 `docs/help-shots/shoot.mjs`；整頁對照圖 `docs/help-shots/full.mjs`；模擬登入服務慢 `docs/help-shots/slow-login.mjs`。
- 拍改前版本：`git worktree add ../_head HEAD`，再設 `HELP_BASE=http://127.0.0.1:8001/_head/`，用完移除 worktree。
- 兩台裝置同步實測：審查留下的 `outputs\2026-12-22-全面審查\gacha\scripts\t04-sync.mjs` 等（要先在上層資料夾起 port 8022 的伺服器；`lib.mjs` 的 DIR 指向暫存資料夾，搬走後要改；Chrome 設定檔會快取 script.js，改程式後先刪它的 Cache）。
- 用腳本改檔時注意 `gacha/script.js`、`fruit-assign/script.js` 可能是 CRLF，字串比對前先統一換行。
- Codex：`codex exec -m gpt-6.3-astra -c model_reasoning_effort=<low|medium> -s read-only|workspace-write - < 提示檔`；在上層資料夾跑要加 `--skip-git-repo-check`；用背景執行，不用 nohup。

## 背景工作
- 無。
