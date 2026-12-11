# 离场核查入口（wash 叠印 · 旧图稿 vs 旧画面）

完整中文核查报告：[`audit/离场核查报告.md`](audit/离场核查报告.md)

送刊净场对照（自包含页面，浏览器直接打开）：[`audit/净场对照.html`](audit/净场对照.html)

## 一句话结论

- 场景 A（完整 wash，take `6e590e72…`，展墙→目录）：
  - **旧图稿** `::view-transition-old(folio-art)` 真正离场区间：动画钟 **516.7–533.3 ms**（报单钟 838.3–854.9 ms），CSS 标称 526.4 ms 在区间内。
  - **整张旧画面** `::view-transition-old(folio-stage)` 真正离场区间：动画钟 **1016.7–1033.3 ms**（报单钟 1338.3–1354.9 ms），标称 1030.4 ms 在区间内。
  - 两者相差 >483 ms；面板上「旧画面寿命 / 旧图稿寿命」同为 **1133 ms** 是 `analysis/motion.js` 的 `layerLifetime` 把 fill 保留的 opacity-0 伪层条目计入首末跨度所致，不是真实可见寿命。真实 UI 复核截图与 DOM 文本在 `audit/evidence/ui-review-A-*.png`。
- 净场对照两张真图齐备且核验通过（未留空）：
  - 末期残留：`audit/evidence/clean-field/clean-field-01-late-residue-D02.png`（SHA `250639e1…`，抓取时刻框定 ≈动画 933–1033 ms，ROI 可见旧九宫格残影）。
  - 其后净场：`audit/evidence/clean-field/clean-field-02-clean-D04.png`（SHA `01025cf4…`，done 后拍摄，ROI 与三张独立净场捕获 MAD=0）。
  - 清单与核验数据：`audit/evidence/clean-field/MANIFEST.json`、`audit/image-verify.json`。
- 场景 B（skip 截断，take `00caf4b4…`，目录→展墙）：只报告实测范围 **(432.3, 449.0] ms（报单钟）**——f26@432.3 两层仍为 77.5%/46.8%，f27@449.0 旧层已随 `skipTransition()` 消失；未对外推 1120 ms 配方。UI 佐证 `audit/evidence/ui-review-B-*.png`。

## 关键数据与复现

- 逐帧证据：`audit/frame-evidence.csv`（127 行，双时钟 + 四层 opacity）
- 结构化分析：`audit/analysis.json`；图像核验：`audit/image-verify.json`
- 全部交付文件哈希清单：`audit/artifact-manifest.json`
- 重跑分析：`cd audit && node analyze-audit.mjs && node image-verify.mjs && node export-frame-csv.mjs`
- 所有结论仅基于 `audit/evidence/` 下的冻结台账、run-manifest 与真实 Chromium 截图；详见报告第八节「不确定性与局限」。
