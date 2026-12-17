import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import './style.css';
import data from './level-data.json';
import { HUD } from './hud.js';
import { AudioEngine } from './audio.js';
import { Input } from './input.js';
import { VFX } from './vfx.js';
import { World } from './world.js';
import { Game } from './game.js';
import { canvasTexture, hexToRgba } from './utils.js';

const params = new URLSearchParams(location.search);
const testMode = params.get('test') === '1';
const quality = params.get('quality') || (testMode ? 'low' : 'high');
const low = quality === 'low';

const canvas = document.getElementById('game-canvas');
const hud = new HUD();
const audio = new AudioEngine();

// ------------------------------------------------------------------ 渲染器
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: !low,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(low ? 1 : Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
if (!low) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
}

const scene = new THREE.Scene();
scene.background = new THREE.Color('#03040e');
scene.fog = new THREE.FogExp2(0x0b0a20, low ? 0.0115 : 0.0105);

const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.1, 900);
camera.position.set(-2.5, 2.2, -8);
camera.lookAt(0, 1.2, 2);

// 程序化环境贴图：让金属盔甲反射霓虹色
function buildEnvironment() {
  const tex = canvasTexture(512, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#04040e');
    g.addColorStop(0.42, '#1a0c30');
    g.addColorStop(0.52, '#4a1a66');
    g.addColorStop(0.62, '#160b28');
    g.addColorStop(1, '#05050c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // 地平线霓虹光
    const glow = ctx.createRadialGradient(w * 0.18, h * 0.5, 2, w * 0.18, h * 0.5, 120);
    glow.addColorStop(0, hexToRgba('#35f2ff', 0.85));
    glow.addColorStop(1, hexToRgba('#35f2ff', 0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    const glow2 = ctx.createRadialGradient(w * 0.72, h * 0.5, 2, w * 0.72, h * 0.5, 130);
    glow2.addColorStop(0, hexToRgba('#ff3fd8', 0.8));
    glow2.addColorStop(1, hexToRgba('#ff3fd8', 0));
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, w, h);
    // 城市灯点
    for (let i = 0; i < 220; i++) {
      const x = Math.random() * w;
      const y = h * 0.48 + Math.random() * h * 0.22;
      ctx.fillStyle = Math.random() < 0.5 ? 'rgba(180,230,255,0.8)' : 'rgba(255,180,120,0.7)';
      ctx.fillRect(x, y, 2, 2);
    }
  });
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(tex).texture;
  scene.environment = env;
  scene.environmentIntensity = 1.15;
  tex.dispose();
  pmrem.dispose();
}
buildEnvironment();

// 后期：辉光
let composer = null;
let bloomPass = null;
if (!low) {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.5, 0.45, 0.82);
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
}

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  if (composer) composer.setSize(w, h);
});

// ------------------------------------------------------------------ 资源加载
const loader = new GLTFLoader();
const manager = new THREE.LoadingManager();
const LABELS = {
  'hero.glb': '正在调取义体数据 · 浪人',
  'grunt.glb': '正在解析魇卒信号',
  'brute.glb': '正在解析铁魈信号',
  'boss.glb': '正在解析天顶主宰信号',
  'level.glb': '正在构建天顶建筑群',
};
let filesLoaded = 0;
const TOTAL_FILES = 5;
manager.onProgress = (url, loaded, total) => {
  const name = url.split('/').pop();
  const pct = Math.min(96, ((loaded - 1) / TOTAL_FILES) * 100 + 6);
  hud.setLoading(pct, LABELS[name] || '正在接入天顶网络…');
};

async function loadModels() {
  const load = (file) => loader.loadAsync(`/models/${file}?v=1`);
  const [hero, grunt, brute, boss, level] = await Promise.all([
    load('hero.glb'),
    load('grunt.glb'),
    load('brute.glb'),
    load('boss.glb'),
    load('level.glb'),
  ]);
  filesLoaded++;
  return { hero, grunt, brute, boss, level };
}

let game = null;
let input = null;
let debug = null;

function buildSnapshot() {
  const g = game;
  const p = g.player;
  const active = [...g.activeWaves.values()][0];
  const bossAlive = g.enemies.find((e) => e.type === 'boss' && !e.dead);
  const bossAny = g.enemies.find((e) => e.type === 'boss');
  return {
    phase: g.phase,
    time: g.stats.time,
    player: {
      x: p.pos.x,
      y: p.pos.y,
      z: p.pos.z,
      hp: p.hp,
      maxHp: p.maxHp,
      grounded: p.grounded,
      vy: p.velY,
      facing: p.facing,
      attack: p.attack ? p.attack.def.id : null,
      attackStep: p.attack ? p.attack.step : -1,
      plunging: p.plunging,
      dash: p.dashTime > 0,
      dead: p.dead,
      jumpsUsed: p.jumpsUsed,
      invuln: p.invuln,
    },
    enemies: g.enemies.map((e) => ({
      id: e.id,
      type: e.type,
      x: +e.pos.x.toFixed(2),
      y: +e.pos.y.toFixed(2),
      z: +e.pos.z.toFixed(2),
      hp: e.hp,
      maxHp: e.maxHp,
      state: e.state,
      dead: e.dead,
      enraged: e.enraged,
    })),
    wave: active
      ? {
          platform: active.platform.id,
          total: active.total,
          alive: active.enemies.filter((e) => !e.dead).length,
        }
      : null,
    cleared: [...g.cleared],
    checkpoint: { ...g.checkpoint },
    gatesActive: g.world.activeGates().map((x) => x.id),
    combo: g.combo,
    comboTimer: g.comboTimer,
    kills: g.stats.kills,
    maxCombo: g.stats.maxCombo,
    falls: g.stats.falls,
    damageTaken: g.stats.damageTaken,
    boss: bossAlive
      ? { hp: bossAlive.hp, maxHp: bossAlive.maxHp, enraged: bossAlive.enraged, state: bossAlive.state }
      : bossAny
        ? { hp: 0, dead: true }
        : null,
    camYaw: g.camYaw,
    screens: {
      title: !document.getElementById('screen-title').classList.contains('hidden'),
      pause: !document.getElementById('screen-pause').classList.contains('hidden'),
      defeat: !document.getElementById('screen-defeat').classList.contains('hidden'),
      victory: !document.getElementById('screen-victory').classList.contains('hidden'),
      hud: !document.getElementById('hud').classList.contains('hidden'),
      loading: !document.getElementById('screen-loading').classList.contains('hidden'),
    },
    audio: { started: g.audio.started, muted: g.audio.muted },
  };
}

async function boot() {
  hud.setLoading(4, '正在接入天顶网络…');
  const gltfs = await loadModels();
  hud.setLoading(98, '正在写义体驱动…');
  const assets = {
    hero: gltfs.hero,
    grunt: gltfs.grunt,
    brute: gltfs.brute,
    boss: gltfs.boss,
  };
  const vfx = new VFX(scene, camera);
  const world = new World({
    scene,
    camera,
    renderer,
    data,
    levelScene: gltfs.level.scene,
    quality,
  });
  input = new Input(canvas);
  input.noLock = testMode;
  game = new Game({
    scene,
    camera,
    renderer,
    data,
    assets,
    world,
    vfx,
    hud,
    audio,
    input,
    quality,
    testMode,
  });
  input.game = game;
  input.bind();
  game.enterTitle();
  hud.setLoading(100, '接入完成');
  requestAnimationFrame(() => hud.hideLoading());

  debug = {
    start: () => game.startRun(),
    pause: () => game.pause(),
    resume: () => game.resume(),
    teleport: (x, z) => game.debugTeleport(x, z),
    teleportTo: (id, dx = 0, dz = 0) => game.debugTeleportTo(id, dx, dz),
    setYaw: (yaw) => game.debugSetYaw(yaw),
    killAll: () => game.debugKillAll(),
    hurtBoss: (n) => game.debugHurtBoss(n),
    damagePlayer: (n) => game.debugDamagePlayer(n),
    setGod: (v) => {
      game.god = !!v;
    },
    snapshot: buildSnapshot,
    setPlayerPosition: (x, y, z) => {
      const p = game.player;
      p.pos.set(x, y, z);
      p.velX = 0;
      p.velY = 0;
      p.velZ = 0;
      p.grounded = false;
      p.group.position.copy(p.pos);
    },
    getClosestEnemy: () => {
      const e = game.debugGetClosestEnemy();
      return e ? { id: e.id, type: e.type, x: e.pos.x, z: e.pos.z, hp: e.hp } : null;
    },
    enemyHp: (type) => game.debugFillEnemyHp(type),
  };
  window.__neonRift = {
    ready: true,
    game,
    THREE,
    debug,
    snapshot: buildSnapshot,
  };

  // 标题页回车开始
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Enter' && game.phase === 'title') {
      const btn = document.getElementById('btn-start');
      if (btn) btn.click();
    }
  });

  let last = performance.now();
  let frames = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
    last = now;
    game.update(dt);
    if (composer) composer.render();
    else renderer.render(scene, camera);
    frames++;
    if (frames === 1) window.__neonRift.firstFrame = true;
  }
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error('[NEON RIFT] boot failed', err);
  hud.setLoading(0, `接入失败：${err.message || err}`);
  const t = document.getElementById('loading-text');
  if (t) t.textContent = `接入失败：${err.message || err}`;
});
