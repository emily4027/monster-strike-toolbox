# 主對話交接（2026-12-18 晚，接手前任 local_8de86761）

## 已完成
- 12-18 全站分階段改版第一頁上線：gacha 1.19.0（0cab635，tag gacha-v1.19.0；筆記 `docs/notes/gacha/2026-12-18-整頁改版試作.md`）。6.3 Astra xhigh 試作 → Codex（Astra medium）唯讀審 5 必修 → Codex medium 修完，163 測試過 → 使用者看改前改後同意。
- bond 1.3.1 段數預告修正（4bfeb8c，tag bond-v1.3.1）。
- 12-18 晚 bond 1.4.0 整頁改版上線（4f326ea，tag bond-v1.4.0；設計稿 `docs/reports/羈絆改版設計稿_6.3Astra_2026-12-18.md`，筆記 `docs/notes/bond/2026-12-18-整頁改版.md`）。流程：設計 Astra xhigh 唯讀 → 施工 medium → Codex medium 審 → 修 → 截圖給使用者。
- 根目錄 tests/help.test.js 改成接受 section 寫法、至少 2 張圖（發版前根目錄測試也要跑）。
- 全站評估報告 `docs/reports/全站版面評估_6.3Astra_2026-12-18.md` 已提交。

## 下一步
- 依評估「一定要做」依序套用：~~轉蛋資料庫三頁~~（12-19 上線 1.23.0）→ ~~果實分配~~（12-19 上線 2.9.0，Fable max 設計，使用者評比 Codex 好，已回報 local_640fee61）→ ~~首頁~~（12-19 上線 1.14.0）→ 共用 theme.css 字級色彩對比。每頁都要先給使用者看改前改後才上線。
- 工具箱頂列新樣式（工具箱／名稱顯示／怎麼用）目前只在抽卡頁，套到其他頁時考慮抽成 shared 共用。
- 編輯模式＋舊彈併組 UI 已隨 1.19.0 上線（使用者原定「等全站改版一起上」）。
- 抽卡未做的審查建議：舊彈在主卡池前不併、加減按鈕重畫後焦點、清除本機失敗提示。

## 使用者偏好（本輪）
- Codex 強度：設計稿 xhigh（唯讀）、寫程式 medium、審查與修正 low（12-18 起試行）；失敗才升一級。已請「共用｜主對話：流程規則」評估寫進全域。
- 額度用盡時「等一個段落做完就停，等 5 小時額度回復再繼續」。

## 工具
- 截圖腳本：scratchpad `C:\Users\ongvi\AppData\Local\Temp\claude\s\849190372209\scratchpad\hdr.mjs`、`full.mjs`（SHOT_W、SHOT_THEME、SHOT_MODE），需先在上層資料夾起 `jwebserver -p 8001`。scratchpad 是暫存，可能被清；說明圖腳本在 `docs/help-shots/shoot.mjs`（repo 內）。
- 6.3 Astra：`codex exec -m gpt-6.3-astra -c model_reasoning_effort=medium -s read-only|workspace-write - < 提示檔`（在 monster-strike-toolbox 下跑）。
