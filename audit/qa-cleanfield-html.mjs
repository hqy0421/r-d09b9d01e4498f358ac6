import { launchChromium } from '/workspace/local/browser.mjs';
import { writeFile } from 'node:fs/promises';

const browser = await launchChromium({ runtime: '/home/node/.cache/audit-qa', headless: true, width: 1280, height: 1000 });
try {
  const url = 'file:///workspace/audit/' + encodeURIComponent('净场对照.html');
  await browser.navigate(url);
  await new Promise(r => setTimeout(r, 1500));
  const ready = await browser.page.evaluate(`(() => ({
    h: document.documentElement.scrollHeight,
    w: document.documentElement.scrollWidth,
    imgs: [...document.images].map(i => ({ ok: i.complete && i.naturalWidth > 0, nw: i.naturalWidth }))
  }))()`);
  console.log('page metrics', JSON.stringify(ready));
  const shot = await browser.page.send('Page.captureScreenshot', {
    format: 'png', fromSurface: true, captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: 1280, height: Math.min(ready.h, 9000), scale: 1 }
  });
  await writeFile('/tmp/cf-qa-full.png', Buffer.from(shot.data, 'base64'));
  const top = await browser.page.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  await writeFile('/tmp/cf-qa-top.png', Buffer.from(top.data, 'base64'));
  console.log('qa shots written');
} finally {
  await browser.close();
}
