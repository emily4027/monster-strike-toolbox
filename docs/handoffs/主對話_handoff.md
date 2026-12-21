# 主對話交接（2026-12-22，由 local_a9758a2d-685b-4856-9608-5c2efcfe0bee 更新）

## 已完成（全部已提交、已推送、已打 tag；沒有改到一半的檔案）
- Opus 5.6 全面審查（五工具＋雲端硬碟評估）完成；使用者說「照優先順序開始修」。清單與狀態：`docs/reports/全面審查修正清單_2026-12-22.md`（正本，修完一批就更新）。
- 第 1 批已上線：bond 1.6.1、gacha 1.21.0、fruit 2.10.2、toolbox 1.15.1、gacha-data 1.24.1，和聖誕節轉蛋 6 場。

## 下一步
1. 第 1 批剩下的，依序：果實 F1 F3 F4 F5 F9 F12 F13(a) F14 → 資料庫 D1 根治、D4 D5 D9 D10 D13 → 抽卡 G1 → 羈絆 S8 B10 B11 B12。一個工具一批，測試與審查過就上線，免問。
2. 之後第 2 批（不動外觀的不順）、第 3 批（動外觀，先給改前改後圖）、第 4 批（對接性）。
3. 每項的行號、重現方式、改法在 `E:\Computer Science\Data\Monster-Strike\outputs\2026-12-22-全面審查\<工具>\report.md`；報告含弱點細節，不要提交進公開 repo。
4. 週報 `docs/reports/feedback_2026-12-20.md`（未追蹤、不是主對話建的）還沒處理；週報處理到：無紀錄，從這份開始。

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
