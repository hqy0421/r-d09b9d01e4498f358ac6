// 生成 /workspace/audit/净场对照.html —— 自包含送刊对照页。
// 两张净场实拍以 base64 内嵌（原件同时保存在 evidence/clean-field/ 并附 MANIFEST.json）。
// 核验派生图（ROI 放大、差值增强）仅作核验附图，页面明确标注，不替代实拍。

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const AUDIT = '/workspace/audit';
const EVID = join(AUDIT, 'evidence');

const bundle = JSON.parse(await readFile(join(EVID, 'clean-field/MANIFEST.json'), 'utf8'));
const verify = JSON.parse(await readFile(join(AUDIT, 'image-verify.json'), 'utf8'));

const b64 = async p => (await readFile(p)).toString('base64');
const img = async (p, alt, cls = '') =>
  `<img class="photo ${cls}" alt="${alt}" src="data:image/png;base64,${await b64(p)}"/>`;

const residue = bundle.pair[0];
const clean = bundle.pair[1];
const madRow = verify.pairDiffs.find(x => x.a === 'D02-res800' && x.b === 'D04-clean');
const identAnchors = clean.cleanVerification.roiPixelIdenticalTo;

const residueFull = await img(join(EVID, 'clean-field', residue.selectedFile), '末期残留实拍 D02：旧展墙画面残影叠在新目录上', 'photo-full');
const cleanFull = await img(join(EVID, 'clean-field', clean.selectedFile), '净场实拍 D04：换场完成后的干净目录', 'photo-full');
const residueRoi = await img(join(EVID, 'roi/D02-res800-roi-2x.png'), 'D02 舞台 ROI 2 倍放大（真实像素裁切放大）', 'roi');
const cleanRoi = await img(join(EVID, 'roi/D04-clean-roi-2x.png'), 'D04 舞台 ROI 2 倍放大（真实像素裁切放大）', 'roi');
const diffMap = await img(join(EVID, 'roi/diff-D02-res800-vs-D04-clean-amp6.png'), 'D02 与 D04 舞台灰度差放大 6 倍（派生核验图，非实拍）', 'roi-diff');
const d01Roi = await img(join(EVID, 'roi/D01-res680-roi-2x.png'), 'D01 舞台 ROI 2 倍放大：更早一档的强残留佐证', 'roi');

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>净场对照 · 叠印(wash) 换场核查送刊附件</title>
<style>
  :root{ --ink:#16292e; --teal:#14524c; --teal2:#2f7a6e; --paper:#fcf8e9; --line:#d8d2bd; --rust:#b4552d; --gold:#c99a3a; --bg:#ece7d6; }
  *{ box-sizing:border-box; }
  body{ margin:0; background:var(--bg); color:var(--ink); font-family:"Noto Sans CJK SC","Source Han Sans SC","Microsoft YaHei","PingFang SC",sans-serif; line-height:1.7; }
  .page{ max-width:1180px; margin:0 auto; padding:40px 28px 80px; }
  header.mast{ border-bottom:4px solid var(--teal); padding-bottom:22px; margin-bottom:26px; }
  .kicker{ letter-spacing:.32em; font-size:12px; color:var(--teal2); font-weight:700; }
  h1{ font-size:34px; margin:8px 0 10px; color:var(--teal); letter-spacing:.02em; }
  .meta{ font-size:13px; color:#5a6b68; display:flex; flex-wrap:wrap; gap:6px 22px; }
  .verdict{ background:var(--teal); color:var(--paper); border-radius:10px; padding:18px 24px; font-size:18px; margin:22px 0 34px; box-shadow:0 6px 18px rgba(20,82,76,.18); }
  .verdict b{ color:#ffe9b0; }
  h2{ font-size:23px; color:var(--teal); border-left:7px solid var(--gold); padding-left:12px; margin:44px 0 16px; }
  h3{ font-size:17px; margin:22px 0 8px; color:var(--ink); }
  .pair{ display:grid; grid-template-columns:1fr 1fr; gap:22px; }
  .card{ background:var(--paper); border:1px solid var(--line); border-radius:12px; overflow:hidden; box-shadow:0 3px 10px rgba(20,41,46,.07); }
  .card .tag{ display:flex; align-items:center; gap:10px; padding:10px 16px; font-weight:700; font-size:15px; }
  .card.residue .tag{ background:var(--rust); color:#fff7e8; }
  .card.clean .tag{ background:var(--teal); color:#eaf6f1; }
  .card .tag .no{ display:inline-flex; width:26px; height:26px; border-radius:50%; background:rgba(255,255,255,.22); align-items:center; justify-content:center; font-size:14px; }
  .photo{ display:block; width:100%; height:auto; background:#ddd; }
  .card .body{ padding:12px 16px 16px; font-size:13.5px; }
  table.facts{ width:100%; border-collapse:collapse; font-size:12.5px; margin-top:6px; }
  table.facts th, table.facts td{ text-align:left; padding:5px 8px; border-bottom:1px dashed var(--line); vertical-align:top; }
  table.facts th{ width:118px; color:#5a6b68; font-weight:600; white-space:nowrap; }
  code.hash{ font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:11.5px; word-break:break-all; }
  .zoomrow{ display:grid; grid-template-columns:1fr 1fr; gap:18px; }
  .zoomrow figure, .diffwrap figure{ margin:0; background:var(--paper); border:1px solid var(--line); border-radius:10px; overflow:hidden; }
  figcaption{ font-size:12.5px; padding:9px 14px; color:#465754; background:#f4efdd; border-top:1px solid var(--line); }
  .diffwrap{ margin-top:18px; }
  .note{ background:#f6f1df; border:1px solid var(--line); border-radius:10px; padding:14px 18px; font-size:14px; margin:14px 0; }
  .derive{ border-left:5px solid var(--gold); }
  table.metrics{ width:100%; border-collapse:collapse; font-size:14px; background:var(--paper); border-radius:10px; overflow:hidden; }
  table.metrics th, table.metrics td{ padding:10px 14px; border-bottom:1px solid var(--line); text-align:right; }
  table.metrics th:first-child, table.metrics td:first-child{ text-align:left; }
  table.metrics thead th{ background:var(--teal); color:var(--paper); font-weight:600; }
  .anchors li{ margin-bottom:6px; font-size:13.5px; }
  details{ background:var(--paper); border:1px solid var(--line); border-radius:10px; padding:12px 18px; margin-top:18px; }
  details summary{ cursor:pointer; font-weight:700; color:var(--teal); }
  details .roi{ margin-top:14px; border:1px solid var(--line); border-radius:8px; }
  footer{ margin-top:50px; padding-top:18px; border-top:2px solid var(--line); font-size:12.5px; color:#5a6b68; }
  .axiswrap{ background:var(--paper); border:1px solid var(--line); border-radius:10px; padding:10px 14px; overflow-x:auto; }
  @media (max-width:900px){ .pair,.zoomrow{ grid-template-columns:1fr; } h1{ font-size:26px; } }
  @media print{ body{ background:#fff; } .page{ max-width:none; padding:0; } .card,.note,figure,table.metrics{ box-shadow:none; break-inside:avoid; } }
</style>
</head>
<body>
<div class="page">
  <header class="mast">
    <div class="kicker">VIEW TRANSITION LEDGER · 送刊净场对照</div>
    <h1>净场对照：叠印（wash · 1120ms）末期旧画面残留 → 其后净场</h1>
    <div class="meta">
      <span>核查运行：${esc(bundle.run.startedAt)} → ${esc(bundle.run.finishedAt)}（UTC）</span>
      <span>浏览器：${esc(bundle.run.browser.product)}</span>
      <span>场景 A：展墙 → 目录，完整换场（take ${esc('6e590e72-53e6-43fe-bb0d-13697a91aadb')}）</span>
      <span>页面生成：${esc(bundle.generatedAt)}</span>
    </div>
  </header>

  <div class="verdict">
    对照结论：<b>净场证明成立</b>。下列两张均为本次真实运行中由 Chromium 156 经 CDP <code>Page.captureScreenshot(fromSurface)</code> 取得的原始 PNG 实拍，
    未使用占位图、未合成、未替换。第一张（D02）在换场末期清晰可见整张旧展墙画面的残留叠印；第二张（D04）拍摄于换场完成（status=done）之后，舞台与应用官方抵达截图逐像素一致，已无任何旧画面残留。
  </div>

  <h2>一、规定对照的两张实拍</h2>
  <div class="pair">
    <section class="card residue">
      <div class="tag"><span class="no">1</span>末期实拍 · 确见旧画面残留（D02）</div>
      ${residueFull}
      <div class="body">
        <table class="facts">
          <tr><th>证据文件</th><td><code class="hash">evidence/clean-field/${esc(residue.selectedFile)}</code><br/>原件：<code class="hash">evidence/direct/02-residue-800.png</code></td></tr>
          <tr><th>SHA-256</th><td><code class="hash">${residue.sha256}</code></td></tr>
          <tr><th>尺寸 / 字节</th><td>${residue.width}×${residue.height} · ${residue.bytes} B</td></tr>
          <tr><th>拍摄时刻</th><td>${esc(residue.capturedAt)}</td></tr>
          <tr><th>曝光钟窗</th><td>CDP 调用前后读取旧画面动画钟 localTime：<b>${residue.exposureClock.oldStageLocalBeforeMs} → ${residue.exposureClock.oldStageLocalAfterMs} ms</b>（调用跨度 ${residue.exposureClock.spanMs} ms；页面性能钟 ${residue.exposureClock.pagePerfBefore}→${residue.exposureClock.pagePerfAfter}）</td></tr>
          <tr><th>残留核验</th><td>${esc(residue.residueVerification.visual)}</td></tr>
          <tr><th>时刻范围</th><td>${esc(residue.timingInterpretation)}</td></tr>
        </table>
      </div>
    </section>

    <section class="card clean">
      <div class="tag"><span class="no">2</span>其后实拍 · 已无残留（D04）</div>
      ${cleanFull}
      <div class="body">
        <table class="facts">
          <tr><th>证据文件</th><td><code class="hash">evidence/clean-field/${esc(clean.selectedFile)}</code><br/>原件：<code class="hash">evidence/direct/04-clean-final-after-done.png</code></td></tr>
          <tr><th>SHA-256</th><td><code class="hash">${clean.sha256}</code></td></tr>
          <tr><th>尺寸 / 字节</th><td>${clean.width}×${clean.height} · ${clean.bytes} B</td></tr>
          <tr><th>拍摄时刻</th><td>${esc(clean.capturedAt)}</td></tr>
          <tr><th>拍摄条件</th><td>驱动轮询到 <code>#run-message</code> status=<b>done</b> 后再等待 400ms 拍摄；此时 <code>document.getAnimations()</code> 中已无任何 view-transition 动画（before/after 采样 oldStage 均为 null）。曝光钟窗页面性能钟 ${clean.exposureClock.pagePerfBefore}→${clean.exposureClock.pagePerfAfter}（跨度 ${clean.exposureClock.spanMs} ms）。</td></tr>
          <tr><th>净场核验</th><td>${esc(clean.cleanVerification.visual)}</td></tr>
        </table>
      </div>
    </section>
  </div>

  <h2>二、舞台区域放大核验（真实像素裁切放大，非重绘）</h2>
  <div class="zoomrow">
    <figure>${residueRoi}<figcaption>左图 D02 舞台 ROI（#proof-viewport 框 70,346,1160×459）2× 放大：旧九宫格的大号图稿卡、编号与波浪曲线残影可辨。</figcaption></figure>
    <figure>${cleanRoi}<figcaption>右图 D04 同一 ROI 2× 放大：仅余抵达后的目录列表，无旧墙网格。</figcaption></figure>
  </div>

  <h2>三、客观像素比对</h2>
  <table class="metrics">
    <thead><tr><th>比对（舞台 ROI，灰度 0–255）</th><th>平均绝对差 MAD</th><th>RMSE</th><th>最大 Δ</th><th>Δ≥10 像素占比</th></tr></thead>
    <tbody>
      <tr><td>D02 末期残留 vs D04 净场</td><td>${madRow.mad}</td><td>${madRow.rmse}</td><td>${madRow.max}</td><td>${madRow.pctGe[10]}%</td></tr>
      <tr><td>D04 净场 vs 应用自带 after（271691fa…）ROI</td><td>0</td><td>0</td><td>0</td><td>0%</td></tr>
      <tr><td>D04 净场 vs direct/03（271691fa… 同文件）ROI</td><td>0</td><td>0</td><td>0</td><td>0%</td></tr>
      <tr><td>D04 净场 vs 场景 B 应用 before（62132917… 干净目录）ROI</td><td>0</td><td>0</td><td>0</td><td>0%</td></tr>
      <tr><td>D01 强残留 vs D04 净场（佐证）</td><td>${verify.pairDiffs.find(x=>x.a==='D01-res680'&&x.b==='D04-clean').mad}</td><td>${verify.pairDiffs.find(x=>x.a==='D01-res680'&&x.b==='D04-clean').rmse}</td><td>${verify.pairDiffs.find(x=>x.a==='D01-res680'&&x.b==='D04-clean').max}</td><td>${verify.pairDiffs.find(x=>x.a==='D01-res680'&&x.b==='D04-clean').pctGe[10]}%</td></tr>
    </tbody>
  </table>
  <div class="diffwrap">
    <figure>${diffMap}<figcaption><b>派生核验图（不是实拍）</b>：D02 与 D04 舞台灰度逐像素差值 ×6 增强。差值结构完整重现旧展墙九宫格（九张图稿的波浪曲线、编号徽章、卡片边框与题签），证明 D02 的差异来自旧画面快照残留，而非噪点或新目录自身内容。</figcaption></figure>
  </div>
  <div class="note">
    关键交叉锚点：D04 的舞台区域与本次换场<b>应用记录仪自己的「抵达 after」曝光</b>（<code>evidence/media/271691fa…png</code>）、
    与 CDP 独立拍摄的 direct/03、以及<b>下一次截断场景开始前</b>的干净目录曝光（<code>62132917…png</code>）在裁切 ROI 上逐像素相同（MAD=0）。
    即「其后已无残留」由四条相互独立的实拍路径共同确认。
  </div>

  <h2>四、两张照片在 wash 时间轴上的位置（区间，不点假精确）</h2>
  <div class="axiswrap">
    <svg viewBox="0 0 1120 300" width="100%" role="img" aria-label="wash 动画钟时间轴与观测区间" style="min-width:860px">
      <defs>
        <style>
          .halo{paint-order:stroke;stroke:#fcf8e9;stroke-width:5px;stroke-linejoin:round;}
          .tl{font-family:"Noto Sans CJK SC","Microsoft YaHei",sans-serif;}
        </style>
      </defs>
      <!-- 名义设计时刻标签（最上行，错开） -->
      <text class="tl halo" x="${60+526.4/1120*1020}" y="30" font-size="13.5" fill="#2f7a6e" text-anchor="middle">名义 plate-out 归零 · 526ms（47%）</text>
      <text class="tl halo" x="${60+1030.4/1120*1020}" y="30" font-size="13.5" fill="#b4552d" text-anchor="middle">名义 proof-out 归零 · 1030ms（92%）</text>
      <!-- 名义关键帧虚线 -->
      <line x1="${60+526.4/1120*1020}" y1="42" x2="${60+526.4/1120*1020}" y2="150" stroke="#2f7a6e" stroke-dasharray="5 4" stroke-width="1.5"/>
      <line x1="${60+1030.4/1120*1020}" y1="42" x2="${60+1030.4/1120*1020}" y2="150" stroke="#b4552d" stroke-dasharray="5 4" stroke-width="1.5"/>
      <!-- D02 CDP 调用窗（轴上方色带） -->
      <rect x="${60+933.31/1120*1020}" y="118" width="${(1100.01-933.31)/1120*1020}" height="16" rx="4" fill="#c99a3a" opacity="0.4" stroke="#c99a3a" stroke-width="1.5"/>
      <text class="tl halo" x="${60+(933.31+1100.01)/2/1120*1020}" y="112" font-size="12.5" fill="#7a5a17" text-anchor="middle">D02 的 CDP 调用窗（前后读数）933.3 → 1100.0</text>
      <!-- 主轴 -->
      <line x1="60" y1="150" x2="1080" y2="150" stroke="#16292e" stroke-width="2"/>
      ${[0,200,400,600,800,1000,1120].map(t=>{const x=60+t/1120*1020;return `<line x1="${x}" y1="144" x2="${x}" y2="156" stroke="#16292e" stroke-width="2"/><text class="tl" x="${x}" y="176" font-size="13" fill="#16292e" text-anchor="middle">${t}</text>`;}).join('')}
      <text class="tl" x="60" y="196" font-size="12.5" fill="#5a6b68">动画钟 localTime (ms)，0 = 旧层动画启动；wash 名义行程 1120ms</text>
      <!-- 实测离场区间（轴下方色带） -->
      <rect x="${60+516.7/1120*1020}" y="208" width="${(533.3-516.7)/1120*1020}" height="15" rx="3" fill="#2f7a6e"/>
      <text class="tl halo" x="${60+(516.7+533.3)/2/1120*1020}" y="240" font-size="13" fill="#14524c" text-anchor="middle">旧图稿实测离场区间 516.7–533.3</text>
      <rect x="${60+1016.7/1120*1020}" y="208" width="${(1033.3-1016.7)/1120*1020}" height="15" rx="3" fill="#b4552d"/>
      <text class="tl halo" x="1108" y="240" font-size="13" fill="#b4552d" text-anchor="end">旧画面实测离场区间 1016.7–1033.3</text>
      <!-- 底部解读行 -->
      <text class="tl" x="60" y="272" font-size="12.5" fill="#b4552d">D02 照片含旧墙网格残留 ⇒ 抓取瞬间在旧画面淡尽之前，实际观察时刻收窄至约 933–1033ms（金色窗与红色区间重叠段），不指定单点。</text>
      <text class="tl" x="60" y="294" font-size="12.5" fill="#14524c">D04 为 status=done 后再等 400ms 拍摄，VT 伪层与动画均已移除（位于动画钟终点之后，故不画在轴内）—— 净场第二张。</text>
    </svg>
  </div>
  <div class="note">
    读法：黄绿虚线是样式表 <code>motion.css</code> 的<b>设计名义时刻</b>，仅作对照；实心色带是本次真实 rAF 采样在相邻两帧之间夹出的
    <b>观测区间</b>（帧间隔约 16.7ms，透明度按 3 位小数记录）。D02 的 CDP 调用窗（金色带）跨到 1100ms，但其照片像素中存在旧墙网格，
    而帧数据显示旧画面在 1016.7–1033.3ms 间才读到 0，故这张残留实拍的实际抓取时刻只能收窄到约 933–1033ms，不声称更精确。
  </div>

  <h2>五、核验纪律与未选用镜头的说明</h2>
  <div class="note derive">
    <p style="margin:0 0 8px"><b>按内容与时钟选图，不按文件名选图。</b>本次共取得 6 张 CDP 直拍 + 3 张应用端点曝光。其中：</p>
    <ul style="margin:0;padding-left:22px">
      <li><code>direct/01-residue-680.png</code>（SHA <code class="hash">9916a85b…</code>）残留最强（ROI MAD 34.67，61.6% 像素差≥10），但曝光钟窗为 local 700.01–916.61ms，属更强的中后段佐证，见下方附录。</li>
      <li><code>direct/02-residue-800.png</code> 是时钟上最贴近旧画面淡尽区间、且残留经放大与差值图确证可见的<b>末期</b>镜头，选作对照第一张。</li>
      <li><code>direct/03-residue-930.png</code> 虽按「local≥930」阈值触发并以此命名，但 CDP 抓取延迟使实际画面已落入换场结束后的净场——它与应用 after 曝光<b>字节完全相同</b>（SHA <code class="hash">271691fa…</code>）。故它是净场而非残留，未被选入对照对；这也正是所有时点必须留区间、所有图片必须逐张核验的原因。</li>
      <li><code>direct/04-clean-final-after-done.png</code> 状态明确为 done、无活动 VT 动画，且 ROI 与三条独立净场路径像素一致，选作对照第二张。</li>
    </ul>
  </div>

  <details>
    <summary>附录：更强残留佐证 D01（中后段，曝光钟窗 local 700.01–916.61ms）</summary>
    <figure style="margin-top:14px">${d01Roi}<figcaption>D01 舞台 ROI 2×：旧展墙九宫格残影浓度高于 D02；客观 MAD 34.67。该图用于主报告的离场曲线与残留过程佐证，不替代送刊对中更贴近末期的 D02。</figcaption></figure>
  </details>

  <h2>六、来源与复现</h2>
  <ul class="anchors">
    <li>证据目录：<code>audit/evidence/</code>（<code>workspace.json</code> 为两份报单的完整帧/事件/图片索引；<code>run-manifest.json</code> 为驱动运行与全部直拍时钟记录；<code>analysis.json</code>、<code>image-verify.json</code> 为分析产物）。</li>
    <li>证据包清单：<code>audit/evidence/clean-field/MANIFEST.json</code>（含两张所选图片的完整 SHA-256、时钟窗与全部核验指标）。</li>
    <li>复现：在 /workspace 下运行 <code>node audit/drive-audit.mjs</code> 重新驱动仓库自带 server + CDP harness 采集，再运行 <code>node audit/analyze-audit.mjs</code> 与 <code>node audit/image-verify.mjs</code> 复核。</li>
    <li>环境局限：容器无 CJK 字体，界面中文在截图中呈 tofu 方框，不影响舞台图稿/网格像素与透明度数据；CDP 截图与 HTTP 曝光均有数十至数百毫秒窗口，计时随机器负载变化（应用 README 亦有声明）。</li>
  </ul>

  <footer>
    本对照页由核查脚本从真实证据自动生成图文数据，两张送刊照片为原始 Chromium 实拍的字节副本（哈希见上）。
    配套主报告：<code>audit/离场核查报告.md</code>。所有区间均为两次离散观察之间的区间删失结果，未对截断换场做名义时长外推。
  </footer>
</div>
</body>
</html>`;

await writeFile(join(AUDIT, '净场对照.html'), html);
console.log('净场对照.html written', Buffer.byteLength(html), 'bytes');
