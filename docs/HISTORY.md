# 完成紀錄（舊）

> 從 PROGRESS.md 移出的較舊紀錄，新的在上。

| 日期 | 內容 | 支柱 |
|---|---|---|
| 2026-11-28 | 線上登入實測（只讀）：5 個工具登入、雲端讀取、管理員身分都正常；除 Google 登入 COOP 警告外無錯誤 | 支柱 1、3 |
| 2026-11-28 | 補 tag：toolbox v1.4.0（79ec01f）、gacha v1.9.5（20b5a05）、fruit-assign v1.10.4（b8b6b37，順手把 CHANGELOG 1.10.2～1.10.4 的「未發布」補上日期）；刪空資料夾 `.worktrees\toolbox-style-gpt` | 支柱 1 |
| 2026-11-28 | #7＋#10 共用 shared.js（漸進版）：toolbox 1.4.0（79ec01f）新增 shared/firebase.js、shared/shared.js；bond（329f3f9）、gacha 1.9.5（20b5a05）、fruit-assign 1.10.4（43f3ad2）、gacha-data（9356174）改用，刪各自的 Firebase 設定、選單、等待輪詢；路徑對照新舊相同；各工具本機實測選單、全域、登入按鈕、無錯誤；未實際登入 | 支柱 3 |
| 2026-11-28 | #8 名稱解析規則統一：gacha-data pools.js 新增共用函式（62dc133，118 測試）；gacha 1.9.4（0cb58a4）、fruit-assign 1.10.3（cacd2ed，對照舊實作 22 例）改用並刪副本；fruit 的 baseNameOf／stripTag 屬自身註記功能保留；瀏覽器實測兩工具載入 pools.js、修正結果正確、無錯誤；fruit 未登入實際匯入 | 支柱 1、3 |
| 2026-11-27 | gacha 1.9.3（75f73a8）：開頁先用上次雲端活動清單快取 `ms.gacha.eventsCache`，events.json 改備援、不擋畫面；pools.json 實測已 304，不做版本號（使用者選縮小做）；43 測試全過，瀏覽器實測無快取／有快取／快取壞掉三種情況 | 支柱 2 |
| 2026-11-27 | 本機存檔加前綴 `ms.<工具>.`＋舊資料搬移（舊 key 保留）：fruit-assign 1.10.2（55be1ee）、gacha 1.9.2（19c95d3）；測試 6／41 全過；瀏覽器用舊版建資料再開新版，資料、多存檔、gachaRecords 都正常 | 支柱 1 |
| 2026-11-27 | gacha-data 刪掉重複銜接段（547e9f5），改用 theme.css 1.3.1；兩頁深淺色實測、115 測試全過 | 支柱 3 |
| 2026-11-27 | 銜接層搬進 theme.css：toolbox 1.3.1（fd9ee57）、gacha 1.9.1（3bb127e）、fruit-assign 1.10.1（bee4852）、bond（5763379）；各工具刪重複段、深色模式補漏；淺色逐像素比對相同 | 支柱 3 |
| 2026-11-27 | gacha-data 套用共用風格（35ab9e1）＋修深色模式寫死白底（c5a7a8e）；115 測試全過、管理員表單未實際存檔 | 支柱 3 |
| 2026-11-27 | 共用風格套用：toolbox 1.3.0（fe1a845）、gacha 1.9.0（a0da234、ff56891）、fruit-assign 1.10.0（422aac0、e49b27e）、bond（b2be23c）；各自本機實測＋深淺色截圖 | 支柱 3 |
| 2026-11-27 | 使用者選定 Claude 版共用風格、核准共用 theme.css；刪除未選上的 `style-gpt`（106d0e3） | 支柱 3 |
| 2026-11-27 | 代碼小修：gacha 1.8.2（b0efbf6）、fruit-assign 1.9.2（9e8abab，首次上傳改 transaction，未登入實測）、bond（966d189）；localStorage 保護、錯誤提示、開頁加速 | 支柱 1、2 |
| 2026-11-27 | gacha-data：卡池比對時，名稱只是別的卡池名稱一部分的不算（新娘 5、學院 2～6 等；115 測試全過、真實公告實測） | 支柱 1 |
| 2026-11-27 | gacha-data：Firestore 共用資料每日備份＋還原腳本；修好卡池 PR 追加失敗、漏抓新卡池（112 測試全過、Actions 實跑 2 次） | 支柱 1 |
| 2026-11-27 | 導入全域規則：VISION.md 定版、建立本進度板 | 全部 |
