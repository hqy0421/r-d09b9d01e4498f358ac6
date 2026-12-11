// 用证据 workspace.json 重新播种真实工作台 localStorage，加载仓库自带 app，
// 切到场景 A 报单，读取审片指标卡的真实 DOM 文本，并截取指标卡/时线真实 UI。
import { startServer } from '/workspace/local/server.mjs';
import { launchChromium } from '/workspace/local/browser.mjs';
import { readFile, writeFile } from 'node:fs/promises';

const ROOT = '/workspace';
const RUNTIME = '/home/node/.cache/audit-ledger/runtime';
const EVID = '/workspace/audit/evidence';
const workspaceRaw = await readFile(EVID + '/workspace.json', 'utf8');
const A_ID = '6e590e72-53e6-43fe-bb0d-13697a91aadb';

const server = await startServer({ site: ROOT, runtime: RUNTIME });
const browser = await launchChromium({ runtime: '/home/node/.cache/audit-ui', headless: true, width: 1300, height: 900 });
try {
  await browser.navigate(server.origin);
  await new Promise(r => setTimeout(r, 800));
  // 播种驱动运行导出的完整工作台存储
  const seedExpr = `localStorage.setItem('view-transition-ledger/session-v1', ${JSON.stringify(workspaceRaw)}); 'seeded ' + JSON.parse(localStorage.getItem('view-transition-ledger/session-v1')).takes.length + ' takes'`;
  const seedResult = await browser.page.evaluate(seedExpr);
  console.log('seed', seedResult);
  await browser.navigate(server.origin);
  await new Promise(r => setTimeout(r, 1200));
  const histCount = await browser.page.evaluate(`document.querySelectorAll('#run-history [data-take]').length`);
  console.log('history entries', histCount);

  // 选中场景 A（完整叠印）
  await browser.page.evaluate(`document.querySelector('#run-history [data-take="${A_ID}"]').click(); true`);
  await new Promise(r => setTimeout(r, 600));

  const metrics = await browser.page.evaluate(`(() => {
    const out = [];
    document.querySelectorAll('#review-summary .review-metrics dt').forEach((dt, i) => {
      const dd = dt.nextElementSibling;
      out.push({ label: dt.textContent.trim(), value: dd ? dd.textContent.trim() : null });
    });
    return {
      title: document.querySelector('#review-title')?.textContent,
      metrics: out,
      graphSize: (() => { const c = document.querySelector('#timeline-graph'); return c ? { w: c.width, h: c.height, cssW: c.clientWidth, cssH: c.clientHeight } : null; })()
    };
  })()`);
  console.log('REVIEW A DOM:', JSON.stringify(metrics, null, 2));

  // 滚动到指标卡并截图
  await browser.page.evaluate(`document.querySelector('#review-summary').scrollIntoView({block:'start'}); true`);
  await new Promise(r => setTimeout(r, 500));
  const shotMetrics = await browser.page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(EVID + '/ui-review-A-metrics.png', Buffer.from(shotMetrics.data, 'base64'));

  // 选中 f46（旧图稿已 0、旧画面 0.427）读取帧事实并截时线
  const fact46 = await browser.page.evaluate(`(() => {
    const sel = document.querySelector('#frame-select');
    sel.value = '46';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return document.querySelector('#frame-fact')?.textContent || '';
  })()`);
  console.log('FRAME FACT f46:', fact46);
  await new Promise(r => setTimeout(r, 400));
  await browser.page.evaluate(`document.querySelector('.timeline').scrollIntoView({block:'center'}); true`);
  await new Promise(r => setTimeout(r, 500));
  const shotGraph46 = await browser.page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(EVID + '/ui-review-A-timeline-f46.png', Buffer.from(shotGraph46.data, 'base64'));

  // 选中 f75（旧画面读到 0）
  const fact75 = await browser.page.evaluate(`(() => {
    const sel = document.querySelector('#frame-select');
    sel.value = '75';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return document.querySelector('#frame-fact')?.textContent || '';
  })()`);
  console.log('FRAME FACT f75:', fact75);
  await new Promise(r => setTimeout(r, 400));
  const shotGraph75 = await browser.page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile(EVID + '/ui-review-A-timeline-f75.png', Buffer.from(shotGraph75.data, 'base64'));

  // 全页截图留档
  const h = await browser.page.evaluate(`document.documentElement.scrollHeight`);
  const full = await browser.page.send('Page.captureScreenshot', {
    format: 'png', fromSurface: true, captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: 1300, height: Math.min(h, 12000), scale: 1 }
  });
  await writeFile(EVID + '/ui-review-A-full.png', Buffer.from(full.data, 'base64'));
  console.log('UI shots written; page height', h);
} finally {
  await browser.close().catch(e => console.error('close', e.message));
  await server.close().catch(e => console.error('server close', e.message));
}
