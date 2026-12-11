// 离场核查驱动：用仓库自带的 server + CDP harness 驱动真实的 ViewTransitionLedger 工作台。
// 场景 A：叠印(wash) 完整换场 展墙 -> 目录，并在末期用 CDP 直接追加真实实拍。
// 场景 B：叠印(wash) 截断换场 目录 -> 展墙，在动画早期点击「结束动画」(skipTransition)。
// 所有数据均来自真实 Chromium 156 的渲染机会采样与 surface 截图，不构造任何读数。
// 注意：本仓库的 DevTools.evaluate 只接受表达式字符串，参数用 JSON 字面量内嵌。

import { mkdir, writeFile, copyFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { startServer } from '../local/server.mjs';
import { launchChromium } from '../local/browser.mjs';
import { pngDimensions } from '../local/cdp.mjs';

const ROOT = '/workspace';
const OUT = '/workspace/audit';
const EVID = join(OUT, 'evidence');
const RUNTIME = '/home/node/.cache/audit-ledger/runtime';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const log = (...args) => console.log('[driver]', new Date().toISOString().slice(11, 23), ...args);
const json = value => JSON.stringify(value);

const manifest = {
  startedAt: new Date().toISOString(),
  chromiumPath: process.env.CHROMIUM_PATH || '/usr/local/bin/solocoder-chromium',
  scenarios: [],
  directShots: [],
  folioFiles: []
};

async function waitFor(page, expression, timeoutMs = 20000, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      if (await page.evaluate(expression)) return true;
    } catch (error) {
      lastError = error;
    }
    await sleep(40);
  }
  throw new Error('Timed out waiting for ' + label + (lastError ? ' :: ' + lastError.message : ''));
}

const VT_STATE_JS = 'window.__audit.vtState()';

async function vtState(page) {
  return page.evaluate(VT_STATE_JS);
}

let shotSeq = 0;
async function directShot(page, label, extra = {}) {
  const before = await page.evaluate('({ p: performance.now(), vt: window.__audit.vtState() })');
  const response = await page.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  });
  const buffer = Buffer.from(response.data, 'base64');
  const after = await page.evaluate('({ p: performance.now(), vt: window.__audit.vtState() })');
  const dimensions = pngDimensions(buffer);
  const digest = createHash('sha256').update(buffer).digest('hex');
  shotSeq += 1;
  const seq = String(shotSeq).padStart(2, '0');
  const file = join(EVID, 'direct', seq + '-' + label + '.png');
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, buffer);
  const record = {
    seq, label, file,
    digest, bytes: buffer.length,
    width: dimensions.width, height: dimensions.height,
    capturedAt: new Date().toISOString(),
    pagePerfBefore: before.p,
    pagePerfAfter: after.p,
    oldStageLocalBefore: before.vt?.oldStage?.localTime ?? null,
    oldStageLocalAfter: after.vt?.oldStage?.localTime ?? null,
    oldArtAnimBefore: (before.vt?.anims || []).find(a => a.pseudo.includes('old(folio-art)')) || null,
    oldArtAnimAfter: (after.vt?.anims || []).find(a => a.pseudo.includes('old(folio-art)')) || null,
    statusBefore: before.vt?.status ?? null,
    statusAfter: after.vt?.status ?? null,
    ...extra
  };
  manifest.directShots.push(record);
  log('direct shot', label, digest.slice(0, 12), dimensions.width + 'x' + dimensions.height,
    'oldStage local', record.oldStageLocalBefore, '->', record.oldStageLocalAfter);
  return record;
}

const SETUP_AUDIT_JS = `(() => {
  window.__audit = { injectedAt: performance.now() };
  window.__audit.vtState = function () {
    const now = performance.now();
    const anims = document.getAnimations().map(function (animation) {
      const pseudo = (animation.effect && animation.effect.pseudoElement) || '';
      if (!pseudo.includes('view-transition')) return null;
      const timing = animation.effect.getComputedTiming();
      return {
        pseudo: pseudo,
        name: animation.animationName,
        localTime: typeof timing.localTime === 'number' ? Math.round(timing.localTime * 100) / 100 : null,
        duration: typeof timing.activeDuration === 'number' ? timing.activeDuration : null,
        state: animation.playState,
        startTime: animation.startTime
      };
    }).filter(Boolean);
    const oldStage = anims.find(a => a.pseudo.includes('view-transition-old(folio-stage)')) || null;
    const message = document.querySelector('#run-message');
    return {
      now: Math.round(now * 100) / 100,
      anims: anims,
      oldStage: oldStage,
      status: message ? message.dataset.status || null : null,
      message: message ? message.textContent || '' : ''
    };
  };
  return true;
})()`;

async function selectWash(page) {
  return page.evaluate(`(() => {
    const select = document.querySelector('#recipe');
    select.value = 'wash';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return {
      recipeValue: select.value,
      recipeNote: (document.querySelector('#recipe-note') || {}).textContent || '',
      sharedChecked: document.querySelector('#enable-shared').checked,
      plate: (document.querySelector('.plate-card[aria-pressed="true"]') || {}).dataset?.plate || null,
      currentView: (document.querySelector('#plate-grid') || {}).dataset?.view || null
    };
  })()`);
}

async function clickView(page, target) {
  return page.evaluate(`(() => {
    const view = ${json(target)};
    const button = document.querySelector('button[data-view-target="' + view + '"]');
    const clickPerf = performance.now();
    button.click();
    return { target: view, clickPerf: clickPerf, disabled: button.disabled };
  })()`);
}

async function waitRunDone(page, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    const state = await vtState(page);
    last = state;
    if (state.status === 'done') return { done: true, state };
    if (state.status === 'error') return { done: false, error: true, state };
    await sleep(16);
  }
  return { done: false, timeout: true, state: last };
}

async function exportFolio(page, takeId, filename) {
  await page.evaluate(`(() => {
    const id = ${json(takeId)};
    const entry = document.querySelector('[data-take="' + id + '"]');
    if (entry) entry.click();
    return true;
  })()`);
  await sleep(250);
  await page.evaluate(`(() => {
    window.__folioHtml = null;
    if (!window.__folioPatched) {
      window.__folioPatched = true;
      const originalClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (this.download && this.download.endsWith('.html')) {
          fetch(this.href).then(response => response.text()).then(html => {
            window.__folioHtml = html;
          });
          return;
        }
        return originalClick.call(this);
      };
    }
    document.querySelector('#print-sheet').click();
    return true;
  })()`);
  await waitFor(page, 'typeof window.__folioHtml === "string"', 12000, 'folio html');
  const html = await page.evaluate('window.__folioHtml');
  const file = join(EVID, filename);
  await writeFile(file, html);
  manifest.folioFiles.push({ filename, bytes: Buffer.byteLength(html), takeId });
  log('folio exported', filename, Buffer.byteLength(html), 'bytes');
  return file;
}

async function main() {
  await mkdir(EVID, { recursive: true });
  await mkdir(join(EVID, 'direct'), { recursive: true });
  await mkdir(join(EVID, 'clean-field'), { recursive: true });
  await mkdir(RUNTIME, { recursive: true });

  const browser = await launchChromium({ runtime: RUNTIME, headless: true, width: 1300, height: 900 });
  const page = browser.page;
  const server = await startServer({ site: ROOT, runtime: RUNTIME, capture: browser.capture });
  const origin = server.origin;
  log('server', origin);
  try {
    await page.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }]
    });
    await browser.navigate(origin);
    await waitFor(page, 'document.querySelectorAll("[data-plate]").length===9', 20000, 'nine plates');
    await waitFor(page, 'typeof document.startViewTransition==="function"', 10000, 'view transition api');
    manifest.browser = browser.version;
    log('browser', browser.version.product, browser.version.userAgent);

    await page.evaluate(SETUP_AUDIT_JS);
    const settings = await selectWash(page);
    log('settings', JSON.stringify(settings));
    manifest.settingsBefore = settings;

    // ---------- 场景 A：叠印完整换场 展墙 -> 目录 ----------
    log('scenario A: wash full wall -> index');
    const clickA = await clickView(page, 'index');
    const scenarioA = { name: 'wash-full', direction: { from: 'wall', to: 'index' }, click: clickA, fired: [] };
    manifest.scenarios.push(scenarioA);

    const lateTargets = [
      { label: 'residue-680', local: 680 },
      { label: 'residue-800', local: 800 },
      { label: 'residue-930', local: 930 }
    ];
    const deadlineA = Date.now() + 15000;
    while (Date.now() < deadlineA) {
      const state = await vtState(page);
      const oldStage = state.oldStage;
      for (const target of lateTargets) {
        if (!scenarioA.fired.includes(target.label) &&
          oldStage && Number.isFinite(oldStage.localTime) && oldStage.localTime >= target.local) {
          scenarioA.fired.push(target.label);
          await directShot(page, target.label, { scenario: 'A', triggerLocal: target.local });
        }
      }
      if (state.status === 'done' || state.status === 'error') {
        scenarioA.endState = state;
        break;
      }
      await sleep(12);
    }
    const resultA = await waitRunDone(page);
    scenarioA.result = resultA;
    log('scenario A end', JSON.stringify({ status: resultA.state?.status, message: resultA.state?.message, done: resultA.done }));
    await sleep(400);
    await directShot(page, 'clean-final-after-done', { scenario: 'A', purpose: 'run-completed clean surface' });

    // ---------- 场景 B：叠印截断换场 目录 -> 展墙，早期 skip ----------
    log('scenario B: wash truncated index -> wall (skip ~300ms local)');
    const clickB = await clickView(page, 'wall');
    const scenarioB = {
      name: 'wash-cut', direction: { from: 'index', to: 'wall' },
      click: clickB, skipThresholdLocal: 300, skipped: false
    };
    manifest.scenarios.push(scenarioB);

    const deadlineB = Date.now() + 15000;
    while (Date.now() < deadlineB) {
      const state = await vtState(page);
      const oldStage = state.oldStage;
      if (!scenarioB.skipped && oldStage && Number.isFinite(oldStage.localTime) && oldStage.localTime >= 300) {
        scenarioB.skipped = true;
        const skipInfo = await page.evaluate(`(() => {
          const button = document.querySelector('#skip-motion');
          const clickPerf = performance.now();
          const disabledBefore = button.disabled;
          button.click();
          return { clickPerf: clickPerf, disabledBefore: disabledBefore, vtImmediately: window.__audit.vtState() };
        })()`);
        scenarioB.skip = skipInfo;
        log('skip clicked at oldStage local', skipInfo.vtImmediately?.oldStage?.localTime, 'disabled', skipInfo.disabledBefore);
        await directShot(page, 'cut-at-skip', { scenario: 'B', kind: 'skip-moment' });
      }
      if (state.status === 'done' || state.status === 'error') {
        scenarioB.endState = state;
        break;
      }
      await sleep(12);
    }
    const resultB = await waitRunDone(page);
    scenarioB.result = resultB;
    log('scenario B end', JSON.stringify({ status: resultB.state?.status, message: resultB.state?.message, done: resultB.done }));
    await sleep(400);
    await directShot(page, 'cut-final', { scenario: 'B', purpose: 'post-skip final surface' });

    // ---------- 导出工作台存储（两份报单的规范化数据） ----------
    const workspaceRaw = await page.evaluate('localStorage.getItem("view-transition-ledger/session-v1")');
    if (!workspaceRaw) throw new Error('workspace localStorage missing');
    const workspace = JSON.parse(workspaceRaw);
    await writeFile(join(EVID, 'workspace.json'), JSON.stringify(workspace, null, 2));
    manifest.takes = (workspace.takes || []).map(t => ({
      id: t.id,
      direction: t.direction,
      recipe: t.context?.recipe,
      plate: t.context?.plate,
      ended: t.result?.ended,
      mode: t.result?.mode,
      frames: t.frames?.length,
      playFrames: (t.frames || []).filter(f => f.phase === 'play').length,
      events: t.events,
      images: Object.fromEntries(Object.entries(t.images || {}).map(([k, v]) => [k, v?.media ? {
        digest: v.media.digest, bytes: v.media.bytes, width: v.media.width, height: v.media.height,
        at: v.at, observedThrough: v.observedThrough, error: v.error ?? null
      } : null]))
    }));
    log('takes', JSON.stringify(manifest.takes, null, 2));

    // ---------- 导出两份官方样张 HTML ----------
    const takes = workspace.takes || [];
    const cutTake = takes.find(t => t.context?.recipe === 'wash' && t.direction?.from === 'index');
    const fullTake = takes.find(t => t.context?.recipe === 'wash' && t.direction?.from === 'wall');
    if (fullTake) await exportFolio(page, fullTake.id, 'folio-wash-full.html');
    if (cutTake) await exportFolio(page, cutTake.id, 'folio-wash-cut.html');

    // ---------- 复制服务器内容寻址媒体到证据目录 ----------
    const mediaDir = join(RUNTIME, 'media');
    const mediaFiles = await readdir(mediaDir).catch(() => []);
    await mkdir(join(EVID, 'media'), { recursive: true });
    for (const file of mediaFiles) {
      await copyFile(join(mediaDir, file), join(EVID, 'media', file));
    }
    manifest.serverMedia = mediaFiles;
    manifest.finishedAt = new Date().toISOString();
    await writeFile(join(EVID, 'run-manifest.json'), JSON.stringify(manifest, null, 2));
    log('manifest written; server media files:', mediaFiles.length);
  } finally {
    await browser.close().catch(error => log('browser close error', error.message));
    await server.close().catch(error => log('server close error', error.message));
  }
}

main().catch(error => {
  console.error('[driver] FATAL', error);
  process.exit(1);
});
