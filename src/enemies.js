import * as THREE from 'three';
import { clamp, damp, dampAngle, easeOutCubic } from './utils.js';

export const ENEMY_CONFIG = {
  grunt: {
    name: '魇卒', en: 'GLITCH', model: 'grunt', hp: 60, speed: 4.4, radius: 0.52, height: 1.85, mass: 1.0,
    attackRange: 2.35, windup: 0.5, active: 0.18, recover: 0.55, cooldown: 0.95, damage: 12,
    attackRadius: 2.5, reach: 0.55, stagger: 0.16, spawnTime: 0.75, spawnHeight: 9,
    color: '#ff3fd8', barHeight: 2.15, boss: false,
  },
  brute: {
    name: '铁魈', en: 'BULWARK', model: 'brute', hp: 175, speed: 2.8, radius: 0.95, height: 2.65, mass: 2.6,
    attackRange: 3.1, windup: 0.85, active: 0.2, recover: 0.9, cooldown: 1.5, damage: 22,
    attackRadius: 3.6, reach: 1.1, stagger: 0.07, spawnTime: 0.9, spawnHeight: 11,
    color: '#ffb347', barHeight: 3.05, boss: false,
  },
  boss: {
    name: '天顶主宰', en: 'APEX OVERLORD', model: 'boss', hp: 680, speed: 3.1, radius: 1.6, height: 4.5, mass: 8.0,
    attackRange: 4.8, windup: 0.95, active: 0.24, recover: 1.0, cooldown: 1.25, damage: 26,
    attackRadius: 4.9, reach: 1.5, stagger: 0.0, spawnTime: 1.25, spawnHeight: 16,
    color: '#ff3fd8', barHeight: 5.3, boss: true,
  },
};

const BOSS_PHASE2_HP = 0.55;

export class Enemy {
  constructor(game, type, x, z, platform, spawnDelay = 0) {
    this.game = game;
    this.type = type;
    this.cfg = ENEMY_CONFIG[type];
    this.id = game.enemySeq++;
    this.platform = platform;
    this.baseY = platform.y;
    this.pos = new THREE.Vector3(x, platform.y, z);
    this.maxHp = this.cfg.hp;
    this.hp = this.maxHp;
    this.dead = false;
    this.state = 'spawning';
    this.spawnT = -spawnDelay;
    this.spawnDelay = spawnDelay;
    this.beamStarted = false;
    this.stateT = 0;
    this.cooldown = 0.5;
    this.moving = false;
    this.yaw = 0;
    this.phase = Math.random() * Math.PI * 2;
    this.deathT = 0;
    this.flashT = 0;
    this._flashing = false;
    this.knockX = 0;
    this.knockZ = 0;
    this.enraged = false;
    this.time = 0;
    this.chargeReady = 1.6;
    this.chargeTravelled = 0;
    this.chargeLen = 0;
    this.chargeSpeed = 17;
    this.chargeWindup = 0.85;
    this.chargeDir = { x: 0, z: 1 };
    this.chargeHit = false;
    this.chargeWarn = null;
    this.warn = null;
    this.followWarn = null;
    this.followup = null;
    this.attackCenter = null;
    this.attackRadius = this.cfg.attackRadius;
    this.windup = this.cfg.windup;

    this.group = new THREE.Group();
    this.group.position.set(x, this.baseY, z);
    game.scene.add(this.group);

    // 克隆模型并复制材质（每只怪独立闪白）
    const model = game.assets[this.cfg.model].scene.clone(true);
    this.mats = [];
    this.coreMat = null;
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = false;
      const src = o.material;
      const clone = Array.isArray(src) ? src.map((m) => m.clone()) : src.clone();
      o.material = clone;
      const list = Array.isArray(clone) ? clone : [clone];
      for (const m of list) {
        if (m.userData.baseEmissive === undefined) {
          if ((m.emissiveIntensity ?? 1) > 1.2) m.emissiveIntensity *= 0.38;
          m.userData.baseEmissive = m.emissive ? m.emissive.clone() : null;
          m.userData.baseEmissiveIntensity = m.emissiveIntensity ?? 1;
        }
        if (m.isMeshStandardMaterial) m.envMapIntensity = 1.5;
        if (m.name && m.name.includes('BossCore')) this.coreMat = m;
        this.mats.push(m);
      }
    });
    this.model = model;
    this.group.add(model);
    model.visible = spawnDelay <= 0;

    this.rig = {};
    for (const name of ['Body', 'Head', 'Halo', 'Core', 'ArmL', 'ArmR', 'LegL', 'LegR']) {
      this.rig[name] = model.getObjectByName(name) || null;
    }
    for (const name of ['ArmL', 'ArmR']) {
      if (this.rig[name]) this.rig[name].rotation.order = 'YXZ';
    }
    this.bodyBase = this.rig.Body ? this.rig.Body.position.clone() : new THREE.Vector3();
    this.haloBaseY = this.rig.Halo ? this.rig.Halo.position.y : 0;
  }

  alive() {
    return !this.dead;
  }

  getBarAnchor(out) {
    out.set(this.pos.x, this.baseY + this.cfg.barHeight, this.pos.z);
    return out;
  }

  getHitPoint() {
    return new THREE.Vector3(this.pos.x, this.baseY + this.cfg.height * 0.55, this.pos.z);
  }

  clampToPlatform() {
    const p = this.platform;
    const r = this.cfg.radius + 0.15;
    this.pos.x = clamp(this.pos.x, p.minX + r, p.maxX - r);
    this.pos.z = clamp(this.pos.z, p.minZ + r, p.maxZ - r);
  }

  // ------------------------------------------------------------------ 预警圈 / 冲撞预警
  _createWarn(center, radius, color) {
    const group = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.6, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 1.0, 56), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(center.x, center.y + 0.07, center.z);
    ring.scale.setScalar(radius);
    const discMat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.1, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.96, 48), discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(center.x, center.y + 0.055, center.z);
    disc.scale.setScalar(radius);
    group.add(ring, disc);
    group.renderOrder = 4;
    this.game.scene.add(group);
    return { group, ring, disc, ringMat, discMat, radius };
  }

  _updateWarnObj(warn, prog) {
    if (!warn) return;
    const r = warn.radius;
    const s = r * (1.18 - 0.18 * easeOutCubic(prog));
    warn.ring.scale.setScalar(s);
    warn.ringMat.opacity = 0.36 + 0.3 * prog + 0.06 * Math.sin(this.time * 26);
    warn.disc.scale.setScalar(r * (0.25 + 0.7 * prog));
    warn.discMat.opacity = 0.05 + 0.09 * prog;
  }

  _clearWarnObj(warn) {
    if (!warn) return;
    this.game.scene.remove(warn.group);
    warn.ring.geometry.dispose();
    warn.ringMat.dispose();
    warn.disc.geometry.dispose();
    warn.discMat.dispose();
  }

  _clearWarn() {
    this._clearWarnObj(this.warn);
    this.warn = null;
  }

  _clearFollowWarn() {
    this._clearWarnObj(this.followWarn);
    this.followWarn = null;
  }

  _clearChargeWarn() {
    if (this.chargeWarn) {
      this.game.scene.remove(this.chargeWarn);
      this.chargeWarn.geometry.dispose();
      this.chargeWarn.material.dispose();
      this.chargeWarn = null;
    }
  }

  _clearAllWarnings() {
    this._clearWarn();
    this._clearFollowWarn();
    this._clearChargeWarn();
    this.followup = null;
  }

  _createChargeWarn(origin, dir, length, color) {
    const geo = new THREE.PlaneGeometry(3.2, Math.max(2, length));
    const mat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.32, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.y = Math.atan2(dir.x, dir.z);
    mesh.position.set(origin.x + dir.x * length * 0.5, this.baseY + 0.08, origin.z + dir.z * length * 0.5);
    this.game.scene.add(mesh);
    return mesh;
  }

  // ------------------------------------------------------------------ 状态切换
  _startWindup(player) {
    const cfg = this.cfg;
    this.state = 'windup';
    this.stateT = 0;
    this.moving = false;
    const dx = player.pos.x - this.pos.x;
    const dz = player.pos.z - this.pos.z;
    this.yaw = Math.atan2(dx, dz);
    this.group.rotation.y = this.yaw;
    this.windup = cfg.windup * (this.enraged ? 0.78 : 1);
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const center = { x: this.pos.x + fx * cfg.reach, y: this.baseY, z: this.pos.z + fz * cfg.reach };
    const radius = cfg.attackRadius * (this.enraged ? 1.08 : 1);
    this.attackCenter = center;
    this.attackRadius = radius;
    this.warn = this._createWarn(center, radius, this.enraged ? '#ff5533' : cfg.color);
    if (!cfg.boss) this.game.audio.growl();
  }

  _executeAttack(player) {
    const cfg = this.cfg;
    this.state = 'active';
    this.stateT = 0;
    const c = this.attackCenter;
    const r = this.attackRadius;
    const g = this.game;
    const d = Math.hypot(player.pos.x - c.x, player.pos.z - c.z);
    const sameLevel = Math.abs(player.pos.y - this.baseY) < 2.6;
    if (d <= r + 0.35 && sameLevel) {
      g.damagePlayer(cfg.damage * (this.enraged ? 1.15 : 1), c);
    }
    g.vfx.shockwave({ x: c.x, y: c.y, z: c.z }, cfg.color, r * (cfg.boss ? 1.35 : 1.1), cfg.boss ? 0.55 : 0.38);
    g.vfx.groundGlow(c, cfg.color, r * 0.8, 0.4);
    g.vfx.hitSpark({ x: c.x, y: c.y + (cfg.boss ? 0.5 : 0.3), z: c.z }, cfg.color, cfg.boss ? 26 : 12, cfg.boss ? 1.6 : 1.0);
    g.camShake(cfg.boss ? 0.7 : cfg.model === 'brute' ? 0.42 : 0.16);
    if (cfg.boss || cfg.model === 'brute') g.audio.slam();
    else g.audio.hit(false);
    if (cfg.boss && this.enraged) this._queueFollowup(player);
  }

  _queueFollowup(player) {
    const center = { x: player.pos.x, y: this.baseY, z: player.pos.z };
    const radius = 3.9;
    this._clearFollowWarn();
    this.followWarn = this._createWarn(center, radius, '#ff5533');
    this.followup = { t: 0.62, total: 0.62, center, radius };
  }

  _startCharge(player) {
    const cfg = this.cfg;
    this.state = 'chargeWindup';
    this.stateT = 0;
    this.moving = false;
    const dx = player.pos.x - this.pos.x;
    const dz = player.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    this.yaw = Math.atan2(dx, dz);
    this.group.rotation.y = this.yaw;
    this.chargeDir = { x: dx / dist, z: dz / dist };
    const p = this.platform;
    const r = cfg.radius + 0.3;
    let len = 24;
    const d = this.chargeDir;
    if (d.x > 0.001) len = Math.min(len, Math.max(0, (p.maxX - r - this.pos.x) / d.x));
    if (d.x < -0.001) len = Math.min(len, Math.max(0, (p.minX + r - this.pos.x) / d.x));
    if (d.z > 0.001) len = Math.min(len, Math.max(0, (p.maxZ - r - this.pos.z) / d.z));
    if (d.z < -0.001) len = Math.min(len, Math.max(0, (p.minZ + r - this.pos.z) / d.z));
    this.chargeLen = Math.max(3, len);
    this.chargeTravelled = 0;
    this.chargeHit = false;
    this.chargeWindup = this.enraged ? 0.65 : 0.85;
    this.chargeSpeed = this.enraged ? 22 : 17;
    this.chargeWarn = this._createChargeWarn(this.pos, this.chargeDir, this.chargeLen, '#ff5533');
    this.game.audio.growl();
  }

  _beginCharge() {
    this._clearChargeWarn();
    this.state = 'charge';
    this.stateT = 0;
    this.chargeTravelled = 0;
    this.game.audio.dash();
    this.game.camShake(0.22);
  }

  enrage() {
    const g = this.game;
    this.enraged = true;
    this.state = 'roar';
    this.stateT = 0;
    this._clearAllWarnings();
    this.cooldown = 0.6;
    this.chargeReady = 1.2;
    if (this.coreMat) {
      this.coreMat.emissive.set('#ffb347');
      if (this.coreMat.userData.baseEmissive) this.coreMat.userData.baseEmissive.set('#ffb347');
    }
    g.vfx.shockwave({ x: this.pos.x, y: this.baseY, z: this.pos.z }, '#ffb347', 10, 0.8);
    g.vfx.shockwave({ x: this.pos.x, y: this.baseY, z: this.pos.z }, '#ff3fd8', 7, 0.6);
    g.vfx.groundGlow({ x: this.pos.x, y: this.baseY, z: this.pos.z }, '#ffb347', 7, 0.7);
    g.camShake(0.85);
    g.audio.bossRoar();
    g.hud.announce('主宰暴怒', '第二阶段 · 注意二连砸地', 'danger', true);
    g.hud.setBoss(true, this.hp / this.maxHp, '第二阶段');
  }

  // ------------------------------------------------------------------ 受伤 / 死亡
  takeDamage(amount, attackerPos, knock = 0, opts = {}) {
    if (this.dead || this.state === 'spawning') return false;
    const cfg = this.cfg;
    this.hp -= amount;
    this.flashT = 0.05;
    if (knock > 0 && attackerPos) {
      const dx = this.pos.x - attackerPos.x;
      const dz = this.pos.z - attackerPos.z;
      const l = Math.hypot(dx, dz) || 1;
      const k = (knock * 1.5) / cfg.mass;
      this.knockX += (dx / l) * k;
      this.knockZ += (dz / l) * k;
    }
    if (this.hp <= 0) {
      this.hp = 0;
      this.die();
      return true;
    }
    if (!cfg.boss && (this.state === 'chase' || this.state === 'recover') && cfg.stagger > 0) {
      this._clearWarn();
      this.state = 'stagger';
      this.stateT = 0;
      this.staggerDur = cfg.stagger;
      this.cooldown = Math.max(this.cooldown, 0.15);
    }
    if (cfg.boss && !this.enraged && this.hp <= this.maxHp * BOSS_PHASE2_HP) {
      this.enrage();
    }
    return true;
  }

  die() {
    if (this.dead) return;
    this.dead = true;
    this.state = 'dead';
    this.deathT = 0;
    this._clearAllWarnings();
    const g = this.game;
    g.hud.removeEnemyBar(this);
    const scale = this.cfg.boss ? 2.4 : this.cfg.model === 'brute' ? 1.35 : 1.0;
    const p = this.getHitPoint();
    g.vfx.deathBurst(p, this.cfg.color, scale);
    g.audio.death();
    g.onEnemyKilled(this);
  }

  // ------------------------------------------------------------------ 每帧更新
  update(dt, time, player) {
    this.time = time;
    const cfg = this.cfg;

    if (this.dead) {
      this.deathT += dt;
      this._updateFlash(dt);
      if (this.model) {
        const s = Math.max(0.001, 1 - Math.min(1, this.deathT * 4.5));
        this.model.scale.setScalar(s);
        if (this.deathT > 0.28) this.model.visible = false;
      }
      return;
    }

    this._updateFlash(dt);

    // 生成落地阶段
    if (this.state === 'spawning') {
      this.spawnT += dt;
      if (this.spawnT < 0) {
        if (this.model) this.model.visible = false;
        return;
      }
      if (!this.beamStarted) {
        this.beamStarted = true;
        if (this.model) this.model.visible = true;
        this.game.vfx.spawnBeam(
          { x: this.pos.x, y: this.baseY, z: this.pos.z },
          cfg.color,
          cfg.spawnTime + 0.15,
          cfg.boss ? 2.6 : cfg.radius * 1.35,
          cfg.boss ? 14 : 8
        );
        this.game.audio.spawn();
        if (cfg.boss) {
          this.game.audio.bossRoar();
          this.game.camShake(0.3);
          this.game.hud.announce(cfg.name, 'APEX OVERLORD // 降临', 'danger', true);
        }
      }
      const k = clamp(this.spawnT / cfg.spawnTime, 0, 1);
      if (this.model) this.model.position.y = cfg.spawnHeight * Math.pow(1 - k, 2);
      const dx = player.pos.x - this.pos.x;
      const dz = player.pos.z - this.pos.z;
      if (this.yaw === 0 && (dx !== 0 || dz !== 0)) this.yaw = Math.atan2(dx, dz);
      this.group.rotation.y = this.yaw;
      if (this.spawnT >= cfg.spawnTime) {
        if (this.model) this.model.position.y = 0;
        this.state = 'chase';
        this.stateT = 0;
        this.cooldown = 0.45;
        this.chargeReady = cfg.boss ? 1.8 : 0;
        const p = { x: this.pos.x, y: this.baseY, z: this.pos.z };
        this.game.vfx.shockwave(p, cfg.color, cfg.boss ? 6.5 : 2.2, 0.45);
        this.game.vfx.landDust(p, cfg.boss ? 3.2 : 1.2, cfg.color);
        this.game.audio.slam();
        this.game.camShake(cfg.boss ? 0.75 : 0.14);
        this.game.onEnemySpawned(this);
      }
      this._animate(dt, time);
      return;
    }

    // 独立于状态的追击/受击计时
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (cfg.boss) this.chargeReady = Math.max(0, this.chargeReady - dt);

    const dx = player.pos.x - this.pos.x;
    const dz = player.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    this.moving = false;

    switch (this.state) {
      case 'chase': {
        if (!player.dead) {
          const targetYaw = Math.atan2(dx, dz);
          this.yaw = dampAngle(this.yaw, targetYaw, 9, dt);
          this.group.rotation.y = this.yaw;
          if (cfg.boss) {
            const enr = this.enraged;
            if (this.chargeReady <= 0 && this.cooldown <= 0 && dist > 8.2) {
              this._startCharge(player);
            } else if (dist <= (enr ? cfg.attackRange + 0.6 : cfg.attackRange) && this.cooldown <= 0) {
              this._startWindup(player);
            } else if (dist > cfg.attackRange * 0.72) {
              this._moveToward(dx, dz, dist, dt, enr ? 1.35 : 1.0);
              this.moving = true;
            }
          } else {
            if (dist <= cfg.attackRange && this.cooldown <= 0) {
              this._startWindup(player);
            } else if (dist > cfg.attackRange * 0.78) {
              this._moveToward(dx, dz, dist, dt, 1.0);
              this.moving = true;
            }
          }
        }
        break;
      }
      case 'windup': {
        this.stateT += dt;
        this._updateWarnObj(this.warn, clamp(this.stateT / this.windup, 0, 1));
        if (this.stateT >= this.windup) this._executeAttack(player);
        break;
      }
      case 'active': {
        this.stateT += dt;
        if (cfg.model === 'grunt' && this.stateT < cfg.active) {
          this.pos.x += Math.sin(this.yaw) * 4.2 * dt;
          this.pos.z += Math.cos(this.yaw) * 4.2 * dt;
        }
        if (this.stateT >= cfg.active) {
          this.state = 'recover';
          this.stateT = 0;
          this.cooldown = cfg.cooldown * (this.enraged ? 0.7 : 1);
          this._clearWarn();
        }
        break;
      }
      case 'recover': {
        this.stateT += dt;
        if (this.stateT >= cfg.recover * (this.enraged ? 0.8 : 1)) {
          this.state = 'chase';
          this.stateT = 0;
        }
        break;
      }
      case 'stagger': {
        this.stateT += dt;
        if (this.stateT >= this.staggerDur) {
          this.state = 'chase';
          this.stateT = 0;
        }
        break;
      }
      case 'roar': {
        this.stateT += dt;
        if (this.stateT >= 1.05) {
          this.state = 'chase';
          this.stateT = 0;
          this.cooldown = 0.5;
        }
        break;
      }
      case 'chargeWindup': {
        this.stateT += dt;
        if (this.chargeWarn) {
          const p = clamp(this.stateT / this.chargeWindup, 0, 1);
          this.chargeWarn.material.opacity = 0.18 + 0.34 * p + 0.1 * Math.sin(time * 26);
        }
        if (this.stateT >= this.chargeWindup) this._beginCharge();
        break;
      }
      case 'charge': {
        this.stateT += dt;
        const step = this.chargeSpeed * dt;
        this.pos.x += this.chargeDir.x * step;
        this.pos.z += this.chargeDir.z * step;
        this.chargeTravelled += step;
        this.trailTimer = (this.trailTimer ?? 0) - dt;
        if (this.trailTimer <= 0) {
          this.trailTimer = 0.05;
          this.game.vfx.hitSpark({ x: this.pos.x, y: this.baseY + 0.4, z: this.pos.z }, cfg.color, 3, 0.7);
        }
        if (!this.chargeHit) {
          const d = Math.hypot(player.pos.x - this.pos.x, player.pos.z - this.pos.z);
          if (d < cfg.radius + 1.05 && Math.abs(player.pos.y - this.baseY) < 2.5) {
            this.game.damagePlayer(cfg.damage * 1.1, this.pos);
            this.chargeHit = true;
          }
        }
        const p = this.platform;
        const r = cfg.radius + 0.2;
        let stopped = false;
        if (this.pos.x < p.minX + r || this.pos.x > p.maxX - r || this.pos.z < p.minZ + r || this.pos.z > p.maxZ - r) {
          stopped = true;
        }
        if (this.chargeTravelled >= this.chargeLen || this.stateT > 1.6) stopped = true;
        if (stopped) {
          this.clampToPlatform();
          this.state = 'recover';
          this.stateT = 0;
          this.cooldown = 1.2;
          this.chargeReady = this.enraged ? 4.0 : 6.5;
          this.game.vfx.shockwave({ x: this.pos.x, y: this.baseY, z: this.pos.z }, cfg.color, 4.2, 0.4);
          this.game.vfx.landDust({ x: this.pos.x, y: this.baseY, z: this.pos.z }, 2.2, cfg.color);
          this.game.camShake(0.4);
          this.game.audio.slam();
        }
        break;
      }
      default:
        break;
    }

    // 二阶段二连砸地
    if (this.followup) {
      this.followup.t -= dt;
      const f = this.followup;
      this._updateWarnObj(this.followWarn, clamp(1 - f.t / f.total, 0, 1));
      if (f.t <= 0) {
        this.followup = null;
        const d = Math.hypot(player.pos.x - f.center.x, player.pos.z - f.center.z);
        if (d <= f.radius + 0.25 && Math.abs(player.pos.y - this.baseY) < 2.5) {
          this.game.damagePlayer(cfg.damage * 0.7, f.center);
        }
        this.game.vfx.shockwave({ x: f.center.x, y: f.center.y, z: f.center.z }, cfg.color, f.radius * 1.4, 0.5);
        this.game.vfx.hitSpark({ x: f.center.x, y: f.center.y + 0.4, z: f.center.z }, cfg.color, 18, 1.2);
        this.game.camShake(0.5);
        this.game.audio.slam();
        this._clearFollowWarn();
      }
    }

    // 击退
    if (this.knockX !== 0 || this.knockZ !== 0) {
      this.pos.x += this.knockX * dt;
      this.pos.z += this.knockZ * dt;
      const decay = Math.exp(-6 * dt);
      this.knockX *= decay;
      this.knockZ *= decay;
      if (Math.abs(this.knockX) < 0.02) this.knockX = 0;
      if (Math.abs(this.knockZ) < 0.02) this.knockZ = 0;
    }

    this.clampToPlatform();
    this.group.position.set(this.pos.x, this.baseY, this.pos.z);
    this.group.rotation.y = this.yaw;

    this._animate(dt, time);
  }

  _moveToward(dx, dz, dist, dt, speedMul) {
    if (dist < 0.001) return;
    const sp = this.cfg.speed * speedMul;
    this.pos.x += (dx / dist) * sp * dt;
    this.pos.z += (dz / dist) * sp * dt;
  }

  _updateFlash(dt) {
    this.flashT = Math.max(0, this.flashT - dt);
    const flashing = this.flashT > 0;
    if (flashing !== this._flashing) {
      this._flashing = flashing;
      for (const m of this.mats) {
        if (!m.emissive) continue;
        if (flashing) {
          m.emissive.setRGB(0.9, 0.95, 1.0);
          m.emissiveIntensity = 0.5;
        } else {
          if (m.userData.baseEmissive) m.emissive.copy(m.userData.baseEmissive);
          m.emissiveIntensity = m.userData.baseEmissiveIntensity ?? 1;
          if (this.enraged && m === this.coreMat) m.emissive.set('#ffb347');
        }
      }
    }
    if (!flashing && this.coreMat) {
      this.coreMat.emissiveIntensity = (this.enraged ? 4.8 : 3.2) + Math.sin(this.time * 6.0) * 0.7;
    }
  }

  _animate(dt, time) {
    const rig = this.rig;
    if (!rig || !rig.Body) return;
    const cfg = this.cfg;
    const state = this.state;
    const rot = (node, x, y, z, lambda = 10) => {
      if (!node) return;
      node.rotation.x = damp(node.rotation.x, x, lambda, dt);
      node.rotation.y = damp(node.rotation.y, y, lambda, dt);
      node.rotation.z = damp(node.rotation.z, z, lambda, dt);
    };
    const body = rig.Body;

    if (cfg.model === 'grunt') {
      const ph = time * 11 + this.phase;
      const mv = this.moving && state === 'chase' ? 1 : 0.12;
      let bob = Math.sin(time * 6 + this.phase) * 0.035;
      let bodyX = 0.14;
      let armL = -0.15 + Math.sin(ph) * 0.25 * mv;
      let armR = -0.15 - Math.sin(ph) * 0.25 * mv;
      let armLZ = 0.08;
      let armRZ = -0.08;
      let headX = -0.05 + Math.sin(time * 3 + this.phase) * 0.05;
      let leg = Math.sin(ph) * 0.75 * mv;
      if (state === 'windup') {
        bodyX = -0.2; armL = armR = -2.45; armLZ = 0.35; armRZ = -0.35; headX = 0.15; bob = 0.06; leg = 0;
      } else if (state === 'active') {
        bodyX = 0.42; armL = armR = -0.55; armLZ = 0.05; armRZ = -0.05; headX = 0.15; leg = 0;
      } else if (state === 'recover') {
        bodyX = 0.25; armL = armR = -0.6; leg = 0;
      } else if (state === 'stagger') {
        bodyX = -0.32; armL = armR = 0.3; armLZ = 0.5; armRZ = -0.5; leg = 0;
      } else if (state === 'spawning') {
        armL = armR = -1.2; bodyX = 0.05; bob = 0; leg = 0;
      }
      rot(body, bodyX, 0, 0, 12);
      body.position.y = damp(body.position.y, this.bodyBase.y + bob, 12, dt);
      rot(rig.Head, headX, 0, 0, 8);
      rot(rig.ArmL, armL, 0, armLZ, 12);
      rot(rig.ArmR, armR, 0, armRZ, 12);
      rot(rig.LegL, leg, 0, 0, 12);
      rot(rig.LegR, -leg, 0, 0, 12);
    } else if (cfg.model === 'brute') {
      const ph = time * 5.2 + this.phase;
      const mv = this.moving && state === 'chase' ? 1 : 0.12;
      let bob = Math.abs(Math.sin(ph)) * 0.05;
      let bodyX = 0.1;
      let armL = -0.12 + Math.sin(ph) * 0.3 * mv;
      let armR = -0.12 - Math.sin(ph) * 0.3 * mv;
      let armLZ = 0.12;
      let armRZ = -0.12;
      let headX = 0;
      let leg = Math.sin(ph) * 0.55 * mv;
      if (state === 'windup') {
        bodyX = -0.2; armL = armR = -2.25; armLZ = 0.28; armRZ = -0.28; bob = 0.03; leg = 0; headX = 0.12;
      } else if (state === 'active') {
        bodyX = 0.38; armL = armR = -0.38; armLZ = 0.1; armRZ = -0.1; headX = 0.1; leg = 0;
      } else if (state === 'recover') {
        bodyX = 0.28; armL = armR = -0.5; leg = 0;
      } else if (state === 'stagger') {
        bodyX = -0.15; armL = armR = 0.25; leg = 0;
      } else if (state === 'spawning') {
        armL = armR = -1.0; bodyX = 0.02; leg = 0; bob = 0;
      }
      rot(body, bodyX, 0, 0, 8);
      body.position.y = damp(body.position.y, this.bodyBase.y + bob, 10, dt);
      rot(rig.Head, headX, 0, 0, 8);
      rot(rig.ArmL, armL, 0, armLZ, 10);
      rot(rig.ArmR, armR, 0, armRZ, 10);
      rot(rig.LegL, leg, 0, 0, 10);
      rot(rig.LegR, -leg, 0, 0, 10);
    } else {
      const ph = time * 4.6 + this.phase;
      const mv = this.moving && state === 'chase' ? 1 : 0.1;
      let bob = Math.abs(Math.sin(ph)) * 0.05;
      let bodyX = 0.05;
      let armL = -0.15 + Math.sin(ph) * 0.18 * mv;
      let armR = -0.15 - Math.sin(ph) * 0.18 * mv;
      let armLZ = 0.12;
      let armRZ = -0.12;
      let headX = 0;
      let leg = Math.sin(ph) * 0.42 * mv;
      if (state === 'windup') {
        bodyX = -0.16; armL = armR = -2.15; armLZ = 0.3; armRZ = -0.3; headX = 0.1; leg = 0; bob = 0.02;
      } else if (state === 'active') {
        bodyX = 0.36; armL = armR = -0.35; armLZ = 0.08; armRZ = -0.08; headX = 0.1; leg = 0;
      } else if (state === 'recover') {
        bodyX = 0.22; armL = armR = -0.5; leg = 0;
      } else if (state === 'chargeWindup') {
        bodyX = 0.2; armL = armR = 0.45; armLZ = 0.3; armRZ = -0.3; headX = -0.1; leg = 0;
      } else if (state === 'charge') {
        bodyX = 0.45; armL = armR = 0.6; armLZ = 0.35; armRZ = -0.35; headX = -0.2;
        leg = Math.sin(time * 18) * 0.7; bob = 0.02;
      } else if (state === 'roar') {
        bodyX = -0.18; armL = armR = -0.9; armLZ = 0.85; armRZ = -0.85; headX = 0.25; leg = 0;
      } else if (state === 'spawning') {
        armL = armR = -0.9; bodyX = 0; leg = 0; bob = 0;
      }
      rot(body, bodyX, 0, 0, 7);
      body.position.y = damp(body.position.y, this.bodyBase.y + bob, 8, dt);
      rot(rig.Head, headX, 0, 0, 6);
      rot(rig.ArmL, armL, 0, armLZ, 7);
      rot(rig.ArmR, armR, 0, armRZ, 7);
      rot(rig.LegL, leg, 0, 0, 9);
      rot(rig.LegR, -leg, 0, 0, 9);
      if (rig.Halo) {
        rig.Halo.rotation.y += dt * (this.enraged ? 3.4 : 1.3);
        rig.Halo.position.y = damp(rig.Halo.position.y, this.haloBaseY + Math.sin(time * 1.8) * 0.06, 6, dt);
      }
      if (rig.Core) {
        rig.Core.rotation.y += dt * 2.2;
        const s = 1 + Math.sin(time * 6) * 0.06 + (this.enraged ? 0.08 : 0);
        rig.Core.scale.setScalar(s);
      }
    }
  }
}
