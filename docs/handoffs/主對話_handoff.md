# 主對話交接（2026-12-18 晚，接手前任 local_8de86761）

## 已完成
- 12-18 全站分階段改版第一頁上線：gacha 1.19.0（0cab635，tag gacha-v1.19.0；筆記 `docs/notes/gacha/2026-12-18-整頁改版試作.md`）。6.3 Astra xhigh 試作 → Codex（Astra medium）唯讀審 5 必修 → Codex medium 修完，163 測試過 → 使用者看改前改後同意。
- bond 1.3.1 段數預告修正（4bfeb8c，tag bond-v1.3.1）。
- 全站評估報告 `docs/reports/全站版面評估_6.3Astra_2026-12-18.md` 已提交。

## 下一步
- 依評估「一定要做」依序套用抽卡樣板：羈絆今日任務優先 → 轉蛋資料庫三頁頁首與手機首屏（gacha-data Session）→ 果實辨識 → 首頁 → 共用 theme.css 字級色彩對比。每頁都要先給使用者看改前改後才上線。
- 工具箱頂列新樣式（工具箱／名稱顯示／怎麼用）目前只在抽卡頁，套到其他頁時考慮抽成 shared 共用。
- 編輯模式＋舊彈併組 UI 已隨 1.19.0 上線（使用者原定「等全站改版一起上」）。
- 抽卡未做的審查建議：舊彈在主卡池前不併、加減按鈕重畫後焦點、清除本機失敗提示。

## 使用者偏好（本輪）
- Codex 不要開太高推理強度：寫程式／審查用 Astra medium 即可，xhigh 只在真的難時用。
- 額度用盡時「等一個段落做完就停，等 5 小時額度回復再繼續」。

## 工具
- 截圖腳本：scratchpad `C:\Users\ongvi\AppData\Local\Temp\claude\s\849190372209\scratchpad\hdr.mjs`、`full.mjs`（SHOT_W、SHOT_THEME、SHOT_MODE），需先在上層資料夾起 `jwebserver -p 8001`。scratchpad 是暫存，可能被清；說明圖腳本在 `docs/help-shots/shoot.mjs`（repo 內）。
- 6.3 Astra：`codex exec -m gpt-6.3-astra -c model_reasoning_effort=medium -s read-only|workspace-write - < 提示檔`（在 monster-strike-toolbox 下跑）。
