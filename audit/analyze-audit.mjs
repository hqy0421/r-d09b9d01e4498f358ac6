// 离场核查分析器：
// 1) 用仓库自带的 analysis/motion.js 复算工作台「旧画面寿命 / 旧图稿寿命」读数；
// 2) 从真实帧采样计算两层「真正离场」的区间（两次观察之间，区间删失）；
// 3) 用 sharp 对全部真实实拍做客观像素比对，核验净场对照候选；
// 4) 输出 analysis.json 与带标签的接触印样。
// 只读证据，不修改任何原始截图。

import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { motionSummary, frameRows } from '../analysis/motion.js';

const require = createRequire('/opt/pulsewatch-node/');
const sharp = require('/opt/pulsewatch-node/node_modules/sharp');

const EVID = '/workspace/audit/evidence';
const OUT = '/workspace/audit';

const workspace = JSON.parse(await readFile(join(EVID, 'workspace.json'), 'utf8'));
const manifest = JSON.parse(await readFile(join(EVID, 'run-manifest.json'), 'utf8'));

const byDirection = {};
for (const take of workspace.takes) {
  byDirection[take.direction.from + '->' + take.direction.to] = take;
}
const full = byDirection['wall->index'];   // 场景 A：叠印完整
const cut = byDirection['index->wall'];   // 场景 B：叠印截断

function round3(v) { return Math.round(v * 1000) / 1000; }

// ---------- 1) 复算工作台寿命读数 ----------
function ledgerReadings(take) {
  const summary = motionSummary(take, 45); // wash frameBudget=45
  return {
    recipe: take.context.recipe,
    events: take.events,
    playFrames: (take.frames || []).filter(f => f.phase === 'play').length,
    allFrames: take.frames.length,
    motionDuration: summary.duration,
    oldStageLifetime: summary.oldStage && {
      start: summary.oldStage.start, end: summary.oldStage.end,
      duration: summary.oldStage.duration, peak: summary.oldStage.peak, samples: summary.oldStage.samples
    },
    oldArtLifetime: summary.oldArt && {
      start: summary.oldArt.start, end: summary.oldArt.end,
      duration: summary.oldArt.duration, peak: summary.oldArt.peak, samples: summary.oldArt.samples
    },
    newStageLifetime: summary.newStage && { duration: summary.newStage.duration, samples: summary.newStage.samples },
    newArtLifetime: summary.newArt && { duration: summary.newArt.duration, samples: summary.newArt.samples }
  };
}

// ---------- 2) 真实离场区间 ----------
// 对指定旧层，按帧列出不透明度序列；找「末次读到非零」与「首次读到 0」的相邻观察。
// 离场时刻落在 (lastPositive.at, firstZero.at]；报告时给出闭合观察范围 [a, b]。
function exitBracket(take, layerName, label) {
  const rows = frameRows(take); // 优先 play 帧
  const series = rows.map(r => ({
    index: r.index,
    at: r.at,
    phase: r.phase,
    opacity: layerName === 'folio-stage' ? r.oldPage : r.oldArt
  }));
  const withValue = series.filter(s => Number.isFinite(s.opacity));
  const positive = withValue.filter(s => s.opacity > 0);
  const zeros = withValue.filter(s => s.opacity === 0);

  // 时间序上第一个 0 之前必须出现过正值（确认是「淡尽」而非从未采到）
  let crossing = null;
  for (let i = 1; i < withValue.length; i += 1) {
    const prev = withValue[i - 1];
    const cur = withValue[i];
    if (prev.opacity > 0 && cur.opacity === 0) {
      crossing = { lastPositive: prev, firstZero: cur };
      break;
    }
  }
  // 若序列里没有相邻跳零（例如截断后层条目消失），用最后一个正值 + 之后首个缺失/零观察
  let disappearance = null;
  if (!crossing) {
    const lastPos = positive.at(-1) || null;
    if (lastPos) {
      const after = withValue.filter(s => s.at > lastPos.at);
      const firstGone = after.find(s => s.opacity === 0) || null;
      const lastFrame = rows.at(-1) || null;
      disappearance = {
        lastPositive: lastPos,
        firstZeroAfter: firstGone,
        lastObservedFrame: lastFrame ? { index: lastFrame.index, at: lastFrame.at } : null,
        note: firstGone ? '相邻采样中由正变零' : '之后该层不再有透明度读数（伪层移除或动画被截断）'
      };
    }
  }

  // 覆盖判据：新层接近完全不透明的最早帧（被新层盖住）
  const newKey = layerName === 'folio-stage' ? 'nextPage' : 'nextArt';
  const coverFrames = rows.filter(r => Number.isFinite(r[newKey]) && r[newKey] >= 0.999);
  const firstCover = coverFrames[0] || null;

  // 动画 localTime 映射（用于把外部实拍挂到同一动画钟）
  const animMap = (take.frames || [])
    .filter(f => f.phase === 'play')
    .map(f => {
      const anim = (f.animations || []).find(a => a.pseudo && a.pseudo.includes('old(' + layerName + ')'));
      return anim && typeof anim.localTime === 'number'
        ? { frameIndex: f.index, at: f.at, localTime: anim.localTime, name: anim.name }
        : null;
    })
    .filter(Boolean);
  // 线性拟合 at = k*localTime + b（同帧采样，k≈1）
  let clockFit = null;
  if (animMap.length >= 2) {
    const n = animMap.length;
    const sx = animMap.reduce((a, p) => a + p.localTime, 0);
    const sy = animMap.reduce((a, p) => a + p.at, 0);
    const sxx = animMap.reduce((a, p) => a + p.localTime * p.localTime, 0);
    const sxy = animMap.reduce((a, p) => a + p.localTime * p.at, 0);
    const k = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    const b = (sy - k * sx) / n;
    clockFit = { k: round3(k), b: round3(b), points: n };
  }

  return {
    layer: layerName, label,
    sampleCount: withValue.length,
    firstObserved: withValue[0] ? { index: withValue[0].index, at: withValue[0].at, opacity: withValue[0].opacity } : null,
    lastObserved: withValue.at(-1) ? { index: withValue.at(-1).index, at: withValue.at(-1).at, opacity: withValue.at(-1).opacity } : null,
    peakOpacity: positive.length ? Math.max(...positive.map(s => s.opacity)) : null,
    crossing,
    disappearance,
    coveredByNewAt: firstCover ? { index: firstCover.index, at: firstCover.at, newOpacity: firstCover[newKey] } : null,
    clockFit,
    series: withValue.map(s => ({ index: s.index, at: s.at, o: s.opacity }))
  };
}

const readingsFull = ledgerReadings(full);
const readingsCut = ledgerReadings(cut);
const bracketFullArt = exitBracket(full, 'folio-art', '旧图稿');
const bracketFullPage = exitBracket(full, 'folio-stage', '整张旧画面');
const bracketCutArt = exitBracket(cut, 'folio-art', '旧图稿');
const bracketCutPage = exitBracket(cut, 'folio-stage', '整张旧画面');

// ---------- 3) 截图客观比对 ----------
async function imageFingerprint(file) {
  const buffer = await readFile(file);
  const hash = createHash('sha256').update(buffer).digest('hex');
  const meta = await sharp(buffer).metadata();
  const stats = await sharp(buffer).stats();
  const gray = await sharp(buffer).greyscale().resize(320, 222, { fit: 'fill' }).raw().toBuffer();
  return {
    file, hash, bytes: buffer.length, width: meta.width, height: meta.height,
    grayMean: round3(stats.channels[0].mean),
    grayStdev: round3(stats.channels[0].stdev),
    gray
  };
}

function mad(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

const candidates = [
  ['A-before(app)', join(EVID, 'media', full.images.before.media.digest + '.png')],
  ['A-middle(app)', join(EVID, 'media', full.images.middle.media.digest + '.png')],
  ['A-after(app)', join(EVID, 'media', full.images.after.media.digest + '.png')],
  ['A-direct-01-res680', join(EVID, 'direct', '01-residue-680.png')],
  ['A-direct-02-res800', join(EVID, 'direct', '02-residue-800.png')],
  ['A-direct-03-res930', join(EVID, 'direct', '03-residue-930.png')],
  ['A-direct-04-cleanDone', join(EVID, 'direct', '04-clean-final-after-done.png')],
  ['B-before(app)', join(EVID, 'media', cut.images.before.media.digest + '.png')],
  ['B-after(app)', join(EVID, 'media', cut.images.after.media.digest + '.png')],
  ['B-direct-05-skip', join(EVID, 'direct', '05-cut-at-skip.png')],
  ['B-direct-06-final', join(EVID, 'direct', '06-cut-final.png')]
];

const fps = [];
for (const [name, file] of candidates) {
  try {
    const fp = await imageFingerprint(file);
    fps.push({ name, ...fp });
    console.log('IMG', name, fp.hash.slice(0, 12), fp.bytes, fp.width + 'x' + fp.height, 'mean', fp.grayMean, 'std', fp.grayStdev);
  } catch (error) {
    console.log('IMG', name, 'MISSING', file, error.message);
  }
}

// 两两灰度平均绝对差（0-255），用于聚类
const diffs = {};
for (let i = 0; i < fps.length; i += 1) {
  for (let j = i + 1; j < fps.length; j += 1) {
    const d = round3(mad(fps[i].gray, fps[j].gray));
    diffs[fps[i].name + ' ~ ' + fps[j].name] = d;
  }
}
// 关键对照
const keyPairs = [
  ['A-direct-01-res680', 'A-after(app)'],
  ['A-direct-02-res800', 'A-after(app)'],
  ['A-middle(app)', 'A-after(app)'],
  ['A-direct-03-res930', 'A-after(app)'],
  ['A-direct-04-cleanDone', 'A-after(app)'],
  ['A-direct-01-res680', 'A-before(app)'],
  ['A-direct-02-res800', 'A-before(app)'],
  ['A-middle(app)', 'A-before(app)'],
  ['B-direct-05-skip', 'B-after(app)'],
  ['B-direct-06-final', 'B-after(app)'],
  ['B-before(app)', 'B-after(app)']
];
const diffBetween = (a, b) => diffs[a + ' ~ ' + b] ?? diffs[b + ' ~ ' + a] ?? null;
const keyDiffs = Object.fromEntries(keyPairs.map(([a, b]) => [a + ' ~ ' + b, diffBetween(a, b)]));
console.log('\nKEY DIFFS (gray MAD 0-255):');
for (const [k, v] of Object.entries(keyDiffs)) console.log(' ', v, k);

// ---------- 4) 生成带标签接触印样（A 组候选，2 列） ----------
async function contactSheet(items, outFile, columns = 2, thumbWidth = 620) {
  const tiles = [];
  const labelBand = 34;
  for (const item of items) {
    const srcMeta = await sharp(item.file).metadata();
    const thumbHeight = Math.round(srcMeta.height * thumbWidth / srcMeta.width);
    const thumb = await sharp(item.file).resize({ width: thumbWidth }).png().toBuffer();
    const svg = `<svg width="${thumbWidth}" height="${labelBand}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#142f34"/>
      <text x="10" y="23" font-family="sans-serif" font-size="18" fill="#fcf8e9">${item.label}</text>
    </svg>`;
    const labeled = await sharp({ create: { width: thumbWidth, height: thumbHeight + labelBand, channels: 3, background: '#e8e4d5' } })
      .composite([{ input: Buffer.from(svg), top: 0, left: 0 }, { input: thumb, top: labelBand, left: 0 }])
      .png().toBuffer();
    tiles.push({ input: labeled, width: thumbWidth, height: thumbHeight + labelBand });
  }
  const rows = [];
  for (let i = 0; i < tiles.length; i += columns) {
    const rowTiles = tiles.slice(i, i + columns);
    const rowHeight = Math.max(...rowTiles.map(t => t.height));
    const rowWidth = columns * thumbWidth;
    const composites = [];
    rowTiles.forEach((t, col) => composites.push({ input: t.input, top: 0, left: col * thumbWidth }));
    rows.push(await sharp({ create: { width: rowWidth, height: rowHeight, channels: 3, background: '#cfd6c8' } })
      .composite(composites).png().toBuffer());
  }
  const totalHeight = rows.reduce((a, b) => a + 0, 0); // buffers unknown dims; build vertically via composite
  // 纵向拼接
  const rowMetas = await Promise.all(rows.map(r => sharp(r).metadata()));
  const H = rowMetas.reduce((a, m) => a + m.height, 0);
  const W = columns * thumbWidth;
  const stack = await sharp({ create: { width: W, height: H, channels: 3, background: '#cfd6c8' } })
    .composite(rows.map((r, i) => ({ input: r, top: rowMetas.slice(0, i).reduce((a, m) => a + m.height, 0), left: 0 })))
    .png().toBuffer();
  await writeFile(outFile, stack);
  console.log('contact sheet written', outFile, W + 'x' + H);
}

const sheetAItems = [
  { label: 'A before (app) wall', file: join(EVID, 'media', full.images.before.media.digest + '.png') },
  { label: 'A middle (app) 786-1025ms', file: join(EVID, 'media', full.images.middle.media.digest + '.png') },
  { label: 'A after (app) 1489-1554ms', file: join(EVID, 'media', full.images.after.media.digest + '.png') },
  { label: 'A direct01 residue ~700-916', file: join(EVID, 'direct', '01-residue-680.png') },
  { label: 'A direct02 residue ~933-1100', file: join(EVID, 'direct', '02-residue-800.png') },
  { label: 'A direct03 = after digest', file: join(EVID, 'direct', '03-residue-930.png') },
  { label: 'A direct04 clean done', file: join(EVID, 'direct', '04-clean-final-after-done.png') }
];
await contactSheet(sheetAItems, join(OUT, 'evidence', 'contact-A.png'), 2, 620);

const sheetBItems = [
  { label: 'B before (app) index', file: join(EVID, 'media', cut.images.before.media.digest + '.png') },
  { label: 'B direct05 cut-at-skip = after', file: join(EVID, 'direct', '05-cut-at-skip.png') },
  { label: 'B after (app)', file: join(EVID, 'media', cut.images.after.media.digest + '.png') },
  { label: 'B direct06 final', file: join(EVID, 'direct', '06-cut-final.png') }
];
await contactSheet(sheetBItems, join(OUT, 'evidence', 'contact-B.png'), 2, 620);

// ---------- 5) 汇总写出 ----------
const analysis = {
  generatedAt: new Date().toISOString(),
  environment: { browser: manifest.browser?.product, userAgent: manifest.browser?.userAgent },
  takes: {
    full: { id: full.id, created: full.created, direction: full.direction, context: full.context, result: full.result, readings: readingsFull, brackets: { art: bracketFullArt, page: bracketFullPage }, images: full.images },
    cut: { id: cut.id, created: cut.created, direction: cut.direction, context: cut.context, result: cut.result, readings: readingsCut, brackets: { art: bracketCutArt, page: bracketCutPage }, images: cut.images }
  },
  imageMetrics: fps.map(({ gray, ...rest }) => rest),
  keyDiffs
};
await writeFile(join(OUT, 'analysis.json'), JSON.stringify(analysis, null, 2));
console.log('\nanalysis.json written');

// 控制台打印关键帧序列（A）
function printSeries(title, bracket) {
  console.log('\n=== ' + title + ' ===');
  console.log('first', JSON.stringify(bracket.firstObserved), 'last', JSON.stringify(bracket.lastObserved));
  console.log('crossing', JSON.stringify(bracket.crossing));
  console.log('disappearance', JSON.stringify(bracket.disappearance));
  console.log('coveredByNewAt', JSON.stringify(bracket.coveredByNewAt));
  console.log('clockFit', JSON.stringify(bracket.clockFit));
  for (const s of bracket.series) {
    console.log('  f' + String(s.index).padStart(3), 'at=' + String(s.at).padStart(7), 'o=' + s.o);
  }
}
printSeries('A 旧图稿 folio-art/old', bracketFullArt);
printSeries('A 旧画面 folio-stage/old', bracketFullPage);
printSeries('B 旧图稿 (cut)', bracketCutArt);
printSeries('B 旧画面 (cut)', bracketCutPage);
