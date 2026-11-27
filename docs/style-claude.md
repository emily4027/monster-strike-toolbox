# 怪物彈珠工具組共用風格（Claude 版）

- 方向「清爽卡片」：冷灰白底＋白色圓角卡片＋柔和陰影，靠留白分組、少用框線。
- 中性色、狀態色、字級、間距、圓角五個工具共用；只有 `--ms-accent` 各工具自訂（抽蛋靛藍、果實綠、羈絆玫瑰、資料庫橘），主要按鈕、頁首圖示、卡片標題圖示、焦點框都吃強調色。
- 危險按鈕平常是紅色外框、和一般操作分開放，降低誤按「初始化」。
- 手機上的浮動按鈕（GitHub、工具箱、復原）改成底部固定列並替頁面預留空間，不蓋內容；桌機在右下角。
- 深色模式跟隨系統，也可用 `html[data-theme="dark"|"light"]` 手動切換。

## 用法
- 載入順序：Bootstrap（若有）→ `theme.css` → 工具自己的 `style.css`。
- `<body class="ms-page ms-has-dock">`、外層 `.ms-shell`；元件類別一律 `ms-` 開頭：`ms-header`、`ms-auth`、`ms-btn`（`-primary`／`-danger`／`-ghost`／`-sm`）、`ms-input`／`ms-select`、`ms-card`＋`ms-card-head`、`ms-table`、`ms-float`。
- 示範頁：`theme-demo.html`（可切深淺色與各工具強調色）。
