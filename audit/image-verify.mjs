// 净场对照像素核验：
// - 裁切 #proof-viewport 舞台 ROI（layout.viewBox: 70,345.84,1160x459）
// - 生成候选图的 ROI 放大图、与净场基准 direct04 的差值增强图
// - 输出 ROI 灰度 MAD / 超阈像素占比等客观指标到 image-verify.json
// 所有派生产物明确标注为核验用，不替代原始实拍。

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire('/opt/pulsewatch-node/');
const sharp = require('/opt/pulsewatch-node/node_modules/sharp');

const EVID = '/workspace/audit/evidence';
const ROI_DIR = join(EVID, 'roi');
await mkdir(ROI_DIR, { recursive: true });

// 来自 workspace.json 中 take A 三张图共同的 layout.viewBox（整数化裁切框）
const ROI = { left: 70, top: 346, width: 1160, height: 459 };

const files = {
  'A-before-wall': join(EVID, 'media/771c4667230ceeec07e245379338822081b4b77605061ac75ca6926a1cac2ceb.png'),
  'A-middle-app': join(EVID, 'media/561fe702cf1dc1fc48f882b159f4d83c8e6274aec8b382bc70c12fcf977bbd79.png'),
  'A-after-app': join(EVID, 'media/271691fa842abbcb5b67982efad4ca530e4a1605f4e48812c0b853cc6b558251.png'),
  'D01-res680': join(EVID, 'direct/01-residue-680.png'),
  'D02-res800': join(EVID, 'direct/02-residue-800.png'),
  'D03-res930': join(EVID, 'direct/03-residue-930.png'),
  'D04-clean': join(EVID, 'direct/04-clean-final-after-done.png'),
  'B-before-index': join(EVID, 'media/62132917f0689dc6ee46fedf6e33918d6414785448dfb4dfb68662087791787e.png'),
  'B-after-wall': join(EVID, 'media/3c470c6506b278f6d5a8f761fbd3586124f6a6ae7295d06c45b9c902edb6c99d.png'),
  'D05-cut-skip': join(EVID, 'direct/05-cut-at-skip.png'),
  'D06-cut-final': join(EVID, 'direct/06-cut-final.png')
};

async function roiGray(name) {
  const img = sharp(files[name]).extract(ROI).greyscale();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const png = await sharp(files[name]).extract(ROI).png().toBuffer();
  await writeFile(join(ROI_DIR, name + '-roi.png'), png);
  const big = await sharp(png).resize({ width: 2320 }).png().toBuffer();
  await writeFile(join(ROI_DIR, name + '-roi-2x.png'), big);
  return { data, width: info.width, height: info.height };
}

const rois = {};
for (const name of Object.keys(files)) {
  rois[name] = await roiGray(name);
  const d = rois[name].data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 1) sum += d[i];
  rois[name].mean = sum / d.length;
}

function diffStats(aName, bName) {
  const a = rois[aName].data;
  const b = rois[bName].data;
  const n = a.length;
  let sumAbs = 0;
  let sumSq = 0;
  let max = 0;
  const over = [0, 5, 10, 20, 40];
  const counts = over.map(() => 0);
  const diff = Buffer.alloc(n);
  for (let i = 0; i < n; i += 1) {
    const delta = Math.abs(a[i] - b[i]);
    sumAbs += delta;
    sumSq += delta * delta;
    if (delta > max) max = delta;
    for (let k = 0; k < over.length; k += 1) if (delta >= over[k]) counts[k] += 1;
    diff[i] = delta;
  }
  return {
    a: aName, b: bName,
    mad: Math.round((sumAbs / n) * 1000) / 1000,
    rmse: Math.round(Math.sqrt(sumSq / n) * 1000) / 1000,
    max,
    pctGe: Object.fromEntries(over.map((t, k) => [t, Math.round((counts[k] / n) * 10000) / 100])),
    diff
  };
}

const pairs = [
  ['D01-res680', 'D04-clean'],
  ['D02-res800', 'D04-clean'],
  ['D03-res930', 'D04-clean'],
  ['A-middle-app', 'D04-clean'],
  ['A-after-app', 'D04-clean'],
  ['D04-clean', 'B-before-index'],
  ['D01-res680', 'A-before-wall'],
  ['D02-res800', 'A-before-wall'],
  ['D05-cut-skip', 'B-after-wall'],
  ['D06-cut-final', 'B-after-wall'],
  ['B-before-index', 'D04-clean']
];

const results = [];
for (const [a, b] of pairs) {
  const r = diffStats(a, b);
  const { diff, ...stats } = r;
  results.push(stats);
  console.log('DIFF', a.padEnd(16), 'vs', b.padEnd(16), 'MAD', String(stats.mad).padStart(7), 'RMSE', String(stats.rmse).padStart(7), 'max', String(stats.max).padStart(3), 'pct>=10', stats.pctGe[10] + '%', 'pct>=20', stats.pctGe[20] + '%');
  // 差值增强图：delta*6 截断到 255
  const amp = Buffer.alloc(diff.length);
  for (let i = 0; i < diff.length; i += 1) amp[i] = Math.min(255, diff[i] * 6);
  const mapPng = await sharp(amp, { raw: { width: ROI.width, height: ROI.height, channels: 1 } })
    .png().toBuffer();
  await writeFile(join(ROI_DIR, 'diff-' + a + '-vs-' + b + '-amp6.png'), mapPng);
}

// 候选净场对照三联：D02 ROI（实拍） | D04 ROI（实拍） | D02-D04 增强差值
async function pairStrip(residueName, outFile) {
  const r = results.find(x => x.a === residueName && x.b === 'D04-clean');
  const diff = diffStats(residueName, 'D04-clean').diff;
  const amp = Buffer.alloc(diff.length);
  for (let i = 0; i < diff.length; i += 1) amp[i] = Math.min(255, diff[i] * 6);
  const diffPng = await sharp(amp, { raw: { width: ROI.width, height: ROI.height, channels: 1 } }).png().toBuffer();
  const tiles = [
    { input: await sharp(files[residueName]).extract(ROI).png().toBuffer(), label: 'RESIDUE ' + residueName + ' (raw crop)' },
    { input: await sharp(files['D04-clean']).extract(ROI).png().toBuffer(), label: 'CLEAN D04 (raw crop)' },
    { input: diffPng, label: 'DIFF x6 vs clean (derived, not a photo)' }
  ];
  const band = 40;
  const labeled = [];
  for (const t of tiles) {
    const svg = `<svg width="${ROI.width}" height="${band}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#142f34"/><text x="12" y="27" font-family="sans-serif" font-size="22" fill="#fcf8e9">${t.label}</text></svg>`;
    labeled.push(await sharp({ create: { width: ROI.width, height: ROI.height + band, channels: 3, background: '#e8e4d5' } })
      .composite([{ input: Buffer.from(svg), top: 0, left: 0 }, { input: t.input, top: band, left: 0 }])
      .png().toBuffer());
  }
  const strip = await sharp({ create: { width: ROI.width * 3, height: ROI.height + band, channels: 3, background: '#cfd6c8' } })
    .composite(labeled.map((input, i) => ({ input, top: 0, left: i * ROI.width })))
    .png().toBuffer();
  await writeFile(outFile, strip);
  console.log('strip written', outFile);
}

await pairStrip('D02-res800', join(EVID, 'roi', 'clean-field-candidate-D02-D04.png'));
await pairStrip('D01-res680', join(EVID, 'roi', 'clean-field-candidate-D01-D04.png'));

await writeFile(join('/workspace/audit', 'image-verify.json'), JSON.stringify({
  roi: ROI,
  generatedAt: new Date().toISOString(),
  roiMeans: Object.fromEntries(Object.entries(rois).map(([k, v]) => [k, Math.round(v.mean * 1000) / 1000])),
  pairDiffs: results
}, null, 2));
console.log('image-verify.json written');
