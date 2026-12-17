import * as THREE from 'three';
import { clamp, damp, dampAngle, easeOutCubic, TAU } from './utils.js';

const PART_KEYS = [
  'Torso', 'Head', 'ArmL', 'ArmR', 'ForearmL', 'ForearmR',
  'ThighL', 'ThighR', 'ShinL', 'ShinR', 'CoatL', 'CoatR', 'Scarf', 'Sword',
];

const ATTACKS = [
  {
    id: 'slash1', vfx: 'horizontal', duration: 0.4, hitStart: 0.1, hitEnd: 0.2, chainAt: 0.25,
    radius: 2.9, arc: 2.45, damage: 22, knock: 3.4, lunge: 0.9, heavy: false, shake: 0.12, color: '#4feaff',
  },
  {
    id: 'slash2', vfx: 'vertical', duration: 0.44, hitStart: 0.1, hitEnd: 0.21, chainAt: 0.27,
    radius: 3.05, arc: 2.55, damage: 26, knock: 4.4, lunge: 1.0, heavy: false, shake: 0.14, color: '#8ff4ff',
  },
  {
    id: 'slash3', vfx: 'spin', duration: 0.68, hitStart: 0.16, hitEnd: 0.32, chainAt: 9,
    radius: 3.45, arc: TAU, damage: 44, knock: 9.0, lunge: 1.25, heavy: true, shake: 0.34, color: '#ff5fd8',
  },
];

const AIR_SLASH = {
  id: 'air', vfx: 'horizontal', duration: 0.36, hitStart: 0.08, hitEnd: 0.18, chainAt: 0.18,
  radius: 2.95, arc: 2.5, damage: 26, knock: 5.0, lunge: 0, heavy: false, shake: 0.12, color: '#7ff2ff', scale: 0.95,
};

function basePose() {
  return {
    hipsY: 0.98,
    Torso: [0.03, 0, 0],
    Head: [-0.02, 0, 0],
    ArmL: [-0.06, 0, 0.14],
    ArmR: [-0.22, 0.06, -0.12],
    ForearmL: [-0.38, 0, 0],
    ForearmR: [-1.0, 0, 0],
    ThighL: [0, 0, 0.03],
    ThighR: [0, 0, -0.03],
    ShinL: [0.1, 0, 0],
    ShinR: [0.1, 0, 0],
    CoatL: [0.12, 0, 0.02],
    CoatR: [0.12, 0, -0.02],
    Scarf: [0.08, 0, 0.05],
    Sword: [Math.PI / 2 + 0.06, 0, 0],
  };
}

function mixPose(a, b, k) {
  const out = { hipsY: a.hipsY + (b.hipsY - a.hipsY) * k };
  for (const key of PART_KEYS) {
    const av = a[key];
    const bv = b[key] || [0, 0, 0];
    out[key] = [av[0] + (bv[0] - av[0]) * k, av[1] + (bv[1] - av[1]) * k, av[2] + (bv[2] - av[2]) * k];
  }
  return out;
}

function horizontalAttackPoses(base) {
  const wind = basePose();
  wind.hipsY = 0.94;
  wind.Torso = [0.12, -0.62, 0];
  wind.Head = [-0.06, 0.34, 0];
  wind.ArmR = [-1.28, -1.5, -0.12];
  wind.ForearmR = [-0.22, 0, 0];
  wind.ArmL = [-0.5, 0.45, 0.62];
  wind.ForearmL = [-0.55, 0, 0];
  wind.ThighL = [0.18, -0.2, 0.06];
  wind.ThighR = [-0.28, 0.25, -0.06];
  wind.ShinL = [0.25, 0, 0];
  wind.ShinR = [0.3, 0, 0];
  wind.CoatL = [0.3, 0, 0.05];
  wind.CoatR = [0.2, 0, -0.08];
  wind.Scarf = [0.3, 0, 0.3];
  wind.Sword = [Math.PI / 2 + 0.02, 0, 0];

  const strike = basePose();
  strike.hipsY = 0.93;
  strike.Torso = [0.2, 0.58, 0];
  strike.Head = [-0.08, -0.32, 0];
  strike.ArmR = [-1.35, 1.0, -0.08];
  strike.ForearmR = [-0.08, 0, 0];
  strike.ArmL = [-0.4, 0.35, 0.45];
  strike.ForearmL = [-0.6, 0, 0];
  strike.ThighL = [-0.3, 0.2, 0.06];
  strike.ThighR = [0.25, -0.2, -0.06];
  strike.ShinL = [0.35, 0, 0];
  strike.ShinR = [0.2, 0, 0];
  strike.CoatL = [0.5, 0, 0.1];
  strike.CoatR = [0.35, 0, -0.12];
  strike.Scarf = [0.55, 0, -0.25];
  strike.Sword = [Math.PI / 2 + 0.02, 0, 0];
  return { wind, strike, base };
}

function verticalAttackPoses(base) {
  const wind = basePose();
  wind.hipsY = 0.93;
  wind.Torso = [0.22, 0.42, 0];
  wind.Head = [-0.1, -0.25, 0];
  wind.ArmR = [0.28, -0.45, -0.25];
  wind.ForearmR = [-0.85, 0, 0];
  wind.ArmL = [-0.5, 0.2, 0.35];
  wind.ForearmL = [-0.7, 0, 0];
  wind.ThighL = [0.2, 0.1, 0.05];
  wind.ThighR = [-0.3, -0.1, -0.05];
  wind.ShinL = [0.25, 0, 0];
  wind.ShinR = [0.4, 0, 0];
  wind.CoatL = [0.35, 0, 0.06];
  wind.CoatR = [0.3, 0, -0.06];
  wind.Scarf = [0.4, 0, 0.2];
  wind.Sword = [Math.PI / 2 + 0.25, 0, 0];

  const strike = basePose();
  strike.hipsY = 0.95;
  strike.Torso = [0.1, -0.45, 0];
  strike.Head = [-0.05, 0.28, 0];
  strike.ArmR = [-2.35, 0.18, -0.2];
  strike.ForearmR = [-0.12, 0, 0];
  strike.ArmL = [-0.7, -0.2, 0.4];
  strike.ForearmL = [-0.6, 0, 0];
  strike.ThighL = [-0.35, 0.1, 0.05];
  strike.ThighR = [0.3, -0.1, -0.05];
  strike.ShinL = [0.35, 0, 0];
  strike.ShinR = [0.2, 0, 0];
  strike.CoatL = [0.55, 0, 0.08];
  strike.CoatR = [0.5, 0, -0.08];
  strike.Scarf = [0.6, 0, -0.15];
  strike.Sword = [Math.PI / 2 + 0.02, 0, 0];
  return { wind, strike, base };
}

function spinAttackPoses(base) {
  const wind = basePose();
  wind.hipsY = 0.92;
  wind.Torso = [0.12, 0.45, 0];
  wind.Head = [-0.05, -0.2, 0];
  wind.ArmR = [-1.4, -0.1, -0.35];
  wind.ArmL = [-1.25, 0.1, 0.75];
  wind.ForearmR = [-0.12, 0, 0];
  wind.ForearmL = [-0.25, 0, 0];
  wind.ThighL = [0.1, 0.15, 0.08];
  wind.ThighR = [-0.2, -0.15, -0.08];
  wind.ShinL = [0.3, 0, 0];
  wind.ShinR = [0.35, 0, 0];
  wind.CoatL = [0.35, 0, 0.2];
  wind.CoatR = [0.35, 0, -0.2];
  wind.Scarf = [0.4, 0, 0.45];
  wind.Sword = [Math.PI / 2 + 0.02, 0, 0];

  const strike = mixPose(wind, basePose(), 0);
  strike.hipsY = 0.9;
  strike.Torso = [0.16, 0.1, 0];
  strike.ArmR = [-1.45, 0.1, -0.5];
  strike.ArmL = [-1.3, -0.1, 0.95];
  strike.CoatL = [0.7, 0, 0.25];
  strike.CoatR = [0.7, 0, -0.25];
  strike.Scarf = [0.8, 0, 0.3];
  return { wind, strike, base };
}

function airPose() {
  const p = basePose();
  p.hipsY = 0.98;
  p.Torso = [0.12, 0, 0];
  p.Head = [-0.08, 0, 0];
  p.ArmL = [-0.55, 0, 0.55];
  p.ForearmL = [-0.7, 0, 0];
  p.ArmR = [-0.7, -0.15, -0.35];
  p.ForearmR = [-0.55, 0, 0];
  p.Sword = [Math.PI / 2 + 0.1, 0, 0];
  p.ThighL = [-0.72, 0, 0.08];
  p.ShinL = [1.1, 0, 0];
  p.ThighR = [-0.18, 0, -0.08];
  p.ShinR = [0.7, 0, 0];
  p.CoatL = [0.9, 0, 0.05];
  p.CoatR = [0.9, 0, -0.05];
  p.Scarf = [1.05, 0, 0.1];
  return p;
}

function airSlashPoses() {
  const base = airPose();
  const h = horizontalAttackPoses(base);
  const wind = mixPose(base, h.wind, 0.85);
  wind.ThighL = [-0.62, 0, 0.08];
  wind.ShinL = [1.0, 0, 0];
  wind.ThighR = [-0.18, 0, -0.08];
  wind.ShinR = [0.72, 0, 0];
  wind.CoatL = [1.0, 0, 0.06];
  wind.CoatR = [1.0, 0, -0.06];
  wind.Scarf = [1.15, 0, 0.25];
  const strike = mixPose(base, h.strike, 0.92);
  strike.ThighL = [-0.5, 0, 0.08];
  strike.ShinL = [0.9, 0, 0];
  strike.ThighR = [-0.1, 0, -0.08];
  strike.ShinR = [0.65, 0, 0];
  strike.CoatL = [1.1, 0, 0.08];
  strike.CoatR = [1.1, 0, -0.08];
  strike.Scarf = [1.2, 0, -0.2];
  return { wind, strike, base };
}

function plungePose() {
  const p = basePose();
  p.hipsY = 0.98;
  p.Torso = [0.32, 0, 0];
  p.Head = [0.15, 0, 0];
  p.ArmR = [-0.5, 0.05, -0.08];
  p.ForearmR = [-0.15, 0, 0];
  p.Sword = [Math.PI / 2 + 0.05, 0, 0];
  p.ArmL = [-0.45, 0, 0.5];
  p.ForearmL = [-0.6, 0, 0];
  p.ThighL = [-0.35, 0, 0.08];
  p.ShinL = [0.75, 0, 0];
  p.ThighR = [0.15, 0, -0.08];
  p.ShinR = [0.45, 0, 0];
  p.CoatL = [1.35, 0, 0.06];
  p.CoatR = [1.35, 0, -0.06];
  p.Scarf = [1.5, 0, 0.1];
  return p;
}

function dashPose() {
  const p = basePose();
  p.hipsY = 0.9;
  p.Torso = [0.55, 0, 0];
  p.Head = [-0.35, 0, 0];
  p.ThighL = [-0.9, 0, 0.03];
  p.ShinL = [0.55, 0, 0];
  p.ThighR = [0.85, 0, -0.03];
  p.ShinR = [0.5, 0, 0];
  p.ArmL = [0.95, 0, 0.3];
  p.ForearmL = [-0.5, 0, 0];
  p.ArmR = [0.8, 0, -0.3];
  p.ForearmR = [-0.4, 0, 0];
  p.CoatL = [1.25, 0, 0.04];
  p.CoatR = [1.25, 0, -0.04];
  p.Scarf = [1.35, 0, 0.05];
  p.Sword = [Math.PI / 2 + 0.25, 0, 0];
  return p;
}

function hurtPose() {
  const p = basePose();
  p.hipsY = 0.94;
  p.Torso = [-0.3, 0.2, 0.05];
  p.Head = [-0.25, 0, 0];
  p.ArmL = [-0.2, 0, 0.8];
  p.ArmR = [-0.2, 0, -0.75];
  p.ForearmL = [-0.8, 0, 0];
  p.ForearmR = [-0.7, 0, 0];
  p.ThighL = [0.2, 0, 0.05];
  p.ThighR = [-0.2, 0, -0.05];
  p.ShinL = [0.3, 0, 0];
  p.ShinR = [0.35, 0, 0];
  p.CoatL = [-0.2, 0, 0.05];
  p.CoatR = [-0.2, 0, -0.05];
  p.Scarf = [-0.15, 0, 0.1];
  return p;
}

export class Player {
  constructor(game, heroScene) {
    this.game = game;
    this.group = new THREE.Group();
    this.visual = heroScene;
    this.group.add(this.visual);
    game.scene.add(this.group);

    this.rig = {};
    for (const name of ['Hips', 'Torso', 'Head', 'ArmL', 'ArmR', 'ForearmL', 'ForearmR', 'ThighL', 'ThighR', 'ShinL', 'ShinR', 'CoatL', 'CoatR', 'Scarf', 'Sword']) {
      this.rig[name] = this.visual.getObjectByName(name) || null;
    }
    for (const name of ['Torso', 'Head', 'ArmL', 'ArmR', 'ForearmL', 'ForearmR']) {
      if (this.rig[name]) this.rig[name].rotation.order = 'YXZ';
    }
    this.hipsBaseY = this.rig.Hips ? this.rig.Hips.position.y : 0.98;

    this.visual.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = false;
        if (o.material && o.material.isMeshStandardMaterial) {
          o.material.envMapIntensity = 1.7;
          if (o.material.emissiveIntensity > 1.2) o.material.emissiveIntensity *= 0.38;
        }
      }
    });

    this.maxHp = 100;
    this.hp = this.maxHp;
    this.pos = new THREE.Vector3(0, 0, -2.5);
    this.velX = 0;
    this.velZ = 0;
    this.velY = 0;
    this.knockX = 0;
    this.knockZ = 0;
    this.facing = 0;
    this.grounded = true;
    this.coyote = 0.12;
    this.jumpsUsed = 0;
    this.airSlashUsed = false;
    this.plungeUsed = false;
    this.attack = null;
    this.plunging = false;
    this.landLag = 0;
    this.dashTime = 0;
    this.dashDir = new THREE.Vector2(0, 1);
    this.dashCooldown = 0;
    this.dashDuration = 0.19;
    this.dashCooldownMax = 0.55;
    this.dashSpeed = 21;
    this._dashTrail = 0;
    this.invuln = 0;
    this.hurtTime = 0;
    this.dead = false;
    this.clock = 0;
    this.runPhase = 0;
    this.lastAttackEnd = -10;
    this.lastStep = -1;
    this.moveSpeed = 7.4;
    this.hasMove = false;
    this.inputDir = new THREE.Vector3();
    this._pose = basePose();
    this._lastPoseName = 'idle';
  }

  // ------------------------------------------------------------------ 状态重置
  resetAt(x, y, z, facing = 0, invuln = 0.9) {
    this.pos.set(x, y, z);
    this.velX = 0;
    this.velZ = 0;
    this.velY = 0;
    this.knockX = 0;
    this.knockZ = 0;
    this.facing = facing;
    this.grounded = true;
    this.coyote = 0.12;
    this.jumpsUsed = 0;
    this.airSlashUsed = false;
    this.plungeUsed = false;
    this.attack = null;
    this.plunging = false;
    this.landLag = 0;
    this.dashTime = 0;
    this.dashCooldown = 0;
    this.invuln = invuln;
    this.hurtTime = 0;
    this.dead = false;
    this.hp = this.maxHp;
    this.runPhase = 0;
    this.lastAttackEnd = -10;
    this.lastStep = -1;
    this.hasMove = false;
    this.group.position.copy(this.pos);
    this.group.rotation.y = facing;
    this.visual.rotation.y = 0;
    this._resetSpin();
  }

  heal(amount) {
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  // ------------------------------------------------------------------ 输入入口
  tryJump() {
    if (this.dead || this.game.phase !== 'playing' || this.hurtTime > 0 || this.landLag > 0 || this.plunging) return;
    if (this.attack && !this.attack.air) {
      if (this.attack.t < this.attack.def.hitStart) return;
      this.attack = null;
      this._resetSpin();
    }
    if (this.grounded || this.coyote > 0) {
      this.grounded = false;
      this.coyote = 0;
      this.velY = 11.8;
      this.jumpsUsed = 1;
      this.airSlashUsed = false;
      this.plungeUsed = false;
      if (this.attack && this.attack.air) {
        this.attack = null;
        this._resetSpin();
      }
      this.game.audio.jump();
      this.game.vfx.landDust(this.pos, 1.0, '#7fe9ff');
    } else if (this.jumpsUsed < 2) {
      this.velY = 10.8;
      this.jumpsUsed = 2;
      this.airSlashUsed = false;
      this.plungeUsed = false;
      this.attack = null;
      this._resetSpin();
      this.game.audio.doubleJump();
      this.game.vfx.shockwave({ x: this.pos.x, y: this.pos.y + 0.1, z: this.pos.z }, '#7fe9ff', 2.1, 0.3, 0.0);
      this.game.vfx.hitSpark({ x: this.pos.x, y: this.pos.y + 0.8, z: this.pos.z }, '#bff8ff', 8, 0.5);
    }
  }

  tryDash() {
    if (this.dead || this.game.phase !== 'playing' || this.hurtTime > 0 || this.landLag > 0 || this.plunging) return;
    if (this.dashCooldown > 0 || this.dashTime > 0) return;
    const mi = this.game.getMoveInput();
    let dx = mi.x;
    let dz = mi.z;
    if (mi.len < 0.1) {
      dx = Math.sin(this.facing);
      dz = Math.cos(this.facing);
    }
    const l = Math.hypot(dx, dz) || 1;
    this.dashDir.set(dx / l, dz / l);
    this.dashTime = this.dashDuration;
    this.dashCooldown = this.dashCooldownMax;
    this._dashTrail = 0;
    this.facing = Math.atan2(this.dashDir.x, this.dashDir.y);
    this.attack = null;
    this._resetSpin();
    this.invuln = Math.max(this.invuln, this.dashDuration + 0.08);
    this.game.audio.dash();
    this.game.vfx.dashBurst({ x: this.pos.x, y: this.pos.y, z: this.pos.z }, '#35f2ff');
  }

  tryAttack() {
    if (this.dead || this.game.phase !== 'playing' || this.hurtTime > 0 || this.landLag > 0 || this.plunging) return;
    if (this.dashTime > 0) return;

    if (!this.grounded) {
      if (this.attack && this.attack.air) {
        if (this.attack.t >= this.attack.def.hitStart * 0.7 && !this.plungeUsed) {
          this.attack = null;
          this._resetSpin();
          this.startPlunge();
        } else {
          this.attack.queued = true;
        }
        return;
      }
      if (!this.airSlashUsed) {
        this.startAirSlash();
      } else if (!this.plungeUsed) {
        this.startPlunge();
      }
      return;
    }

    if (this.attack && !this.attack.air) {
      this.attack.queued = true;
      return;
    }
    if (this.attack && this.attack.air) {
      this.attack = null;
      this._resetSpin();
    }
    let step = 0;
    if (this.clock - this.lastAttackEnd < 0.75 && this.lastStep >= 0 && this.lastStep < 2) {
      step = this.lastStep + 1;
    }
    this.startAttack(step);
  }

  // ------------------------------------------------------------------ 出招
  _softLockYaw(range) {
    const g = this.game;
    const target = g.findSoftTarget(this.pos, this.facing, range);
    if (target) return Math.atan2(target.pos.x - this.pos.x, target.pos.z - this.pos.z);
    const mi = g.getMoveInput();
    if (mi.len > 0.1) return Math.atan2(mi.x, mi.z);
    return this.facing;
  }

  startAttack(step) {
    const def = ATTACKS[step];
    this._resetSpin();
    this.attack = { def, t: 0, hitStarted: false, hitSet: new Set(), step, air: false, queued: false };
    this.lastStep = step;
    this.velX = 0;
    this.velZ = 0;
    this.plunging = false;
    this.facing = this._softLockYaw(7.0);
    this.group.rotation.y = this.facing;
  }

  startAirSlash() {
    this._resetSpin();
    this.attack = { def: AIR_SLASH, t: 0, hitStarted: false, hitSet: new Set(), step: -1, air: true, queued: false };
    this.airSlashUsed = true;
    this.velY = Math.max(this.velY, 2.2);
    this.facing = this._softLockYaw(7.0);
    this.group.rotation.y = this.facing;
  }

  startPlunge() {
    this._resetSpin();
    this.attack = null;
    this.plunging = true;
    this.plungeUsed = true;
    this.airSlashUsed = true;
    this.velY = -34;
    this.velX *= 0.25;
    this.velZ *= 0.25;
    this.landLag = 0;
    this.facing = this._softLockYaw(6.5);
    this.group.rotation.y = this.facing;
    this.game.audio.slash(2);
    this.game.camShake(0.12);
  }

  endAttack() {
    if (this.attack && !this.attack.air && this.attack.step >= 0) {
      this.lastAttackEnd = this.clock;
    }
    this.attack = null;
    this._resetSpin();
  }

  _resetSpin() {
    if (this.visual) this.visual.rotation.y = 0;
  }

  _onSlashStart(def) {
    const g = this.game;
    g.audio.slash(def.vfx === 'spin' ? 2 : def.vfx === 'vertical' ? 1 : 0);
    const pos = new THREE.Vector3(this.pos.x, this.pos.y + 1.15, this.pos.z);
    g.vfx.slash({
      position: pos,
      yaw: this.facing,
      kind: def.vfx,
      color: def.color,
      scale: def.scale || 1,
    });
    if (def.heavy) g.camShake(0.16);
  }

  // ------------------------------------------------------------------ 受伤
  hurt(amount, fromPos) {
    if (this.dead || this.invuln > 0 || this.game.phase !== 'playing') return false;
    this.hp = Math.max(0, this.hp - amount);
    this.invuln = 0.95;
    this.hurtTime = 0.3;
    this.attack = null;
    this._resetSpin();
    this.plunging = false;
    this.dashTime = 0;
    const dx = this.pos.x - (fromPos ? fromPos.x : this.pos.x - Math.sin(this.facing));
    const dz = this.pos.z - (fromPos ? fromPos.z : this.pos.z - Math.cos(this.facing));
    const l = Math.hypot(dx, dz) || 1;
    this.knockX = (dx / l) * 6.5;
    this.knockZ = (dz / l) * 6.5;
    this.velX = 0;
    this.velZ = 0;
    const g = this.game;
    g.audio.hurt();
    g.hud.damageFlash();
    g.camShake(0.38);
    g.hitstop(0.05);
    g.hud.addDamage(new THREE.Vector3(this.pos.x, this.pos.y + 2.05, this.pos.z), `-${Math.round(amount)}`, 'hurt');
    g.stats.damageTaken += amount;
    g.refreshVitals();
    if (this.hp <= 0) {
      this.dead = true;
      g.onPlayerDeath();
    }
    return true;
  }

  // ------------------------------------------------------------------ 每帧更新
  update(dt, controls) {
    this.clock += dt;
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtTime = Math.max(0, this.hurtTime - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);

    if (this.dead) {
      this.velY -= 30 * dt;
      this.pos.y += this.velY * dt;
      this.group.position.copy(this.pos);
      this.animate(dt);
      return;
    }

    if (this.landLag > 0) this.landLag = Math.max(0, this.landLag - dt);
    const g = this.game;
    const canControl = g.phase === 'playing';
    const wantMove = canControl && controls.hasMove && this.hurtTime <= 0 && this.landLag <= 0 && !this.plunging;
    this.hasMove = wantMove;
    this.inputDir.copy(controls.moveDir);

    // 闪身位移
    if (this.dashTime > 0) {
      this.dashTime = Math.max(0, this.dashTime - dt);
      this.pos.x += this.dashDir.x * this.dashSpeed * dt;
      this.pos.z += this.dashDir.y * this.dashSpeed * dt;
      this.velX = 0;
      this.velZ = 0;
      this.knockX *= Math.exp(-10 * dt);
      this.knockZ *= Math.exp(-10 * dt);
      this._dashTrail -= dt;
      if (this._dashTrail <= 0) {
        this._dashTrail = 0.045;
        g.vfx.hitSpark({ x: this.pos.x, y: this.pos.y + 0.95, z: this.pos.z }, '#35f2ff', 3, 0.4);
      }
    } else if (this.attack) {
      this.velX = 0;
      this.velZ = 0;
      this.knockX *= Math.exp(-12 * dt);
      this.knockZ *= Math.exp(-12 * dt);
      this.pos.x += this.knockX * dt;
      this.pos.z += this.knockZ * dt;
    } else {
      const speed = this.moveSpeed;
      const tx = wantMove ? this.inputDir.x * speed : 0;
      const tz = wantMove ? this.inputDir.z * speed : 0;
      const accel = this.grounded ? 15 : 6;
      this.velX = damp(this.velX, tx, accel, dt);
      this.velZ = damp(this.velZ, tz, accel, dt);
      this.pos.x += (this.velX + this.knockX) * dt;
      this.pos.z += (this.velZ + this.knockZ) * dt;
      this.knockX *= Math.exp(-7 * dt);
      this.knockZ *= Math.exp(-7 * dt);
      if (wantMove) {
        const yaw = Math.atan2(this.inputDir.x, this.inputDir.z);
        this.facing = dampAngle(this.facing, yaw, 14, dt);
      }
    }

    // 攻击状态机
    if (this.attack) {
      const at = this.attack;
      const def = at.def;
      at.t += dt;
      if (!at.hitStarted && at.t >= def.hitStart) {
        at.hitStarted = true;
        this._onSlashStart(def);
      }
      if (at.hitStarted && at.t >= def.hitStart && at.t <= def.hitEnd) {
        g.damageEnemies({
          origin: this.pos,
          yaw: this.facing,
          radius: def.radius,
          arc: def.arc,
          damage: def.damage,
          knock: def.knock,
          hitSet: at.hitSet,
          heavy: !!def.heavy,
          shake: def.shake || 0.12,
        });
      }
      if (!at.air && at.t < def.hitEnd) {
        const stepDist = (def.lunge / def.hitEnd) * dt;
        this.pos.x += Math.sin(this.facing) * stepDist;
        this.pos.z += Math.cos(this.facing) * stepDist;
      }
      if (def.vfx === 'spin') {
        if (at.t <= def.hitEnd) {
          const k = clamp((at.t - def.hitStart) / (def.hitEnd - def.hitStart), 0, 1);
          this.visual.rotation.y = -easeOutCubic(k) * TAU;
        } else {
          this.visual.rotation.y = 0;
        }
      }
      if (at.queued && at.t >= def.chainAt) {
        at.queued = false;
        if (at.air) {
          if (!this.grounded && !this.plungeUsed) {
            this.attack = null;
            this._resetSpin();
            this.startPlunge();
          }
        } else if (at.step < 2) {
          this.startAttack(at.step + 1);
        }
      }
      if (this.attack === at && at.t >= def.duration) {
        this.endAttack();
      }
    }

    // 水平边界 -> 地面判定
    if (this.grounded) {
      const plat = g.world.platformAt(this.pos.x, this.pos.z);
      if (plat && Math.abs(plat.y - this.pos.y) <= 0.7) {
        this.pos.y = plat.y;
        this.velY = 0;
        this.coyote = 0.12;
      } else {
        this.grounded = false;
        this.coyote = 0.1;
        this.velY = Math.min(0, this.velY);
      }
    }
    if (!this.grounded) {
      this.velY -= 30 * dt;
      const minV = this.plunging ? -48 : -42;
      if (this.velY < minV) this.velY = minV;
      const prevY = this.pos.y;
      this.pos.y += this.velY * dt;
      if (this.coyote > 0) this.coyote -= dt;
      if (this.velY <= 0) {
        const plat = g.world.platformAt(this.pos.x, this.pos.z);
        if (plat && prevY >= plat.y - 0.02 && this.pos.y <= plat.y + 0.02) {
          this._land(plat);
        }
      }
    } else {
      const plat = g.world.platformAt(this.pos.x, this.pos.z);
      if (plat) this.pos.y = plat.y;
    }

    // 位置同步
    this.group.position.copy(this.pos);
    this.group.rotation.y = this.facing;

    if (this.grounded && this.hasMove && !this.attack && this.dashTime <= 0 && !this.plunging) {
      this.runPhase += dt * 11.5;
    }
    if (!this.attack || this.attack.def.vfx !== 'spin') {
      this.visual.rotation.y = damp(this.visual.rotation.y, 0, 22, dt);
    }

    this.animate(dt);
  }

  _land(plat) {
    this.pos.y = plat.y;
    this.velY = 0;
    this.grounded = true;
    this.coyote = 0.12;
    this.jumpsUsed = 0;
    this.airSlashUsed = false;
    this.plungeUsed = false;
    const g = this.game;
    if (this.plunging) {
      this.plunging = false;
      this.attack = null;
      this._resetSpin();
      this.landLag = 0.3;
      g.onPlayerLanded(this, true);
    } else {
      if (this.attack && this.attack.air) {
        this.attack = null;
        this._resetSpin();
      }
      g.onPlayerLanded(this, false);
    }
  }

  // ------------------------------------------------------------------ 动画
  _buildPose(dt) {
    const t = this.clock;
    const base = basePose();
    base.hipsY = this.hipsBaseY + Math.sin(t * 2.0) * 0.012;
    base.Torso[0] += Math.sin(t * 2.0) * 0.015;
    base.Head[1] += Math.sin(t * 0.7) * 0.05;
    base.Scarf[0] += Math.sin(t * 1.6) * 0.07;
    base.CoatL[0] += Math.sin(t * 1.4) * 0.03;
    base.CoatR[0] += Math.sin(t * 1.4 + 0.8) * 0.03;
    let pose = base;
    let lambda = 14;

    if (this.attack) {
      const at = this.attack;
      const def = at.def;
      const hs = def.hitStart;
      const he = def.hitEnd;
      let sets;
      if (at.air) sets = airSlashPoses();
      else if (def.vfx === 'vertical') sets = verticalAttackPoses(base);
      else if (def.vfx === 'spin') sets = spinAttackPoses(base);
      else sets = horizontalAttackPoses(base);
      if (at.t < hs) {
        pose = mixPose(sets.base, sets.wind, easeOutCubic(at.t / hs));
      } else if (at.t < he) {
        pose = mixPose(sets.wind, sets.strike, easeOutCubic((at.t - hs) / (he - hs)));
      } else {
        pose = mixPose(sets.strike, sets.base, easeOutCubic(clamp((at.t - he) / Math.max(0.01, def.duration - he), 0, 1)));
      }
      lambda = 30;
    } else if (this.plunging) {
      pose = plungePose();
      lambda = 22;
    } else if (this.dashTime > 0) {
      pose = dashPose();
      lambda = 26;
    } else if (this.hurtTime > 0) {
      pose = hurtPose();
      lambda = 26;
    } else if (this.dead) {
      const dp = basePose();
      dp.hipsY = 0.35;
      dp.Torso = [1.05, 0.25, 0.25];
      dp.Head = [0.35, 0.2, 0];
      dp.ArmL = [-0.2, 0, 1.0];
      dp.ArmR = [-0.1, 0, -0.9];
      dp.ForearmL = [-0.3, 0, 0];
      dp.ForearmR = [-0.3, 0, 0];
      dp.ThighL = [-0.3, 0, 0.2];
      dp.ShinL = [0.9, 0, 0];
      dp.ThighR = [0.3, 0, -0.2];
      dp.ShinR = [0.6, 0, 0];
      dp.CoatL = [0.2, 0, 0.3];
      dp.CoatR = [0.2, 0, -0.3];
      pose = dp;
      lambda = 10;
    } else if (!this.grounded) {
      pose = airPose();
      if (this.velY < -4) {
        pose.ArmL[0] -= 0.2;
        pose.ArmR[0] -= 0.15;
        pose.ThighL[0] += 0.18;
        pose.Scarf[0] += 0.2;
      }
      lambda = 12;
    } else if (this.hasMove || Math.hypot(this.velX, this.velZ) > 0.8) {
      const p = this.runPhase;
      pose = basePose();
      pose.hipsY = this.hipsBaseY + Math.abs(Math.sin(p)) * 0.045;
      pose.Torso = [0.2, Math.sin(p) * 0.09, 0];
      pose.Head = [-0.14, -Math.sin(p) * 0.07, 0];
      pose.ThighL = [-Math.sin(p) * 0.95, 0, 0.035];
      pose.ThighR = [Math.sin(p) * 0.95, 0, -0.035];
      pose.ShinL = [0.2 + Math.max(0, Math.sin(p - 1.9)) * 1.05, 0, 0];
      pose.ShinR = [0.2 + Math.max(0, Math.sin(p - 1.9 + Math.PI)) * 1.05, 0, 0];
      pose.ArmL = [Math.sin(p) * 0.85, 0, 0.16];
      pose.ForearmL = [-0.7 - Math.max(0, Math.sin(p)) * 0.45, 0, 0];
      pose.ArmR = [-0.36 - Math.sin(p) * 0.3, 0.06, -0.14];
      pose.ForearmR = [-0.98, 0, 0];
      pose.CoatL = [0.55 + 0.1 * Math.sin(p * 2), 0, 0.04];
      pose.CoatR = [0.55 - 0.1 * Math.sin(p * 2), 0, -0.04];
      pose.Scarf = [0.66 + 0.12 * Math.sin(p * 2), 0, 0.08];
      pose.Sword = [Math.PI / 2 + 0.12, 0, 0];
      lambda = 18;
    }
    return { pose, lambda };
  }

  animate(dt) {
    const { pose, lambda } = this._buildPose(dt);
    const rig = this.rig;
    if (rig.Hips) rig.Hips.position.y = damp(rig.Hips.position.y, pose.hipsY, 16, dt);
    for (const key of PART_KEYS) {
      const node = rig[key];
      const target = pose[key];
      if (!node || !target) continue;
      node.rotation.x = damp(node.rotation.x, target[0], lambda, dt);
      node.rotation.y = damp(node.rotation.y, target[1], lambda, dt);
      node.rotation.z = damp(node.rotation.z, target[2], lambda, dt);
    }
  }
}
