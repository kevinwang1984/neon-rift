import * as THREE from 'three';
import { clamp, formatTime, randRange } from './utils.js';

const _v = new THREE.Vector3();

export class HUD {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.screens = {
      loading: $('screen-loading'),
      title: $('screen-title'),
      pause: $('screen-pause'),
      defeat: $('screen-defeat'),
      victory: $('screen-victory'),
    };
    this.el = {
      loadingFill: $('loading-fill'),
      loadingText: $('loading-text'),
      bestRecord: $('best-record'),
      hud: $('hud'),
      hpFill: $('hp-fill'),
      hpText: $('hp-text'),
      dashFill: $('dash-fill'),
      dashText: $('dash-text'),
      objMain: $('obj-main'),
      objSub: $('obj-sub'),
      pips: $('zone-pips'),
      statTime: $('stat-time'),
      statKills: $('stat-kills'),
      comboBox: $('combo-box'),
      comboNum: $('combo-num'),
      announce: $('announce'),
      enemyBars: $('enemy-bars'),
      bossBar: $('boss-bar'),
      bossFill: $('boss-fill'),
      bossPhase: $('boss-phase'),
      hintBar: $('hint-bar'),
      damageFlash: $('damage-flash'),
      respawnFlash: $('respawn-flash'),
      damageLayer: $('damage-layer'),
      defeatStats: $('defeat-stats'),
      victoryStats: $('victory-stats'),
      btnMute: $('btn-mute'),
    };
    this.bars = new Map();
    this.numbers = [];
    this._announceTimer = null;
    this._flashTimer = null;
    this._respawnTimer = null;
    this._pipKey = '';
  }

  // ------------------------------------------------------------ 加载与标题
  setLoading(pct, text) {
    if (this.el.loadingFill) this.el.loadingFill.style.width = `${clamp(pct, 0, 100)}%`;
    if (text && this.el.loadingText) this.el.loadingText.textContent = text;
  }

  hideLoading() {
    this.screens.loading.classList.add('hidden');
  }

  showTitle(bestText) {
    this.hideAllScreens();
    this.screens.title.classList.remove('hidden');
    if (bestText !== undefined) this.setBestRecord(bestText);
    if (this.el.hud) this.el.hud.classList.add('hidden');
  }

  hideTitle() {
    this.screens.title.classList.add('hidden');
  }

  setBestRecord(text) {
    if (this.el.bestRecord) this.el.bestRecord.textContent = text;
  }

  hideAllScreens() {
    for (const key of ['title', 'pause', 'defeat', 'victory']) this.screens[key].classList.add('hidden');
  }

  // ------------------------------------------------------------ 游戏内 HUD
  showHUD(show) {
    this.el.hud.classList.toggle('hidden', !show);
  }

  resetRun() {
    this.clearEnemyBars();
    this.clearNumbers();
    this.el.comboBox.classList.add('hidden');
    this.el.bossBar.classList.add('hidden');
    this.el.announce.classList.remove('show');
    this.el.announce.innerHTML = '';
    this.el.damageFlash.classList.remove('show');
    this.el.respawnFlash.classList.remove('show');
    this.el.hintBar.classList.remove('dim');
    this._pipKey = '';
    this.setHP(100, 100);
    this.setDash(1, true);
    this.setTime(0);
    this.setKills(0);
  }

  setHP(hp, max) {
    const ratio = clamp(hp / max, 0, 1);
    this.el.hpFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    this.el.hpText.textContent = `${Math.max(0, Math.ceil(hp))} / ${max}`;
  }

  setDash(ratio, ready) {
    this.el.dashFill.style.width = `${(clamp(ratio, 0, 1) * 100).toFixed(1)}%`;
    this.el.dashText.textContent = ready ? '就绪' : '冷却中';
  }

  setTime(sec) {
    this.el.statTime.textContent = formatTime(sec);
  }

  setKills(n) {
    this.el.statKills.textContent = String(n);
  }

  setCombo(n, alpha = 1) {
    if (n >= 2) {
      this.el.comboBox.classList.remove('hidden');
      this.el.comboBox.classList.toggle('fade', alpha < 0.35);
      this.el.comboNum.textContent = String(n);
    } else {
      this.el.comboBox.classList.add('hidden');
    }
  }

  setObjective(main, sub) {
    this.el.objMain.textContent = main;
    this.el.objSub.textContent = sub;
  }

  setPips(list) {
    const key = list.map((p) => `${p.id}:${p.state}`).join('|');
    if (key !== this._pipKey) {
      this._pipKey = key;
      this.el.pips.innerHTML = '';
      for (const p of list) {
        const d = document.createElement('div');
        d.className = `pip ${p.boss ? 'boss' : ''} ${p.state}`;
        d.title = p.name || p.id;
        this.el.pips.appendChild(d);
      }
    }
  }

  setBoss(visible, ratio = 1, phaseText = '第一阶段') {
    this.el.bossBar.classList.toggle('hidden', !visible);
    if (visible) {
      this.el.bossFill.style.width = `${(clamp(ratio, 0, 1) * 100).toFixed(1)}%`;
      this.el.bossPhase.textContent = phaseText;
    }
  }

  announce(main, sub = '', kind = '', long = false) {
    const el = this.el.announce;
    el.innerHTML = '';
    const m = document.createElement('div');
    m.className = `announce-main ${kind}`;
    m.textContent = main;
    el.appendChild(m);
    if (sub) {
      const s = document.createElement('div');
      s.className = 'announce-sub';
      s.textContent = sub;
      el.appendChild(s);
    }
    el.classList.remove('show', 'long');
    void el.offsetWidth;
    el.classList.add('show');
    if (long) el.classList.add('long');
    if (this._announceTimer) clearTimeout(this._announceTimer);
    this._announceTimer = setTimeout(() => {
      el.classList.remove('show', 'long');
    }, long ? 2800 : 2000);
  }

  dimHints() {
    this.el.hintBar.classList.add('dim');
  }

  setMute(muted) {
    this.el.btnMute.classList.toggle('muted', muted);
  }

  // ------------------------------------------------------------ 伤害飘字
  addDamage(worldPos, text, kind = 'normal') {
    const el = document.createElement('div');
    el.className = `dmg-num ${kind === 'normal' ? '' : kind}`;
    el.textContent = text;
    el.style.opacity = '0';
    this.el.damageLayer.appendChild(el);
    this.numbers.push({
      el,
      pos: worldPos.clone(),
      life: 0.9,
      maxLife: 0.9,
      ox: randRange(-22, 22),
      scale: kind === 'crit' ? 1.15 : 1,
    });
  }

  clearNumbers() {
    for (const n of this.numbers) n.el.remove();
    this.numbers.length = 0;
  }

  updateNumbers(dt, camera, width, height) {
    for (let i = this.numbers.length - 1; i >= 0; i--) {
      const n = this.numbers[i];
      n.life -= dt;
      if (n.life <= 0) {
        n.el.remove();
        this.numbers.splice(i, 1);
        continue;
      }
      _v.copy(n.pos).project(camera);
      if (_v.z > 1 || _v.z < -1) {
        n.el.style.opacity = '0';
        continue;
      }
      const x = (_v.x * 0.5 + 0.5) * width + n.ox;
      const k = 1 - n.life / n.maxLife;
      const y = (-_v.y * 0.5 + 0.5) * height - 14 - k * 62;
      const op = Math.min(1, n.life / 0.28);
      const sc = n.scale * (1 + 0.28 * (1 - Math.min(1, k * 4)));
      n.el.style.opacity = op.toFixed(3);
      n.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${sc.toFixed(3)})`;
    }
  }

  // ------------------------------------------------------------ 敌人血条
  createEnemyBar(enemy, name) {
    if (this.bars.has(enemy.id)) return;
    const el = document.createElement('div');
    el.className = `enemy-bar ${enemy.type === 'boss' ? 'boss-type' : ''}`;
    el.style.display = 'none';
    const fill = document.createElement('div');
    fill.className = 'fill';
    el.appendChild(fill);
    if (name) {
      const nm = document.createElement('div');
      nm.className = 'bar-name';
      nm.textContent = name;
      el.appendChild(nm);
    }
    this.el.enemyBars.appendChild(el);
    this.bars.set(enemy.id, { el, fill, lastPct: -1 });
  }

  updateEnemyBar(enemy, camera, width, height) {
    const entry = this.bars.get(enemy.id);
    if (!entry) return;
    if (!enemy.alive() || enemy.state === 'spawning' || enemy.type === 'boss') {
      entry.el.style.display = 'none';
      return;
    }
    enemy.getBarAnchor(_v);
    _v.project(camera);
    if (_v.z > 1 || _v.z < -1 || _v.x < -1.1 || _v.x > 1.1 || _v.y < -1.15 || _v.y > 1.15) {
      entry.el.style.display = 'none';
      return;
    }
    const x = (_v.x * 0.5 + 0.5) * width;
    const y = (-_v.y * 0.5 + 0.5) * height;
    entry.el.style.display = 'block';
    entry.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    const pct = Math.max(0, Math.min(100, (enemy.hp / enemy.maxHp) * 100));
    if (entry.lastPct !== pct) {
      entry.lastPct = pct;
      entry.fill.style.width = `${pct.toFixed(1)}%`;
    }
  }

  removeEnemyBar(enemy) {
    const entry = this.bars.get(enemy.id);
    if (entry) {
      entry.el.remove();
      this.bars.delete(enemy.id);
    }
  }

  clearEnemyBars() {
    for (const entry of this.bars.values()) entry.el.remove();
    this.bars.clear();
  }

  // ------------------------------------------------------------ 受击 / 重生反馈
  damageFlash() {
    const el = this.el.damageFlash;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    if (this._flashTimer) clearTimeout(this._flashTimer);
    this._flashTimer = setTimeout(() => el.classList.remove('show'), 380);
  }

  respawnFlash(ms = 680) {
    const el = this.el.respawnFlash;
    el.classList.add('show');
    if (this._respawnTimer) clearTimeout(this._respawnTimer);
    this._respawnTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  // ------------------------------------------------------------ 弹层
  showPause(show) {
    this.screens.pause.classList.toggle('hidden', !show);
  }

  _renderStats(container, cells) {
    container.innerHTML = '';
    for (const [label, value] of cells) {
      const d = document.createElement('div');
      d.className = 'stat-cell';
      const s = document.createElement('span');
      s.textContent = label;
      const b = document.createElement('b');
      b.textContent = value;
      d.appendChild(s);
      d.appendChild(b);
      container.appendChild(d);
    }
  }

  showDefeat(stats) {
    this.hideAllScreens();
    this._renderStats(this.el.defeatStats, [
      ['用时', formatTime(stats.time)],
      ['击杀', `${stats.kills}`],
      ['最高连斩', `×${stats.maxCombo}`],
      ['抵达区域', stats.region || '—'],
    ]);
    this.screens.defeat.classList.remove('hidden');
  }

  showVictory(stats) {
    this.hideAllScreens();
    this._renderStats(this.el.victoryStats, [
      ['通关用时', formatTime(stats.time)],
      ['击杀', `${stats.kills}`],
      ['最高连斩', `×${stats.maxCombo}`],
      ['承受伤害', `${Math.round(stats.damageTaken)}`],
      ['坠崖次数', `${stats.falls}`],
      ['评级', stats.rank],
    ]);
    this.screens.victory.classList.remove('hidden');
  }
}
