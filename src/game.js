import * as THREE from 'three';
import { Player } from './player.js';
import { Enemy } from './enemies.js';
import { angleDelta, clamp, damp, easeOutCubic, formatTime, TAU } from './utils.js';

const ZERO_DIR = new THREE.Vector3();

/**
 * 游戏主控：流程状态、波次、镜头、连击、存档点、胜负结算。
 */
export class Game {
  constructor({ scene, camera, renderer, data, assets, world, vfx, hud, audio, input, quality = 'high', testMode = false }) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.data = data;
    this.assets = assets;
    this.world = world;
    this.vfx = vfx;
    this.hud = hud;
    this.audio = audio;
    this.input = input;
    this.quality = quality;
    this.testMode = testMode;

    this.phase = 'loading';
    this.platforms = world.platforms;
    this.platformById = world.platformById;
    this.enemies = [];
    this.enemySeq = 1;
    this.activeWaves = new Map();
    this.cleared = new Set();
    this.checkpoint = { platformId: 'p0', x: data.playerStart.x, y: data.playerStart.y, z: data.playerStart.z };
    this.god = false;
    this.respawning = false;

    this.stats = { time: 0, kills: 0, maxCombo: 0, damageTaken: 0, falls: 0 };
    this.combo = 0;
    this.comboTimer = 0;
    this.time = 0;
    this.clockTime = 0;
    this.titleTime = 0;

    this.camYaw = 0;
    this.camPitch = 0.25;
    this.camDist = 6.8;
    this.camFocus = new THREE.Vector3(0, 1.5, 0);
    this._look = new THREE.Vector3();
    this._shake = 0;
    this.hitstopTime = 0;
    this.slowmoTime = 0;
    this.slowmoFactor = 0.35;
    this.cinematic = null;
    this.introHintTimer = 0;
    this._objKey = '';
    this._pipKey = '';
    this._moveDir = new THREE.Vector3();
    this._moveInput = { x: 0, z: 0, len: 0 };
    this._respawnCooldown = 0;

    this.player = new Player(this, assets.hero.scene);
    this.player.resetAt(data.playerStart.x, data.playerStart.y, data.playerStart.z, 2.55, 0.5);
    this.currentPlatform = this.platformById.get('p0');

    this._bindUi();
  }

  _bindUi() {
    const on = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', fn);
    };
    on('btn-start', () => {
      if (this.phase !== 'title') return;
      this.audio.start();
      this.audio.uiClick();
      this.startRun();
    });
    on('btn-resume', () => this.resume());
    on('btn-pause-restart', () => this.startRun());
    on('btn-retry', () => this.startRun());
    on('btn-again', () => this.startRun());
    on('btn-mute', () => this.toggleMute());
  }

  // ------------------------------------------------------------------ 流程
  enterTitle() {
    this._clearAllEnemies();
    this.phase = 'title';
    this.titleTime = 0;
    this.cleared = new Set(['p0']);
    this.checkpoint = { platformId: 'p0', x: this.data.playerStart.x, y: this.data.playerStart.y, z: this.data.playerStart.z };
    this.world.resetGates();
    this.world.resetBeacons();
    this.updateBeacons();
    this.player.resetAt(this.data.playerStart.x, this.data.playerStart.y, this.data.playerStart.z, 2.55, 0.5);
    this.vfx.clear();
    this.hud.hideLoading();
    this.hud.showHUD(false);
    this.hud.showTitle(this.getBestText());
    this._snapTitleCamera();
  }

  startRun() {
    this.audio.start();
    this.audio.resume();
    this._clearAllEnemies();
    this.vfx.clear();
    this.activeWaves.clear();
    this.cleared = new Set(['p0']);
    this.enemySeq = 1;
    this.stats = { time: 0, kills: 0, maxCombo: 0, damageTaken: 0, falls: 0 };
    this.combo = 0;
    this.comboTimer = 0;
    this.hitstopTime = 0;
    this.slowmoTime = 0;
    this.cinematic = null;
    this.clockTime = 0;
    this.titleTime = 0;
    this._shake = 0;
    this._respawnCooldown = 0;
    this.introHintTimer = 14;
    this.god = false;
    const start = this.data.playerStart;
    this.checkpoint = { platformId: 'p0', x: start.x, y: start.y, z: start.z };
    this.world.resetGates();
    this.world.resetBeacons();
    this.updateBeacons();
    this.camYaw = 0;
    this.camPitch = 0.25;
    this.camDist = 6.8;
    this.player.resetAt(start.x, start.y, start.z, 0, 1.0);
    this.currentPlatform = this.platformById.get('p0');
    this.phase = 'playing';
    this.input.clear();
    this.input.requestLock();
    this.hud.hideAllScreens();
    this.hud.showHUD(true);
    this.hud.resetRun();
    this.refreshVitals();
    this.refreshObjective(true);
    this.updatePips();
    this._snapCamera();
    this.hud.announce('行动开始', '越过断崖 · 杀向天顶', '', false);
  }

  pause() {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.input.clear();
    this.input.exitLock();
    this.hud.showPause(true);
    this.audio.pause();
  }

  resume() {
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    this.hud.showPause(false);
    this.audio.resume();
    this.input.clear();
    this.input.requestLock();
  }

  togglePause() {
    if (this.phase === 'playing') this.pause();
    else if (this.phase === 'paused') this.resume();
  }

  toggleMute() {
    const muted = this.audio.toggleMute();
    this.hud.setMute(muted);
  }

  getMoveInput() {
    if (this.phase !== 'playing') {
      this._moveInput.x = 0;
      this._moveInput.z = 0;
      this._moveInput.len = 0;
      return this._moveInput;
    }
    const ax = this.input.axis();
    if (ax.len === 0) {
      this._moveInput.x = 0;
      this._moveInput.z = 0;
      this._moveInput.len = 0;
      return this._moveInput;
    }
    const s = Math.sin(this.camYaw);
    const c = Math.cos(this.camYaw);
    // 屏幕前方向 F=(sin,cos)，屏幕右方向 R=(-cos,sin)
    const x = ax.z * s - ax.x * c;
    const z = ax.z * c + ax.x * s;
    this._moveInput.x = x;
    this._moveInput.z = z;
    this._moveInput.len = 1;
    return this._moveInput;
  }

  // ------------------------------------------------------------------ 输入回调
  onJumpPressed() {
    if (this.phase === 'playing') this.player.tryJump();
  }

  onAttackPressed() {
    if (this.phase === 'playing') this.player.tryAttack();
  }

  onDashPressed() {
    if (this.phase === 'playing') this.player.tryDash();
  }

  onLookDelta(dx, dy) {
    if (this.phase !== 'playing') return;
    this.camYaw -= dx * 0.0023;
    this.camPitch = clamp(this.camPitch + dy * 0.0018, -0.08, 0.82);
  }

  // ------------------------------------------------------------------ 帧更新
  update(dt) {
    if (this.phase === 'loading') return;
    this.time += dt;

    if (this.phase === 'title') {
      this.titleTime += dt;
      this.player.update(dt, { moveDir: ZERO_DIR, hasMove: false });
      this.vfx.update(dt);
      this.world.update(dt, this.titleTime, this.camera, this.player.pos);
      this._updateTitleCamera(dt);
      return;
    }

    if (this.phase === 'paused') return;

    if (this.phase === 'victory' || this.phase === 'defeat') {
      this.clockTime += dt;
      this.vfx.update(dt);
      this.world.update(dt, this.clockTime, this.camera, this.player.pos);
      this.hud.updateNumbers(dt, this.camera, window.innerWidth, window.innerHeight);
      return;
    }

    if (this.phase === 'cinematic') {
      this._updateCinematic(dt);
      return;
    }

    // ---- 正常战斗帧
    this._respawnCooldown = Math.max(0, this._respawnCooldown - dt);
    this.stats.time += dt;
    if (this.introHintTimer > 0) {
      this.introHintTimer -= dt;
      if (this.introHintTimer <= 0) this.hud.dimHints();
    }
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }
    if (this.input.keys.has('KeyQ')) this.camYaw += 2.4 * dt;
    if (this.input.keys.has('KeyE')) this.camYaw -= 2.4 * dt;

    let scale = 1;
    if (this.hitstopTime > 0) {
      this.hitstopTime = Math.max(0, this.hitstopTime - dt);
      scale = 0.05;
    } else if (this.slowmoTime > 0) {
      this.slowmoTime = Math.max(0, this.slowmoTime - dt);
      scale = this.slowmoFactor;
    }
    const sdt = dt * scale;
    this.clockTime += sdt;

    const mi = this.getMoveInput();
    this._moveDir.set(mi.x, 0, mi.z);
    this.player.update(sdt, { moveDir: this._moveDir, hasMove: mi.len > 0 });
    this._applyGateBlocks();

    if (this.phase !== 'playing') {
      // 玩家攻击在帧中途击杀首领/阵亡时，本帧不再继续推进逻辑
      if (this.phase === 'cinematic') this._updateCinematic(dt);
      else this._finishFrame(dt);
      return;
    }

    this._checkPlatformTriggers();

    for (const e of this.enemies) {
      if (this.phase !== 'playing') break;
      e.update(sdt, this.clockTime, this.player);
    }
    this._resolvePlayerEnemyOverlap();
    this._cleanupEnemies();

    if (this.phase === 'playing' && this.player.pos.y < this.data.abyssY && this._respawnCooldown <= 0) {
      this.respawnPlayer();
    }

    this.vfx.update(sdt);
    this._updateCamera(dt);
    this._finishFrame(dt);
  }

  _finishFrame(dt) {
    this.world.update(dt, this.clockTime, this.camera, this.player.pos);
    this.updateHudBars();
    this.hud.updateNumbers(dt, this.camera, window.innerWidth, window.innerHeight);
    if (this.phase === 'playing') {
      this.refreshVitals();
      this.refreshObjective();
      this.updatePips();
    }
  }

  _clearAllEnemies() {
    for (const e of this.enemies) this._disposeEnemy(e);
    this.enemies.length = 0;
    this.hud.clearEnemyBars();
    this.activeWaves.clear();
  }

  _disposeEnemy(e) {
    if (!e) return;
    e._clearAllWarnings();
    this.hud.removeEnemyBar(e);
    this.scene.remove(e.group);
    for (const m of e.mats) m.dispose();
  }

  _cleanupEnemies() {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.dead && e.deathT > 1.0) {
        this._disposeEnemy(e);
        this.enemies.splice(i, 1);
      }
    }
  }

  _applyGateBlocks() {
    const p = this.player;
    if (p.dead) return;
    // 只处理玩家当前所在楼顶的屏障，避免隔着多座楼顶被别的屏障错误夹住
    const curPlat = this.world.platformAt(p.pos.x, p.pos.z);
    if (!curPlat) {
      p.group.position.copy(p.pos);
      return;
    }
    for (const g of this.world.activeGates()) {
      if (g.platform !== curPlat.id) continue;
      if (Math.abs(p.pos.x - g.x) > g.w / 2 + 0.4) continue;
      if (p.pos.y > g.y + g.h + 0.4) continue;
      if (g.side === 'far') {
        if (p.pos.z > g.z - 0.55) {
          p.pos.z = g.z - 0.55;
          if (p.velZ > 0) p.velZ = 0;
        }
      } else if (p.pos.z < g.z + 0.55) {
        p.pos.z = g.z + 0.55;
        if (p.velZ < 0) p.velZ = 0;
      }
    }
    p.group.position.copy(p.pos);
  }

  _checkPlatformTriggers() {
    const p = this.player;
    if (!p.grounded || p.dead) return;
    const plat = this.world.platformAt(p.pos.x, p.pos.z);
    if (!plat || Math.abs(p.pos.y - plat.y) > 0.8) return;
    this.currentPlatform = plat;
    if (this.data.waves[plat.id] && !this.cleared.has(plat.id) && !this.activeWaves.has(plat.id) && this.phase === 'playing') {
      this.startWave(plat);
    }
  }

  _resolvePlayerEnemyOverlap() {
    const p = this.player;
    if (p.dead || p.dashTime > 0 || p.plunging) return;
    for (const e of this.enemies) {
      if (!e.alive() || e.state === 'spawning') continue;
      const dx = p.pos.x - e.pos.x;
      const dz = p.pos.z - e.pos.z;
      const d = Math.hypot(dx, dz);
      const min = e.cfg.radius + 0.36;
      if (d < min && d > 0.001) {
        const push = Math.min(0.35, min - d);
        p.pos.x += (dx / d) * push;
        p.pos.z += (dz / d) * push;
      }
    }
    p.group.position.copy(p.pos);
  }

  // ------------------------------------------------------------------ 波次
  startWave(platform) {
    if (this.activeWaves.has(platform.id) || this.cleared.has(platform.id)) return;
    const spawns = this.data.waves[platform.id] || [];
    const wave = { platform, enemies: [], total: spawns.length };
    spawns.forEach((s, i) => {
      const ex = platform.x + s.dx;
      const ez = platform.z + s.dz;
      const enemy = new Enemy(this, s.type, ex, ez, platform, i * 0.32);
      this.enemies.push(enemy);
      wave.enemies.push(enemy);
      if (s.type !== 'boss') this.hud.createEnemyBar(enemy, enemy.cfg.name);
    });
    this.activeWaves.set(platform.id, wave);
    this.world.setGatesForPlatform(platform.id, true);
    const idx = this.platforms.filter((p) => p.kind === 'combat').findIndex((p) => p.id === platform.id) + 1;
    if (platform.kind === 'boss') {
      this.hud.announce('天顶主宰', 'APEX OVERLORD · 最终决战', 'danger', true);
      this.audio.bossRoar();
    } else {
      this.hud.announce(`第 ${idx} 波`, `${platform.name} · 封锁屏障已启动`, '', false);
      this.audio.growl();
    }
    this.refreshObjective(true);
    this.updatePips();
  }

  onEnemySpawned(enemy) {
    /* 预留给波次节奏/提示 */
  }

  onEnemyKilled(enemy) {
    this.stats.kills++;
    this.hud.setKills(this.stats.kills);
    const wave = this.activeWaves.get(enemy.platform.id);
    if (wave && wave.enemies.every((e) => e.dead)) {
      this.clearWave(enemy.platform, enemy);
    }
  }

  clearWave(platform, killer) {
    this.activeWaves.delete(platform.id);
    this.cleared.add(platform.id);
    this.world.setGatesForPlatform(platform.id, false);
    if (platform.kind !== 'boss') {
      this.checkpoint = { platformId: platform.id, x: platform.respawn.x, y: platform.y, z: platform.respawn.z };
      this.updateBeacons();
    }
    this.player.heal(15);
    this.refreshVitals();
    this.hud.addDamage(new THREE.Vector3(this.player.pos.x, this.player.pos.y + 2.1, this.player.pos.z), '+15', 'heal');
    if (platform.kind === 'boss') {
      this.beginVictory(killer);
      return;
    }
    this.audio.waveClear();
    this.audio.checkpoint();
    this.hud.announce('区域肃清', `${platform.name} · 存档点已激活`, 'gold', false);
    this.refreshObjective(true);
    this.updatePips();
  }

  // ------------------------------------------------------------------ 伤害结算
  findSoftTarget(origin, facing, range) {
    let best = null;
    let bestScore = Infinity;
    for (const e of this.enemies) {
      if (!e.alive() || e.state === 'spawning') continue;
      const dx = e.pos.x - origin.x;
      const dz = e.pos.z - origin.z;
      const d = Math.hypot(dx, dz);
      if (d > range + e.cfg.radius) continue;
      const ang = Math.abs(angleDelta(facing, Math.atan2(dx, dz)));
      if (ang > 2.5 && d > 2.2) continue;
      const score = d + ang * 1.4 - (e.type === 'boss' ? 0.6 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  damageEnemies({ origin, yaw, radius, arc, damage, knock, hitSet, heavy = false, shake = 0.12 }) {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    let hits = 0;
    for (const e of [...this.enemies]) {
      if (!e.alive() || e.state === 'spawning') continue;
      if (hitSet && hitSet.has(e.id)) continue;
      const dx = e.pos.x - origin.x;
      const dz = e.pos.z - origin.z;
      const dist = Math.hypot(dx, dz);
      if (dist > radius + e.cfg.radius) continue;
      if (Math.abs(e.pos.y - origin.y) > 4.5) continue;
      if (arc < Math.PI * 1.9 && dist > 0.35) {
        const dot = (dx * fx + dz * fz) / dist;
        if (dot < Math.cos(arc / 2)) continue;
      }
      if (hitSet) hitSet.add(e.id);
      const applied = e.takeDamage(damage, origin, knock, { heavy });
      if (!applied) continue;
      hits++;
      this.hitstop(heavy ? 0.075 : 0.035);
      this.camShake(shake);
      this.audio.hit(heavy);
      const hp = e.getHitPoint();
      this.vfx.hitSpark(hp, e.cfg.color, heavy ? 12 : 8, heavy ? 0.85 : 0.66);
      this.hud.addDamage(hp.clone().add(new THREE.Vector3(0, 0.35, 0)), `${Math.round(damage)}`, heavy ? 'crit' : 'normal');
      this._addCombo();
    }
    return hits;
  }

  damagePlayer(amount, sourcePos) {
    if (this.phase !== 'playing' || this.player.dead) return;
    if (this.god) return;
    this.player.hurt(amount, sourcePos);
  }

  _addCombo() {
    this.combo++;
    this.comboTimer = 2.6;
    this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
    if (this.combo >= 2) this.audio.comboBlip(this.combo);
  }

  onPlayerLanded(player, heavy) {
    const p = { x: player.pos.x, y: player.pos.y, z: player.pos.z };
    if (heavy) {
      this.audio.plungeImpact();
      this.vfx.plungeImpact(p, '#7ff6ff');
      this.camShake(0.65);
      this.hitstop(0.07);
      this.damageEnemies({
        origin: player.pos,
        yaw: 0,
        radius: 4.6,
        arc: TAU,
        damage: 58,
        knock: 10,
        hitSet: new Set(),
        heavy: true,
        shake: 0.3,
      });
      this.slowmo(0.16, 0.45);
    } else {
      this.audio.land();
      this.vfx.landDust(p, 1.0, '#8fb8ff');
      this.camShake(0.05);
    }
  }

  onPlayerDeath() {
    if (this.phase !== 'playing') return;
    this.phase = 'defeat';
    this.input.exitLock();
    this.input.clear();
    this.audio.defeat();
    this.hud.showHUD(false);
    this.hud.showDefeat({
      time: this.stats.time,
      kills: this.stats.kills,
      maxCombo: this.stats.maxCombo,
      region: this.currentPlatform ? this.currentPlatform.name : '新港大厦',
    });
  }

  respawnPlayer() {
    if (this.phase !== 'playing' || this.respawning) return;
    this.respawning = true;
    this._clearAllEnemies();
    this.world.resetGates();
    this.world.resetBeacons();
    this.updateBeacons();
    this.stats.falls++;
    this.combo = 0;
    this.comboTimer = 0;
    this.hitstopTime = 0;
    this.slowmoTime = 0;
    this._shake = 0;
    this._respawnCooldown = 0.6;
    const cp = this.checkpoint;
    this.player.resetAt(cp.x, cp.y, cp.z, 0, 1.6);
    this.camYaw = 0;
    this.camPitch = 0.25;
    this.player.facing = 0;
    this.player.group.rotation.y = 0;
    this.camFocus.set(cp.x, cp.y + 1.5, cp.z);
    this._snapCamera();
    this.hud.setBoss(false);
    this.hud.respawnFlash(720);
    this.audio.spawn();
    this.hud.announce('信号重构', '已回到最近的存档点', '', false);
    this.refreshVitals();
    this.refreshObjective(true);
    this.updatePips();
    this.respawning = false;
  }

  // ------------------------------------------------------------------ 胜利演出
  beginVictory(enemy) {
    this.phase = 'cinematic';
    const cx = enemy ? enemy.pos.x : 0;
    const cz = enemy ? enemy.pos.z : 80;
    const cy = (enemy ? enemy.baseY : 3.2) + 2.2;
    this.cinematic = {
      t: 2.15,
      total: 2.15,
      center: new THREE.Vector3(cx, cy, cz),
      ang: Math.atan2(this.camera.position.x - cx, this.camera.position.z - cz),
      fxTimer: 0,
    };
    this.input.exitLock();
    this.input.clear();
    this.camShake(0.9);
    this.audio.slam();
  }

  _updateCinematic(dt) {
    const c = this.cinematic;
    if (!c) {
      this.phase = 'playing';
      return;
    }
    const cdt = dt * 0.35;
    this.clockTime += cdt;
    this.player.update(cdt, { moveDir: ZERO_DIR, hasMove: false });
    for (const e of this.enemies) e.update(cdt, this.clockTime, this.player);
    this.vfx.update(dt * 0.65);
    this._cleanupEnemies();

    c.t -= dt;
    c.fxTimer -= dt;
    if (c.fxTimer <= 0) {
      c.fxTimer = 0.16;
      const r = 1.2 + Math.random() * 1.8;
      const a = Math.random() * TAU;
      const pos = { x: c.center.x + Math.cos(a) * r, y: c.center.y - 1 + Math.random() * 2, z: c.center.z + Math.sin(a) * r };
      this.vfx.hitSpark(pos, Math.random() < 0.5 ? '#ff8ce8' : '#ffb347', 14, 1.3);
      this.vfx.shockwave({ x: pos.x, y: c.center.y - 2.2, z: pos.z }, '#ff3fd8', 2.6, 0.5);
    }

    const k = 1 - Math.max(0, c.t) / c.total;
    const ang = c.ang + 0.5 + easeOutCubic(k) * 1.9;
    const radius = 10.5 - k * 2.2;
    const desired = this._look.set(c.center.x + Math.sin(ang) * radius, c.center.y + 2.3 - k * 0.6, c.center.z + Math.cos(ang) * radius);
    this.camera.position.lerp(desired, 1 - Math.exp(-4.0 * dt));
    const look = new THREE.Vector3(c.center.x, c.center.y + 0.2, c.center.z);
    this.camera.lookAt(look);
    this.world.update(dt, this.clockTime, this.camera, this.player.pos);
    this.hud.updateNumbers(dt, this.camera, window.innerWidth, window.innerHeight);

    if (c.t <= 0) this._finishVictory();
  }

  computeRank() {
    const s = this.stats;
    if (s.time <= 170 && s.falls <= 2 && s.damageTaken <= 45) return 'S';
    if (s.time <= 260 && s.falls <= 5) return 'A';
    return 'B';
  }

  _finishVictory() {
    const stats = { ...this.stats, rank: this.computeRank() };
    this.phase = 'victory';
    this.cinematic = null;
    this.hud.showHUD(false);
    this.hud.showVictory(stats);
    this.audio.victory();
    this._saveBest(stats);
  }

  _saveBest(stats) {
    try {
      const raw = localStorage.getItem('neonRiftBest');
      const prev = raw ? JSON.parse(raw) : null;
      if (!prev || stats.time < prev.time) {
        localStorage.setItem('neonRiftBest', JSON.stringify({ time: stats.time, kills: stats.kills, combo: stats.maxCombo, rank: stats.rank }));
      }
    } catch (err) {
      /* localStorage 不可用时忽略 */
    }
  }

  getBestText() {
    try {
      const raw = localStorage.getItem('neonRiftBest');
      if (raw) {
        const d = JSON.parse(raw);
        return `最佳记录：${formatTime(d.time)} · 击杀 ${d.kills} · 最高连斩 ×${d.combo} · 评级 ${d.rank || 'A'}`;
      }
    } catch (err) {
      /* ignore */
    }
    return '最佳记录：暂无';
  }

  // ------------------------------------------------------------------ HUD 刷新
  refreshVitals() {
    const p = this.player;
    this.hud.setHP(p.hp, p.maxHp);
    this.hud.setDash(1 - clamp(p.dashCooldown / p.dashCooldownMax, 0, 1), p.dashCooldown <= 0);
  }

  refreshObjective(force = false) {
    const activeWave = this.activeWaves.values().next().value;
    const totalRegions = this.platforms.filter((p) => p.kind !== 'start').length;
    let main = '';
    let sub = '';
    if (activeWave) {
      const alive = activeWave.enemies.filter((e) => !e.dead).length;
      if (activeWave.platform.kind === 'boss') {
        main = '击败 天顶主宰';
        sub = `最终决战 · 剩余 ${alive} / ${activeWave.enemies.length}`;
      } else {
        main = `肃清 ${activeWave.platform.name}`;
        sub = `击败本区敌人 · 剩余 ${alive} / ${activeWave.enemies.length}`;
      }
    } else {
      const next = this.platforms.find((p) => p.kind !== 'start' && !this.cleared.has(p.id));
      const done = this.platforms.filter((p) => p.kind !== 'start' && this.cleared.has(p.id)).length;
      if (next) {
        if (next.kind === 'boss') {
          main = '击败 天顶主宰';
          sub = `最终决战 · 进度 ${done} / ${totalRegions}`;
        } else {
          main = done === 0 ? '越过断崖' : `越过断崖 · 前往 ${next.name}`;
          sub = `已肃清 ${done} / ${totalRegions} 个区域 · 下一站 ${next.name}`;
        }
      } else {
        main = '天顶已肃清';
        sub = '断崖之上，只有刀光';
      }
    }
    const key = main + '|' + sub;
    if (force || key !== this._objKey) {
      this._objKey = key;
      this.hud.setObjective(main, sub);
    }
  }

  updatePips() {
    const list = this.platforms.map((p) => ({
      id: p.id,
      name: p.name,
      boss: p.kind === 'boss',
      state: this.activeWaves.has(p.id) ? 'active' : this.cleared.has(p.id) ? 'cleared' : '',
    }));
    const key = list.map((p) => `${p.id}:${p.state}`).join('|');
    if (key !== this._pipKey) {
      this._pipKey = key;
      this.hud.setPips(list);
    }
  }

  updateBeacons() {
    for (const p of this.platforms) {
      const state = p.id === this.checkpoint.platformId ? 'current' : this.cleared.has(p.id) ? 'cleared' : 'locked';
      this.world.setBeaconState(p.id, state);
    }
  }

  updateHudBars() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    let boss = null;
    for (const e of this.enemies) {
      if (e.type === 'boss') {
        if (!e.dead) boss = e;
      } else {
        this.hud.updateEnemyBar(e, this.camera, w, h);
      }
    }
    if (boss) {
      this.hud.setBoss(true, boss.hp / boss.maxHp, boss.enraged ? '第二阶段' : '第一阶段');
    } else if (this._bossShown) {
      this.hud.setBoss(false);
    }
    this._bossShown = !!boss;
    this.hud.setTime(this.stats.time);
    this.hud.setKills(this.stats.kills);
    if (this.combo > 0) this.hud.setCombo(this.combo, this.comboTimer / 2.6);
  }

  // ------------------------------------------------------------------ 镜头
  _snapCamera() {
    const p = this.player;
    this.camFocus.set(p.pos.x, p.pos.y + 1.5, p.pos.z);
    const cp = Math.cos(this.camPitch);
    const sp = Math.sin(this.camPitch);
    this.camera.position.set(
      this.camFocus.x - Math.sin(this.camYaw) * cp * this.camDist,
      this.camFocus.y + sp * this.camDist + 0.4,
      this.camFocus.z - Math.cos(this.camYaw) * cp * this.camDist
    );
    this._look.set(this.camFocus.x + Math.sin(this.camYaw) * 1.6, this.camFocus.y + 0.15, this.camFocus.z + Math.cos(this.camYaw) * 1.6);
    this.camera.lookAt(this._look);
    this.camera.rotation.z = 0;
    this.camera.fov = 62;
    this.camera.updateProjectionMatrix();
  }

  _updateCamera(dt) {
    const p = this.player;
    this.camFocus.x = damp(this.camFocus.x, p.pos.x, 12, dt);
    this.camFocus.y = damp(this.camFocus.y, p.pos.y + 1.5, 8, dt);
    this.camFocus.z = damp(this.camFocus.z, p.pos.z, 12, dt);
    const cp = Math.cos(this.camPitch);
    const sp = Math.sin(this.camPitch);
    let desiredX = this.camFocus.x - Math.sin(this.camYaw) * cp * this.camDist;
    const desiredY = this.camFocus.y + sp * this.camDist + 0.4;
    let desiredZ = this.camFocus.z - Math.cos(this.camYaw) * cp * this.camDist;

    // 镜头不越出当前楼顶：避免镜头退到广告牌背后或楼体内部，被结构挡住视线
    if (p.grounded) {
      const plat = this.world.platformAt(p.pos.x, p.pos.z);
      if (plat) {
        const m = 0.45;
        desiredX = clamp(desiredX, plat.minX + m, plat.maxX - m);
        desiredZ = clamp(desiredZ, plat.minZ + m, plat.maxZ - m);
      }
    }

    this._shake = Math.max(0, this._shake - dt * 2.6);
    const sh = this._shake * this._shake * 0.85;
    const t = this.time * 46;
    this.camera.position.set(
      desiredX + Math.sin(t * 1.3) * sh,
      desiredY + Math.sin(t * 1.7 + 1.0) * sh,
      desiredZ + Math.sin(t * 0.9 + 2.0) * sh
    );
    this._look.set(this.camFocus.x + Math.sin(this.camYaw) * 1.6, this.camFocus.y + 0.15, this.camFocus.z + Math.cos(this.camYaw) * 1.6);
    this.camera.lookAt(this._look);
    this.camera.rotation.z += Math.sin(t * 2.3) * sh * 0.05;

    const targetFov = 62 + (p.dashTime > 0 ? 7 : 0) + (p.plunging ? 4 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = damp(this.camera.fov, targetFov, 10, dt);
      this.camera.updateProjectionMatrix();
    }
  }

  _snapTitleCamera() {
    const p = this.player.pos;
    this.camera.position.set(p.x - 2.55, p.y + 1.95, p.z - 5.4);
    this._look.set(p.x + 1.35, p.y + 1.1, p.z + 1.5);
    this.camera.fov = 58;
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this._look);
    this.camera.rotation.z = 0;
  }

  _updateTitleCamera(dt) {
    const p = this.player.pos;
    const t = this.titleTime;
    const tx = p.x - 2.55 + Math.sin(t * 0.19) * 0.55;
    const ty = p.y + 1.95 + Math.sin(t * 0.31) * 0.14;
    const tz = p.z - 5.4 + Math.cos(t * 0.15) * 0.35;
    this.camera.position.x = damp(this.camera.position.x, tx, 2.5, dt);
    this.camera.position.y = damp(this.camera.position.y, ty, 2.5, dt);
    this.camera.position.z = damp(this.camera.position.z, tz, 2.5, dt);
    this._look.set(p.x + 1.35, p.y + 1.1, p.z + 1.5);
    this.camera.lookAt(this._look);
  }

  camShake(amount) {
    this._shake = Math.min(1.5, Math.max(this._shake, amount));
  }

  hitstop(sec) {
    this.hitstopTime = Math.max(this.hitstopTime, sec);
  }

  slowmo(sec, factor = 0.35) {
    this.slowmoTime = Math.max(this.slowmoTime, sec);
    this.slowmoFactor = factor;
  }

  // ------------------------------------------------------------------ 调试 / 测试钩子
  debugTeleport(x, z) {
    const plat = this.world.platformAt(x, z);
    if (!plat) return false;
    const p = this.player;
    p.pos.set(x, plat.y, z);
    p.velX = 0;
    p.velZ = 0;
    p.velY = 0;
    p.knockX = 0;
    p.knockZ = 0;
    p.grounded = true;
    p.coyote = 0.12;
    p.attack = null;
    p.plunging = false;
    p.dashTime = 0;
    p.hurtTime = 0;
    p.landLag = 0;
    p.invuln = Math.max(p.invuln, 0.3);
    p.facing = this.camYaw;
    p.group.position.copy(p.pos);
    p.group.rotation.y = this.camYaw;
    p.visual.rotation.y = 0;
    p._resetSpin();
    this.camFocus.set(x, plat.y + 1.5, z);
    this._snapCamera();
    this.currentPlatform = plat;
    return true;
  }

  debugTeleportTo(id, dx = 0, dz = 0) {
    const plat = this.platformById.get(id);
    if (!plat) return false;
    return this.debugTeleport(plat.x + dx, plat.z + dz);
  }

  debugKillAll() {
    for (const e of [...this.enemies]) {
      if (!e.alive()) continue;
      if (e.state === 'spawning') {
        e.spawnT = e.cfg.spawnTime;
        e.beamStarted = true;
        e.state = 'chase';
        if (e.model) {
          e.model.visible = true;
          e.model.position.y = 0;
        }
      }
      e.takeDamage(99999, this.player.pos, 2, { heavy: true });
    }
  }

  debugHurtBoss(amount) {
    const b = this.enemies.find((e) => e.type === 'boss' && !e.dead);
    if (!b) return false;
    if (b.state === 'spawning') {
      b.spawnT = b.cfg.spawnTime;
      b.beamStarted = true;
      b.state = 'chase';
      if (b.model) {
        b.model.visible = true;
        b.model.position.y = 0;
      }
    }
    b.takeDamage(amount, this.player.pos, 0, {});
    return true;
  }

  debugDamagePlayer(amount) {
    const p = this.player;
    p.invuln = 0;
    this.damagePlayer(amount, { x: p.pos.x - Math.sin(p.facing), y: p.pos.y, z: p.pos.z - Math.cos(p.facing) });
  }

  debugSetYaw(yaw) {
    this.camYaw = yaw;
    this.player.facing = yaw;
    this.player.group.rotation.y = yaw;
    this._snapCamera();
  }

  debugFillEnemyHp(type) {
    const e = this.enemies.find((x) => x.type === type && !x.dead);
    return e ? e.hp : null;
  }

  debugGetClosestEnemy() {
    let best = null;
    let bd = Infinity;
    for (const e of this.enemies) {
      if (!e.alive()) continue;
      const d = Math.hypot(e.pos.x - this.player.pos.x, e.pos.z - this.player.pos.z);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }
}
