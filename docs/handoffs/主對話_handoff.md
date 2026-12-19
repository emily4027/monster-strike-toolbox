# 主對話交接（2026-12-19，由 local_a9758a2d-685b-4856-9608-5c2efcfe0bee 更新）

## 已完成（全部已提交、已推送、已打 tag；沒有改到一半的檔案）
- 全站改版五頁與最後一步「共用 theme.css」都上線：toolbox 1.15.0、gacha 1.20.0、fruit 2.10.1、bond 1.5.0、gacha-data 1.24.0（筆記 `docs/notes/toolbox/2026-12-19-共用樣式整理.md`）。抽卡頁是樣板；選單去 emoji、未登入字樣統一也一起做了。
- 改 `theme.css` 或 `shared/` 發版時，五個工具各頁的 `?v=` 都要更新，先推 toolbox 再推 gacha-data。

## 下一步
1. 沒有排定的工作，等使用者開口；其他待辦見 `PROGRESS.md`「待決事項」。
2. 沒做的小建議：說明圖沒有重拍（按鈕高度、字級和現況略有差異）；抽卡（舊彈在主卡池前不併、加減按鈕重畫後焦點、清除本機失敗提示）；果實（可搬入／已完成篩選不影響主力下拉選單、`topModal` 用 DOM 順序判斷、篩選時庫存合計重算兩次）。

## 還沒驗證
- 真帳號登入時「登入服務晚到」的情境；這批修正的最後一輪（第三輪審查後的修改）只由主對話核對與實測，沒有再送審。
- Safari、Firefox；首頁以外各頁的真手機、真登入。

## 做法（使用者已定案）
- 整頁改版：設計交 Fable 子代理（model "fable"、effort "max"）；Claude 緊才改 6.3 Astra xhigh；Claude 5 小時剩不到 20% 先等重置。施工 Codex medium，審查與修正 low。正本 `~/.claude/skills/delegation/codex-models.md`。
- 設計稿附錄若已是實測過的定稿程式（首頁就是），直接套用再交 Codex 審，可省一次施工。
- 改版一定先給改前改後截圖，使用者同意才提交、上線。
- 工具箱發版要同步改 `index.html`、`help.html` 的版本字串（測試會擋）；改到各工具的 `script.js` 或 `shared.js` 時，也要改各頁 `?v=`。
- 發版前根目錄與各工具的測試都要跑。

## 工具
- 本機預覽：在上層資料夾起 `jwebserver -p 8001`，用完關。
- 說明圖 `docs/help-shots/shoot.mjs`；整頁對照圖 `docs/help-shots/full.mjs`；模擬登入服務慢 `docs/help-shots/slow-login.mjs`。
- 拍改前版本：`git worktree add ../_head HEAD`，再設 `HELP_BASE=http://127.0.0.1:8001/_head/`，用完移除 worktree。
- Codex：`codex exec -m gpt-6.3-astra -c model_reasoning_effort=<low|medium> -s read-only|workspace-write - < 提示檔`；在上層資料夾跑要加 `--skip-git-repo-check`；用背景執行，不用 nohup。

## 背景工作
- 無。
