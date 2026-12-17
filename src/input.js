/**
 * 键鼠输入：移动由主循环轮询，跳跃/攻击/闪身/暂停走事件回调。
 * test 模式下不请求鼠标锁定，方便自动化验证。
 */
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.game = null;
    this.keys = new Set();
    this.locked = false;
    this.dragging = false;
    this.noLock = false;
    this._bound = false;
  }

  bind() {
    if (this._bound) return;
    this._bound = true;
    const cv = this.canvas;

    window.addEventListener('keydown', (e) => {
      const g = this.game;
      if (!g) return;
      if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyJ', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.repeat) return;
      this.keys.add(e.code);

      if (g.phase === 'playing') {
        if (e.code === 'Space') g.onJumpPressed();
        else if (e.code === 'KeyJ') g.onAttackPressed();
        else if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') g.onDashPressed();
        else if (e.code === 'Escape' || e.code === 'KeyP') g.togglePause();
      } else if (e.code === 'Escape' || e.code === 'KeyP') {
        if (g.phase === 'paused') g.resume();
      }
      if (e.code === 'KeyM') g.toggleMute();
    });

    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.dragging = false;
    });

    cv.addEventListener('mousedown', (e) => {
      const g = this.game;
      if (!g) return;
      if (e.button === 0) {
        if (g.phase === 'playing') {
          if (!this.locked && !this.noLock) this.requestLock();
          g.onAttackPressed();
        }
      } else if (e.button === 2) {
        this.dragging = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) this.dragging = false;
    });

    cv.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('mousemove', (e) => {
      const g = this.game;
      if (!g) return;
      if (this.locked || this.dragging) {
        g.onLookDelta(e.movementX || 0, e.movementY || 0);
      }
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === cv;
      const was = this.locked;
      this.locked = locked;
      const g = this.game;
      if (!locked && was && !this.noLock && g && g.phase === 'playing') {
        g.pause();
      }
    });
  }

  requestLock() {
    if (this.noLock) return;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (err) {
      /* 浏览器不支持或拒绝时仍可用 Q/E 转动视角 */
    }
  }

  exitLock() {
    try {
      if (document.pointerLockElement) document.exitPointerLock();
    } catch (err) {
      /* ignore */
    }
  }

  clear() {
    this.keys.clear();
    this.dragging = false;
  }

  /** 读取移动输入：x 为屏幕右方向，z 为屏幕前方向（未乘相机朝向） */
  axis() {
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyW')) z += 1;
    if (this.keys.has('KeyS')) z -= 1;
    if (this.keys.has('KeyD')) x += 1;
    if (this.keys.has('KeyA')) x -= 1;
    const len = Math.hypot(x, z);
    return len > 0 ? { x: x / len, z: z / len, len: 1 } : { x: 0, z: 0, len: 0 };
  }
}
