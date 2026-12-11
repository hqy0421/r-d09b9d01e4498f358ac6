// 导出两份报单的逐帧证据 CSV：报单时钟 at、帧间隔、四层计算不透明度、
// 两个旧层动画的精确 localTime（来自同一 rAF tick 的 getAnimations 采样）。
import { readFile, writeFile } from 'node:fs/promises';

const EVID = '/workspace/audit/evidence';
const w = JSON.parse(await readFile(join(EVID, 'workspace.json'), 'utf8'));
import { join } from 'node:path';

const header = [
  'takeId', 'direction', 'recipe', 'frameIndex', 'phase', 'atMs', 'gapMs',
  'oldStageOpacity', 'newStageOpacity', 'oldArtOpacity', 'newArtOpacity',
  'oldStageLocalTimeMs', 'oldArtLocalTimeMs'
].join(',');

const rows = [header];
for (const take of w.takes) {
  for (const f of take.frames) {
    const anim = needle => (f.animations || []).find(a => a.pseudo && a.pseudo.includes(needle));
    const os = anim('old(folio-stage)');
    const oa = anim('old(folio-art)');
    const cell = v => (v === null || v === undefined ? '' : v);
    rows.push([
      take.id,
      take.direction.from + '->' + take.direction.to,
      take.context?.recipe || '',
      f.index, f.phase, f.at, f.gap ?? '',
      cell(f.layers?.['folio-stage']?.old?.opacity),
      cell(f.layers?.['folio-stage']?.new?.opacity),
      cell(f.layers?.['folio-art']?.old?.opacity),
      cell(f.layers?.['folio-art']?.new?.opacity),
      os ? os.localTime : '',
      oa ? oa.localTime : ''
    ].join(','));
  }
}
await writeFile('/workspace/audit/frame-evidence.csv', rows.join('\n') + '\n');
console.log('frame-evidence.csv rows:', rows.length - 1);
