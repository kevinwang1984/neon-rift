/**
 * 霓虹断崖 · 真实浏览器冒烟测试
 * 使用独立临时配置目录的无头 Chrome（硬件加速），不会碰你正在用的浏览器。
 * 运行：node tests/smoke.mjs
 */
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL = process.env.GAME_URL || 'http://127.0.0.1:5173/';
const OUT = path.resolve('screenshots');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
let failed = 0;
function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--use-angle=d3d11',
    '--ignore-gpu-blocklist',
    '--enable-gpu',
    '--enable-webgl',
    '--mute-audio',
    '--hide-scrollbars',
  ],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const errors = [];
const warnings = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
  if (msg.type() === 'warning') warnings.push(msg.text());
});
page.on('pageerror', (err) => errors.push(`[pageerror] ${err.stack || err.message}`));

const wait = (ms) => page.waitForTimeout(ms);
const snap = () => page.evaluate(() => window.__neonRift.snapshot());
const shot = async (name) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
};
async function poll(fn, timeout = 5000, interval = 50) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < timeout) {
    last = await fn();
    if (last) return last;
    await wait(interval);
  }
  return last;
}
const enemyAlive = (s) => s.enemies.filter((e) => !e.dead);

async function startFresh() {
  await page.evaluate(() => window.__neonRift.debug.start());
  await wait(450);
}

async function waitWave(platformId, timeout = 5000) {
  return poll(async () => {
    const s = await snap();
    if (s.wave && s.wave.platform === platformId && s.enemies.length > 0 && s.enemies.every((e) => e.state !== 'spawning')) return s;
    return null;
  }, timeout);
}

async function attackSequence(times = 3, gap = 210) {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press('KeyJ');
    await wait(gap);
  }
}

try {
  // ---------------------------------------------------------------- 1 标题页
  await page.goto(`${URL}?test=1&quality=high`, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => window.__neonRift?.ready === true, null, { timeout: 60000 });
  await wait(900);
  let s = await snap();
  check('标题页加载完成，标题界面可见', s.phase === 'title' && s.screens.title && !s.screens.loading && !s.screens.hud);
  await shot('01-title');

  // ---------------------------------------------------------------- 2 开始
  await page.click('#btn-start');
  await wait(700);
  s = await snap();
  check('点击「开始斩击」进入游戏', s.phase === 'playing' && s.screens.hud && !s.screens.title);
  check('音频已启动', s.audio.started === true);
  await shot('02-start');

  // ---------------------------------------------------------------- 3 移动 / 跳跃 / 二段跳 / 闪身
  const p0 = (await snap()).player;
  await page.keyboard.down('KeyW');
  await wait(420);
  await page.keyboard.up('KeyW');
  let s2 = await snap();
  check('W 键向前移动', s2.player.z - p0.z > 1.0, `Δz=${(s2.player.z - p0.z).toFixed(2)}`);
  await wait(180);

  await page.keyboard.press('Space');
  await wait(150);
  s = await snap();
  check('空格起跳（离地、上升）', !s.player.grounded && s.player.y > 0.25 && s.player.jumpsUsed === 1, `y=${s.player.y.toFixed(2)}`);
  await shot('03-jump');
  await page.keyboard.press('Space');
  await wait(130);
  s = await snap();
  check('空中再按空格触发二段跳', s.player.jumpsUsed === 2 && !s.player.grounded);
  await poll(async () => (await snap()).player.grounded, 2500);
  s = await snap();
  check('跳跃后正常落地', s.player.grounded && Math.abs(s.player.y) < 0.1);

  await page.keyboard.press('ShiftLeft');
  await wait(60);
  s = await snap();
  const dashed = s.player.dash;
  await wait(350);
  s = await snap();
  check('Shift 触发闪身并进入冷却', dashed && !s.player.dash, `dashed=${dashed}`);

  // ---------------------------------------------------------------- 4 真实按键跳过断崖 p0 → p1
  await page.evaluate(() => {
    window.__neonRift.debug.setGod(true);
    window.__neonRift.debug.teleport(0, 3.4);
    window.__neonRift.debug.setYaw(0);
  });
  await wait(120);
  await page.keyboard.down('KeyW');
  await poll(async () => (await snap()).player.z > 4.55, 2000, 16);
  await page.keyboard.press('Space');
  await wait(200);
  await shot('04-gap-jump');
  await page.keyboard.press('Space');
  const landed = await poll(async () => {
    const st = await snap();
    return st.player.grounded && st.player.y > 0.4 ? st : null;
  }, 3500, 30);
  await page.keyboard.up('KeyW');
  s = await snap();
  check('助跑 + 二段跳跨过 5 米断崖并落在下一座楼顶', !!landed && s.player.y > 0.5 && s.player.z > 10.5, `z=${s.player.z.toFixed(2)} y=${s.player.y.toFixed(2)}`);
  check('未坠崖（falls 仍为 0）', s.falls === 0, `falls=${s.falls}`);
  const wave1 = await waitWave('p1');
  check('落地触发第一波敌人（封锁屏障升起）', !!wave1 && wave1.gatesActive.includes('g_p1') && wave1.wave.total === 3);
  await shot('05-p1-wave');

  // ---------------------------------------------------------------- 5 真实连斩击杀
  const setupCombat = async () => {
    return page.evaluate(() => {
      const g = window.__neonRift.game;
      const e = g.debugGetClosestEnemy();
      if (!e) return null;
      const dx = e.pos.x - g.player.pos.x;
      const dz = e.pos.z - g.player.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      const px = e.pos.x - (dx / d) * 1.9;
      const pz = e.pos.z - (dz / d) * 1.9;
      g.debugTeleport(px, pz);
      g.debugSetYaw(Math.atan2(dx, dz));
      return { x: e.pos.x, z: e.pos.z, hp: e.hp };
    });
  };
  await setupCombat();
  await wait(120);
  const hpBefore = (await snap()).enemies.map((e) => e.hp);
  await page.keyboard.press('KeyJ');
  await wait(110);
  await shot('06-slash1');
  await page.keyboard.press('KeyJ');
  await wait(150);
  await page.keyboard.press('KeyJ');
  await wait(120);
  await shot('07-slash3');
  await wait(500);
  s = await snap();
  const hpAfter = s.enemies.map((e) => e.hp);
  const combo = s.combo;
  check('连斩命中，敌人掉血并累计连击', s.combo >= 2 && JSON.stringify(hpBefore) !== JSON.stringify(hpAfter), `combo=${combo} hp=${hpBefore}→${hpAfter}`);
  check('三连斩击杀至少一只怪', s.kills >= 1, `kills=${s.kills}`);
  await shot('08-combat');
  // 用真实连斩补刀剩下的，直到清完或尝试 30 次
  for (let i = 0; i < 30; i++) {
    s = await snap();
    if (s.wave === null) break;
    await setupCombat();
    await wait(60);
    await attackSequence(2, 190);
    await wait(140);
  }
  s = await snap();
  check('第一波全部肃清（真实连斩）', s.wave === null && s.cleared.includes('p1'), `kills=${s.kills} combo=${s.maxCombo}`);
  check('清场后存档点更新为 p1', s.checkpoint.platformId === 'p1');
  await wait(300);
  await shot('09-wave-clear');

  // ---------------------------------------------------------------- 6 坠天斩
  await page.evaluate(() => window.__neonRift.debug.teleportTo('p2'));
  const wave2 = await waitWave('p2');
  check('p2 触发第二波（魇卒 + 铁魈）', !!wave2 && wave2.enemies.some((e) => e.type === 'brute') && wave2.gatesActive.includes('g_p2'));
  await page.evaluate(() => {
    const api = window.__neonRift;
    const g = api.game;
    const e = g.debugGetClosestEnemy();
    g.debugTeleport(e.pos.x, e.pos.z + 2.2);
    g.debugSetYaw(Math.PI);
    api.debug.setPlayerPosition(e.pos.x, g.world.platformAt(e.pos.x, e.pos.z).y + 7.2, e.pos.z + 1.2);
  });
  await wait(80);
  const beforePlunge = await snap();
  await page.keyboard.press('KeyJ');
  await wait(110);
  await page.keyboard.press('KeyJ');
  const plunging = await poll(async () => {
    const st = await snap();
    return st.player.plunging ? st : null;
  }, 1200, 20);
  await shot('10-plunge-air');
  await poll(async () => {
    const st = await snap();
    return !st.player.plunging && st.player.grounded ? st : null;
  }, 2500, 20);
  await wait(70);
  await shot('11-plunge-impact');
  s = await snap();
  const dmgSum = s.enemies.reduce((acc, e) => acc + (e.maxHp - e.hp), 0);
  check('空中按 J 进入坠天斩，落地造成范围伤害', !!plunging && s.kills + dmgSum > 0, `kills=${s.kills} 伤害=${dmgSum} hpBefore=${JSON.stringify(beforePlunge.enemies.map((e) => e.hp))}`);
  await wait(500);

  // ---------------------------------------------------------------- 7 坠崖重生（真实走动坠落）
  await page.evaluate(() => {
    window.__neonRift.debug.teleportTo('p2', 0, -3.6);
    window.__neonRift.debug.setYaw(Math.PI);
  });
  await wait(120);
  await page.keyboard.down('KeyW');
  await wait(640);
  await page.keyboard.up('KeyW');
  const falling = await poll(async () => {
    const st = await snap();
    return st.player.y < 0.0 ? st : null;
  }, 1500, 20);
  if (falling) await shot('12-cliff-fall');
  const respawned = await poll(async () => {
    const st = await snap();
    return st.falls >= 1 && st.checkpoint.platformId === 'p1' && st.player.grounded && Math.abs(st.player.y - 0.6) < 0.05 && st.player.z < 15 ? st : null;
  }, 5000, 40);
  s = await snap();
  check('走出楼顶坠入深渊，触发坠落状态', !!falling);
  check('坠崖后回到最近存档点 p1，且未通关的 p2 波次被重置', !!respawned && s.wave === null && !s.cleared.includes('p2') && s.gatesActive.length === 0, `pos=(${s.player.x.toFixed(1)},${s.player.y.toFixed(1)},${s.player.z.toFixed(1)}) falls=${s.falls}`);
  check('坠崖重生后生命回满', s.player.hp === s.player.maxHp);
  await shot('13-respawn');

  // ---------------------------------------------------------------- 8 快速推进 p2-p4
  for (const pid of ['p2', 'p3', 'p4']) {
    await page.evaluate((id) => window.__neonRift.debug.teleportTo(id), pid);
    await waitWave(pid, 5000);
    await wait(150);
    await page.evaluate(() => window.__neonRift.debug.killAll());
    const cleared = await poll(async () => {
      const st = await snap();
      return st.cleared.includes(pid) ? st : null;
    }, 3000);
    s = cleared || (await snap());
    check(`${pid} 波次清空并激活存档`, s.cleared.includes(pid) && s.checkpoint.platformId === pid, `checkpoint=${s.checkpoint.platformId}`);
    await wait(250);
  }

  // ---------------------------------------------------------------- 9 首领战 + 二阶段 + 胜利
  await page.evaluate(() => window.__neonRift.debug.teleportTo('p5', 0, -4.5));
  const bossWave = await poll(async () => {
    const st = await snap();
    return st.wave && st.wave.platform === 'p5' && st.boss && st.boss.state !== 'spawning' ? st : null;
  }, 6000);
  check('进入天顶竞技场触发首领战（双向屏障）', !!bossWave && bossWave.wave.platform === 'p5' && bossWave.gatesActive.includes('g_p5_near') && bossWave.gatesActive.includes('g_p5_far'), `gates=${bossWave?.gatesActive}`);
  await wait(300);
  await shot('14-boss');
  s = await snap();
  check('首领血条数据存在且为满血阶段', s.boss && s.boss.maxHp > 0 && s.boss.enraged === false, `hp=${s.boss?.hp}/${s.boss?.maxHp}`);
  await page.evaluate(() => window.__neonRift.debug.hurtBoss(360));
  await wait(250);
  s = await snap();
  check('首领血量跌破 55% 进入暴怒二阶段', s.boss && s.boss.enraged === true, `hp=${s.boss?.hp}/${s.boss?.maxHp} state=${s.boss?.state}`);
  await wait(650);
  await shot('15-boss-phase2');
  await page.evaluate(() => window.__neonRift.debug.hurtBoss(9999));
  const victory = await poll(async () => {
    const st = await snap();
    return st.phase === 'victory' ? st : null;
  }, 5000);
  s = victory || (await snap());
  check('击杀首领后进入胜利结算界面', s.phase === 'victory' && s.screens.victory === true, `phase=${s.phase}`);
  await wait(400);
  await shot('16-victory');

  // ---------------------------------------------------------------- 10 失败与重开
  await page.click('#btn-again');
  await wait(500);
  s = await snap();
  check('胜利后「再次斩击」重置整局', s.phase === 'playing' && s.cleared.length === 1 && s.kills === 0 && s.player.hp === 100);
  await page.evaluate(() => {
    window.__neonRift.debug.setGod(false);
    window.__neonRift.debug.damagePlayer(999);
  });
  await wait(450);
  s = await snap();
  check('生命归零进入失败结算', s.phase === 'defeat' && s.screens.defeat === true, `phase=${s.phase}`);
  await shot('17-defeat');
  await page.click('#btn-retry');
  await wait(500);
  s = await snap();
  check('失败后「重新接入」重新开始', s.phase === 'playing' && s.player.hp === 100 && !s.screens.defeat);

  // ---------------------------------------------------------------- 11 暂停与继续
  await page.keyboard.press('Escape');
  await wait(250);
  s = await snap();
  check('Esc 暂停并显示暂停面板', s.phase === 'paused' && s.screens.pause === true);
  await shot('18-pause');
  await page.click('#btn-resume');
  await wait(300);
  s = await snap();
  check('点击继续恢复战斗', s.phase === 'playing' && s.screens.pause === false);

  // 静音按钮
  await page.click('#btn-mute');
  await wait(100);
  s = await snap();
  check('静音按钮可切换', s.audio.muted === true);
  await page.click('#btn-mute');

  // ---------------------------------------------------------------- 结果
  check('全程无控制台报错', errors.length === 0, errors.slice(0, 3).join(' | '));
  const glWarn = warnings.filter((w) => /GPU stall|GL Driver/.test(w));
  console.log(`\n警告（GL 驱动性能提示等）：${warnings.length - glWarn.length} 条业务相关，${glWarn.length} 条 GL 提示`);
  if (warnings.length - glWarn.length > 0) console.log(warnings.filter((w) => !/GPU stall|GL Driver/.test(w)).slice(0, 8).join('\n'));
  console.log(`\n共 ${results.length} 项，失败 ${failed} 项`);
} catch (err) {
  console.error('测试脚本异常：', err);
  failed++;
  try {
    await shot('test-error');
  } catch (e) {
    /* ignore */
  }
} finally {
  await browser.close();
}
process.exit(failed > 0 ? 1 : 0);
