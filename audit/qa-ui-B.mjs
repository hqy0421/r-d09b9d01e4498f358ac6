// 场景 B（截断）真实 UI 面板佐证：播种同一 workspace，点 B 报单，读指标卡 DOM，
// 截指标卡与 f26（最后一个仍有旧层读数的 play 帧）时线。
import { startServer } from '/workspace/local/server.mjs';
import { launchChromium } from '/workspace/local/browser.mjs';
import { readFile, writeFile } from 'node:fs/promises';

const ROOT = '/workspace';
const RUNTIME = '/home/node/.cache/audit-ledger/runtime';
const EVID = '/workspace/audit/evidence';
const workspaceRaw = await readFile(EVID + '/workspace.json', 'utf8');
const B_ID = '00caf4b4-1bd5-4736-8d35-e14fcbe0cc13';

const server = await startServer({ site: ROOT, runtime: RUNTIME });
const browser = await launchChromium({ runtime: '/home/node/.cache/audit-ui-b', headless: true, width: 1300, height: 900 });
try {
  await browser.navigate(server.origin);
  await new Promise(r => setTimeout(r, 800));
  await browser.page.evaluate(`localStorage.setItem('view-transition-ledger/session-v1', ${JSON.stringify(workspaceRaw)}); 'ok'`);
  await browser.navigate(server.origin);
  await new Promise(r => setTimeout(r, 1200));
  await browser.page.evaluate(`document.querySelector('#run-history [data-take="${B_ID}"]').click(); true`);
  await new Promise(r => setTimeout(r, 600));

  const metrics = await browser.page.evaluate(`(() => {
    const out = [];
    document.querySelectorAll('#review-summary .review-metrics dt').forEach((dt) => {
      const dd = dt.nextElementSibling;
      out.push({ label: dt.textContent.trim(), value: dd ? dd.textContent.trim() : null });
    });
    return { title: document.querySelector('#review-title')?.textContent, metrics: out };
  })()`);
  console.log('REVIEW B DOM:', JSON.stringify(metrics, null, 2));

  await browser.page.evaluate(`document.querySelector('#review-summary').scrollIntoView({block:'start'}); true`);
  await new Promise(r => setTimeout(r, 500));
  const shotMetrics = await browser.page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(EVID + '/ui-review-B-metrics.png', Buffer.from(shotMetrics.data, 'base64'));

  const fact26 = await browser.page.evaluate(`(() => {
    const sel = document.querySelector('#frame-select');
    sel.value = '26';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return { fact: document.querySelector('#frame-fact')?.textContent || '', selector: sel.selectedOptions[0]?.textContent || '' };
  })()`);
  console.log('B f26:', JSON.stringify(fact26));
  await new Promise(r => setTimeout(r, 400));
  await browser.page.evaluate(`document.querySelector('.timeline').scrollIntoView({block:'center'}); true`);
  await new Promise(r => setTimeout(r, 500));
  const shotGraph = await browser.page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(EVID + '/ui-review-B-timeline-f26.png', Buffer.from(shotGraph.data, 'base64'));
  console.log('B UI shots written');
} finally {
  await browser.close().catch(e => console.error('close', e.message));
  await server.close().catch(e => console.error('server close', e.message));
}
