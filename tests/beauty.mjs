/** 生成用于展示的高质量截图（不参与断言）。 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.env.GAME_URL || 'http://127.0.0.1:5173/';
const OUT = path.resolve('screenshots');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--enable-webgl', '--mute-audio', '--hide-scrollbars'],
});
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(e.message));
const wait = (ms) => page.waitForTimeout(ms);
const snap = () => page.evaluate(() => window.__neonRift.snapshot());
const shot = async (name) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log('shot', name);
};
async function poll(fn, timeout = 5000, interval = 60) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const v = await fn();
    if (v) return v;
    await wait(interval);
  }
  return null;
}

await page.goto(`${URL}?test=1&quality=high`, { waitUntil: 'load', timeout: 60000 });
await page.waitForFunction(() => window.__neonRift?.ready === true, null, { timeout: 60000 });
await wait(1500);
await shot('showcase-title');

await page.click('#btn-start');
await wait(2800);
await shot('showcase-gameplay');

// 第二座楼顶：魇卒 + 铁魈混战
await page.evaluate(() => {
  const api = window.__neonRift;
  api.debug.setGod(true);
  api.debug.teleportTo('p2');
});
await poll(async () => {
  const s = await snap();
  return s.enemies.length >= 3 && s.enemies.every((e) => e.state !== 'spawning');
}, 5000);
await page.evaluate(() => {
  const api = window.__neonRift;
  const g = api.game;
  const brute = g.enemies.find((e) => e.type === 'brute' && !e.dead);
  if (brute) {
    g.debugTeleport(brute.pos.x, brute.pos.z - 3.0);
    g.debugSetYaw(0);
  }
});
await wait(350);
await page.keyboard.press('KeyJ');
await wait(150);
await shot('showcase-slash1');
await page.keyboard.press('KeyJ');
await wait(170);
await shot('showcase-slash2');
await page.keyboard.press('KeyJ');
await wait(220);
await shot('showcase-slash3');
await wait(500);

// 坠天斩
await page.evaluate(() => {
  const api = window.__neonRift;
  const g = api.game;
  const e = g.debugGetClosestEnemy();
  if (e) {
    g.debugTeleport(e.pos.x, e.pos.z - 2.6);
    g.debugSetYaw(0);
    api.debug.setPlayerPosition(e.pos.x, g.world.platformAt(e.pos.x, e.pos.z).y + 6.6, e.pos.z - 0.8);
  }
});
await wait(80);
await page.keyboard.press('KeyJ');
await wait(100);
await page.keyboard.press('KeyJ');
await poll(async () => (await snap()).player.plunging, 1200, 20);
await poll(async () => {
  const s = await snap();
  return !s.player.plunging && s.player.grounded;
}, 2500, 20);
await wait(90);
await shot('showcase-plunge');

// 首领：先清掉 p2 残留波次，再传送到天顶
await page.evaluate(() => {
  const api = window.__neonRift;
  api.debug.killAll();
});
await wait(700);
await page.evaluate(() => window.__neonRift.debug.teleportTo('p5', 0, -4.5));
await poll(async () => {
  const s = await snap();
  return s.boss && s.boss.state !== 'spawning';
}, 6000);
await wait(3200);
await page.evaluate(() => {
  const api = window.__neonRift;
  const g = api.game;
  const boss = g.enemies.find((e) => e.type === 'boss' && !e.dead);
  if (boss) {
    g.debugTeleport(boss.pos.x, g.world.platformAt(boss.pos.x, boss.pos.z).minZ + 3.2);
    g.debugSetYaw(0);
  }
});
await wait(450);
await shot('showcase-boss');
await page.evaluate(() => window.__neonRift.debug.hurtBoss(380));
await wait(3400);
await shot('showcase-boss-phase2');
await wait(900);
await page.evaluate(() => window.__neonRift.debug.hurtBoss(9999));
await wait(900);
await shot('showcase-victory-cinematic');
await poll(async () => (await snap()).phase === 'victory', 5000);
await wait(500);
await shot('showcase-victory');

console.log('errors:', errors.slice(0, 5));
await browser.close();
