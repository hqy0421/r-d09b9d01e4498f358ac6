// 生成 /workspace/audit/artifact-manifest.json：遍历 audit 目录，
// 记录每个交付/证据文件的相对路径、字节数与 SHA-256（清单自身除外）。
import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = '/workspace/audit';
const OUT = join(ROOT, 'artifact-manifest.json');

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...await walk(full));
    } else if (full !== OUT) {
      out.push(full);
    }
  }
  return out;
}

const files = await walk(ROOT);
const records = [];
for (const full of files.sort()) {
  const buf = await readFile(full);
  const st = await stat(full);
  records.push({
    path: relative(ROOT, full),
    bytes: st.size,
    sha256: createHash('sha256').update(buf).digest('hex')
  });
}

const manifest = {
  title: '离场核查交付物清单',
  generatedAt: new Date().toISOString(),
  root: ROOT,
  note: 'artifact-manifest.json 为生成器输出，不列入自身哈希；所有证据 PNG 均为真实 Chromium CDP 抓取或应用保存的原始文件，分析衍生产物可由同目录脚本重算。',
  fileCount: records.length,
  totalBytes: records.reduce((a, r) => a + r.bytes, 0),
  keyDeliverables: [
    '离场核查报告.md',
    '净场对照.html',
    'frame-evidence.csv',
    'analysis.json',
    'image-verify.json',
    'evidence/clean-field/MANIFEST.json',
    'evidence/clean-field/clean-field-01-late-residue-D02.png',
    'evidence/clean-field/clean-field-02-clean-D04.png',
    'evidence/workspace.json',
    'evidence/run-manifest.json'
  ],
  files: records
};
await writeFile(OUT, JSON.stringify(manifest, null, 2) + '\n');
console.log('artifact-manifest.json written:', records.length, 'files,', manifest.totalBytes, 'bytes total');
