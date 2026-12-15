# 主對話交接（2026-12-15，前任 local_6b7d9492-7e72-40f0-a5e0-f2ddbb757141）

## 已完成（都已提交並上線）
- 12-13 接手；圖文使用說明 Session（local_a630aef9）已完成並封存（toolbox 1.12.0、gacha 1.17.0、fruit 2.6.0、bond 1.2.0）。
- 12-15 果實分配電腦版版面一連串修正（細節：`docs/notes/fruit-assign/2026-12-15-電腦版版面整理.md`）：
  - 2.6.1「怎麼用」對齊；2.7.0 區塊置中對齊、分配表變高、庫存卡片等大（6.3 Astra 唯讀審查截圖提的建議；區塊順序照使用者意思不變）；
  - 2.7.1 鳥籠一排靠左、轉移果實改淺藍；2.7.2 主力分配工具列標題固定、展開內容在下方、一次開一個；2.7.3 存檔與備份展開不跳行。
- 12-15 抽卡 1.17.1 電腦版左右對稱；羈絆 1.2.1 頁首統一成跟其他工具一樣（標題「羈絆場次」）、手機工具箱列移頂端、沒帳號藏帳號列。
- 上線回報在 `REPORT/fruit-assign/2026-12-15_v2.7.*.md`、`REPORT/主對話/2026-12-15_三工具版面修正.md`。

## 未完成／待辦
- 使用者看過但**不採用**：果實「角色暫存箱」整理（輸入列靠左成組、操作欄對齊）。不要再提，除非使用者主動說。
- 沒實測：登入後的畫面（三個工具）、抽卡有紀錄時的表格與圖表、英雄 BANK／暫存箱登入後。
- 舊待辦已整理進 PROGRESS.md「待決事項」（12-15 進度板瘦身）。
- 每週回饋 12-13 的建議已處理：進度板瘦身到 8,000 字內、負責欄更新、空資料夾已刪、回饋檔已提交。

## 注意
- 這段時間 Codex 週額度已過額度線（60%），寫程式改交 Sonnet 子代理、另一個 Sonnet 唯讀審；開工前再查一次額度。
- 6.3 Astra 唯讀審查：`codex exec -m gpt-6.3-astra -c model_reasoning_effort=high -s read-only -i <截圖> - < 提示檔`（codex-companion 外掛叫不動 6.3 Astra）。
- 本機預覽：launch.json「catalog」，網址用 127.0.0.1:8001（避開真資料）。灌假資料直接寫 localStorage（`ms.fruit.characters`、`ms.fruit.fruitAssignments`、`ms.fruit.fruitObtained`、`ms.fruit.bankAssignments`、`ms.fruit.storageCharacters`、`ms.fruit.storageAssignments`、`ms.shared.theme`）。改檔後瀏覽器會用快取，先 `fetch(檔, {cache:'reload'})` 再重整；截圖前注入 `*{transition:none!important}`。
- 果實工具列上方的「升級到持有角色清單」按鈕文字含「角色清單」，用文字找按鈕會點錯（會觸發升級流程與備份下載）。
- 子代理寫的 CSS 常被既有規則蓋掉（例：`.inventory-item` 的 space-between、`.ms-page :is(.btn…)` 統一灰色），一定要在瀏覽器量過再給使用者看。
- 改設計：先本機做好、給改前改後截圖，使用者同意才提交上線。

## 背景工作
- 無（預覽伺服器已關、子代理都已回報）。
