import * as THREE from 'three';
import {
  canvasTexture,
  clamp,
  easeOutCubic,
  hexToRgba,
  randRange,
  TAU,
} from './utils.js';

const _v = new THREE.Vector3();

/**
 * 场景世界：楼顶平台数据、灯光、天空、雨、霓虹广告牌、屏障、存档信标、
 * 远景飞车与飞行器。平台碰撞采用与关卡 JSON 一致的矩形范围。
 */
export class World {
  constructor({ scene, camera, renderer, data, levelScene, quality = 'high' }) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.data = data;
    this.quality = quality;

    this.platforms = data.platforms.map((p) => ({
      ...p,
      minX: p.x - p.w / 2,
      maxX: p.x + p.w / 2,
      minZ: p.z - p.d / 2,
      maxZ: p.z + p.d / 2,
    }));
    this.platformById = new Map(this.platforms.map((p) => [p.id, p]));

    this.level = levelScene;
    this.scene.add(levelScene);
    this.time = 0;
    this.screens = [];
    this.gates = new Map();
    this.beacons = new Map();
    this.traffic = [];
    this.holos = [];

    this._prepareLevelMeshes();
    this._setupScreens();
    this._setupLights();
    this._setupSky();
    this._setupRain();
    this._setupTraffic();
    this._setupGates();
    this._setupBeacons();
    this._setupHoloSigns();
  }

  // ------------------------------------------------------------------ 关卡网格
  _prepareLevelMeshes() {
    this.level.traverse((o) => {
      if (o.isMesh) {
        o.receiveShadow = this.quality !== 'low';
        o.castShadow = false;
        if (o.material && o.material.isMeshStandardMaterial) {
          o.material.envMapIntensity = 0.85;
          if (o.material.emissiveIntensity > 1.2) o.material.emissiveIntensity *= 0.38;
        }
      }
    });
  }

  _makeSignTexture(text, sub, hex) {
    return canvasTexture(1024, 556, (ctx, w, h) => {
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#05070f');
      bg.addColorStop(0.5, '#100a22');
      bg.addColorStop(1, '#04050b');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // 网格
      ctx.strokeStyle = hexToRgba(hex, 0.12);
      ctx.lineWidth = 1;
      for (let x = 0; x <= w; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y += 64) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // 底部斜纹警戒带
      ctx.save();
      ctx.beginPath();
      ctx.rect(40, h - 72, w - 80, 26);
      ctx.clip();
      ctx.fillStyle = hexToRgba(hex, 0.35);
      for (let x = -60; x < w + 60; x += 44) {
        ctx.beginPath();
        ctx.moveTo(x, h - 46);
        ctx.lineTo(x + 26, h - 46);
        ctx.lineTo(x + 48, h - 72);
        ctx.lineTo(x + 22, h - 72);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 边框
      ctx.strokeStyle = hex;
      ctx.lineWidth = 9;
      ctx.shadowColor = hex;
      ctx.shadowBlur = 30;
      ctx.strokeRect(24, 24, w - 48, h - 48);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(38, 38, w - 76, h - 76);

      // 角标
      ctx.fillStyle = hex;
      ctx.fillRect(24, 24, 92, 12);
      ctx.fillRect(w - 116, h - 36, 92, 12);
      ctx.fillRect(24, 24, 12, 70);
      ctx.fillRect(w - 36, h - 94, 12, 70);

      // 顶部小字
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = '700 22px "Bahnschrift", "Segoe UI", sans-serif';
      ctx.fillStyle = hexToRgba('#ffffff', 0.62);
      ctx.fillText('NOVA CITY // PUBLIC SCREEN', 72, 78);
      ctx.textAlign = 'right';
      ctx.fillStyle = hex;
      ctx.fillText('● LIVE', w - 72, 78);

      // 主标题（带霓虹描边）
      ctx.textAlign = 'center';
      let size = 168;
      const font = (s) => `900 ${s}px "Microsoft YaHei", "Noto Sans SC", "PingFang SC", sans-serif`;
      ctx.font = font(size);
      while (ctx.measureText(text).width > w - 190 && size > 64) {
        size -= 8;
        ctx.font = font(size);
      }
      // 色散重影
      ctx.globalAlpha = 0.75;
      ctx.fillStyle = '#ff2bd6';
      ctx.fillText(text, w / 2 - 7, h * 0.43);
      ctx.fillStyle = '#35f2ff';
      ctx.fillText(text, w / 2 + 7, h * 0.43 + 2);
      ctx.globalAlpha = 1;
      // 主体
      ctx.shadowColor = hex;
      ctx.shadowBlur = 42;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, w / 2, h * 0.43);
      ctx.shadowBlur = 0;
      // 扫描线遮罩
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = '#03040a';
      for (let y = Math.round(h * 0.43 - size * 0.5); y < h * 0.43 + size * 0.5; y += 6) {
        ctx.fillRect(70, y, w - 140, 2);
      }
      ctx.globalAlpha = 1;

      // 副标题
      ctx.font = '700 40px "Bahnschrift", "Segoe UI", sans-serif';
      ctx.fillStyle = hexToRgba('#dff7ff', 0.9);
      ctx.shadowColor = hex;
      ctx.shadowBlur = 14;
      ctx.fillText(sub.split('').join(' '), w / 2, h * 0.77);
      ctx.shadowBlur = 0;
    });
  }

  _setupScreens() {
    const found = [];
    this.level.traverse((o) => {
      if (o.isMesh && o.name && o.name.startsWith('Screen_')) found.push(o);
    });
    for (const obj of found) {
      const text = obj.userData.sign_text || obj.userData.signText || '霓虹';
      const sub = obj.userData.sign_sub || obj.userData.signSub || 'NEON RIFT';
      const colorKey = obj.userData.sign_color || obj.userData.signColor || 'cyan';
      const hex = (this.data.themes[colorKey] || this.data.themes.cyan).hex;
      const tex = this._makeSignTexture(text, sub, hex);
      // 广告牌朝向 -Z（面向推进方向），网格的 U 方向与视线相反，水平翻转贴图让文字正读
      tex.wrapS = THREE.RepeatWrapping;
      tex.repeat.x = -1;
      tex.offset.x = 1;
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        side: THREE.DoubleSide,
        toneMapped: false,
        color: 0xffffff,
      });
      obj.material = mat;
      obj.receiveShadow = false;
      obj.castShadow = false;
      this.screens.push({ mesh: obj, mat, phase: Math.random() * 10, hex });
    }
  }

  // ------------------------------------------------------------------ 灯光
  _setupLights() {
    const hemi = new THREE.HemisphereLight(0x6d7dff, 0x0b0715, 0.75);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0x9fd4ff, 1.75);
    sun.position.set(14, 26, 12);
    sun.castShadow = this.quality !== 'low';
    if (sun.castShadow) {
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.left = -22;
      sun.shadow.camera.right = 22;
      sun.shadow.camera.top = 22;
      sun.shadow.camera.bottom = -22;
      sun.shadow.camera.near = 1;
      sun.shadow.camera.far = 80;
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 0.03;
    }
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;

    const rim = new THREE.DirectionalLight(0xff3fd8, 1.05);
    rim.position.set(-16, 10, -14);
    this.scene.add(rim);
    this.rim = rim;

    const fill = new THREE.PointLight(0x35f2ff, 35, 26, 2);
    fill.position.set(0, 5.5, 4);
    this.scene.add(fill);
    const fill2 = new THREE.PointLight(0xff3fd8, 55, 34, 2);
    fill2.position.set(0, 8, 82);
    this.scene.add(fill2);
    const fill3 = new THREE.PointLight(0xffb347, 25, 22, 2);
    fill3.position.set(1.5, 4.5, 47);
    this.scene.add(fill3);
    // 跟随角色的柔和补光，让深色盔甲与敌人正面始终能看清
    const follow = new THREE.PointLight(0xcfe8ff, 20, 11, 2);
    follow.position.set(0, 3.2, 0);
    this.scene.add(follow);
    this.lights = { hemi, sun, rim, fill, fill2, fill3, follow };
  }

  // ------------------------------------------------------------------ 天空
  _setupSky() {
    const geo = new THREE.SphereGeometry(360, 32, 18);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color('#030410') },
        uMid: { value: new THREE.Color('#160d2f') },
        uHorizon: { value: new THREE.Color('#3c175c') },
        uGlow: { value: new THREE.Color('#ff3fd8') },
        uCyan: { value: new THREE.Color('#1ec8ee') },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uGlow;
        uniform vec3 uCyan;
        uniform float uTime;
        varying vec3 vDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.3, h));
          col = mix(col, uTop, smoothstep(0.16, 0.78, h));

          float az = atan(d.x, d.z);
          float band = exp(-pow((h - 0.015) / 0.11, 2.0));
          float side = 0.5 + 0.5 * sin(az * 2.0 + 0.9);
          col += uGlow * band * 0.28 * side + uCyan * band * 0.16 * (1.0 - side);

          // 地平线下方的城市辉光
          col += uHorizon * 0.35 * smoothstep(0.0, -0.25, h) * smoothstep(-0.5, -0.08, h);

          // 星星
          vec2 suv = vec2(atan(d.z, d.x) * 46.0, asin(clamp(d.y, -1.0, 1.0)) * 74.0);
          vec2 cell = floor(suv);
          vec2 f = fract(suv) - 0.5;
          float rnd = hash(cell);
          float star = smoothstep(0.12, 0.0, length(f)) * step(0.985, rnd);
          float tw = 0.55 + 0.45 * sin(uTime * (1.5 + rnd * 2.5) + rnd * 50.0);
          col += vec3(0.8, 0.9, 1.0) * star * tw * smoothstep(0.06, 0.4, h) * 1.6;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.scene.add(sky);
    this.sky = sky;

    // 地平线附近的一轮巨大冷光（画面上更有记忆点）
    const moonMat = new THREE.SpriteMaterial({
      map: canvasTexture(128, 128, (ctx) => {
        const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
        g.addColorStop(0, 'rgba(235,250,255,1)');
        g.addColorStop(0.18, 'rgba(170,235,255,0.92)');
        g.addColorStop(0.45, 'rgba(85,150,255,0.32)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
      }),
      transparent: true,
      depthWrite: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const moon = new THREE.Sprite(moonMat);
    moon.scale.set(70, 70, 1);
    moon.position.set(-120, 95, 260);
    this.scene.add(moon);
    this.moon = moon;
  }

  // ------------------------------------------------------------------ 雨
  _setupRain() {
    const count = this.quality === 'low' ? 380 : 1250;
    this.rainCount = count;
    const positions = new Float32Array(count * 6);
    const state = [];
    for (let i = 0; i < count; i++) {
      state.push({
        x: randRange(-20, 20),
        y: randRange(-6, 18),
        z: randRange(-20, 20),
        sp: randRange(22, 34),
        len: randRange(0.6, 1.3),
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x9cc8ff,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const rain = new THREE.LineSegments(geo, mat);
    rain.frustumCulled = false;
    this.scene.add(rain);
    this.rain = rain;
    this.rainState = state;
    this.rainGeo = geo;
    this.rainPos = positions;
  }

  // ------------------------------------------------------------------ 空中车流
  _setupTraffic() {
    const colors = [0x35f2ff, 0xff3fd8, 0xffb347, 0xd8ecff];
    const lanes = [
      { p: [-95, 20, 26], d: [1, 0, 0], sp: 26 },
      { p: [95, 27, 58], d: [-1, 0, 0], sp: 32 },
      { p: [-40, 34, 130], d: [1, 0, 0], sp: 22 },
      { p: [70, 15, -6], d: [-1, 0.02, 0.25], sp: 28 },
      { p: [-80, 24, 108], d: [1, 0, -0.3], sp: 24 },
    ];
    const geo = new THREE.BoxGeometry(0.5, 0.12, 2.6);
    // 用简单方块 + 尾灯
    for (let i = 0; i < lanes.length; i++) {
      const lane = lanes[i];
      const col = colors[i % colors.length];
      const mat = new THREE.MeshBasicMaterial({ color: col, toneMapped: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...lane.p);
      const dir = new THREE.Vector3(...lane.d).normalize();
      mesh.lookAt(mesh.position.clone().add(dir));
      const tail = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.08, 0.3),
        new THREE.MeshBasicMaterial({ color: 0xff5577, toneMapped: false })
      );
      tail.position.set(0, 0, -1.3);
      mesh.add(tail);
      this.scene.add(mesh);
      this.traffic.push({ mesh, dir, speed: lane.sp, origin: mesh.position.clone() });
    }
  }

  // ------------------------------------------------------------------ 屏障
  _setupGates() {
    for (const g of this.data.gates) {
      const platform = this.platformById.get(g.platform);
      const hex = (this.data.themes[platform.theme] || this.data.themes.cyan).hex;
      const group = new THREE.Group();
      const zOff = g.side === 'far' ? -0.08 : 0.08;
      const geo = new THREE.PlaneGeometry(g.w, g.h);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(hex) },
          uTime: { value: 0 },
          uOpacity: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uTime;
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            vec2 g = abs(fract(vUv * vec2(30.0, 15.0)) - 0.5);
            float line = smoothstep(0.43, 0.5, max(g.x, g.y));
            float scan = 0.5 + 0.5 * sin(vUv.y * 160.0 - uTime * 9.0);
            float sweep = smoothstep(0.94, 1.0, fract(vUv.y * 2.0 - uTime * 0.55));
            float edge = smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.96, vUv.x)
                       * smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
            float alpha = (line * 0.26 + scan * 0.04 + sweep * 0.18 + 0.03) * edge * uOpacity;
            vec3 col = mix(uColor, vec3(1.0), line * 0.22 + sweep * 0.28) * (1.05 + scan * 0.25);
            gl_FragColor = vec4(col, alpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        // 单面渲染：只从场内一侧可见，镜头退到屏障外侧时不会被整面网格挡住视野
        side: THREE.FrontSide,
        toneMapped: false,
      });
      const plane = new THREE.Mesh(geo, mat);
      plane.position.set(g.x, g.y + g.h / 2, g.z + zOff);
      if (g.side === 'far') plane.rotation.y = Math.PI;
      plane.renderOrder = 5;
      group.add(plane);

      const pylonMat = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0, toneMapped: false });
      const pylonGeo = new THREE.BoxGeometry(0.16, g.h + 1.2, 0.16);
      for (const s of [-1, 1]) {
        const pylon = new THREE.Mesh(pylonGeo, pylonMat);
        pylon.position.set(g.x + (s * g.w) / 2, g.y + (g.h + 1.2) / 2, g.z + zOff);
        group.add(pylon);
      }
      group.visible = false;
      this.scene.add(group);
      this.gates.set(g.id, {
        data: g,
        group,
        plane,
        mat,
        pylonMat,
        color: hex,
        active: false,
        fade: 0,
        target: 0,
      });
    }
  }

  activateGate(id) {
    const g = this.gates.get(id);
    if (g) {
      g.active = true;
      g.target = 1;
    }
  }

  deactivateGate(id) {
    const g = this.gates.get(id);
    if (g) {
      g.active = false;
      g.target = 0;
    }
  }

  setGatesForPlatform(platformId, active) {
    for (const g of this.gates.values()) {
      if (g.data.platform === platformId) {
        g.active = active;
        g.target = active ? 1 : 0;
      }
    }
  }

  resetGates() {
    for (const g of this.gates.values()) {
      g.active = false;
      g.target = 0;
      g.fade = 0;
      g.group.visible = false;
    }
  }

  activeGates() {
    const list = [];
    for (const g of this.gates.values()) if (g.active) list.push(g.data);
    return list;
  }

  // ------------------------------------------------------------------ 存档信标
  _setupBeacons() {
    let index = 0;
    for (const p of this.platforms) {
      const hex = (this.data.themes[p.theme] || this.data.themes.cyan).hex;
      const bx = clamp(p.respawn.x + 2.15, p.minX + 1.1, p.maxX - 1.1);
      const bz = p.respawn.z;
      const group = new THREE.Group();
      group.position.set(bx, p.y, bz);

      const baseMat = new THREE.MeshStandardMaterial({ color: 0x121a2d, metalness: 0.85, roughness: 0.32 });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.44, 0.5, 8), baseMat);
      base.position.y = 0.25;
      base.castShadow = true;
      base.receiveShadow = true;
      group.add(base);

      const trimMat = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.55, toneMapped: false });
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.02, 6, 20), trimMat);
      trim.rotation.x = Math.PI / 2;
      trim.position.y = 0.52;
      group.add(trim);

      const crystalMat = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.22,
        metalness: 0.3,
        roughness: 0.2,
      });
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.27, 0), crystalMat);
      crystal.position.y = 1.25;
      crystal.scale.set(0.8, 1.35, 0.8);
      group.add(crystal);

      const ringMat = new THREE.MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.018, 6, 28), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 1.25;
      group.add(ring);

      this.scene.add(group);
      this.beacons.set(p.id, {
        group,
        crystal,
        crystalMat,
        ring,
        ringMat,
        trimMat,
        hex,
        state: 'locked',
        phase: index * 1.3,
        baseY: p.y,
        active: 0,
      });
      index++;
    }
  }

  setBeaconState(id, state) {
    const b = this.beacons.get(id);
    if (!b) return;
    b.state = state;
  }

  resetBeacons() {
    for (const b of this.beacons.values()) b.state = 'locked';
  }

  // ------------------------------------------------------------------ 天空全息字
  _setupHoloSigns() {
    const defs = [
      { text: 'NOVA', sub: '天顶重工', hex: '#35f2ff', pos: [34, 27, 68], rot: -0.5, scale: [22, 11] },
      { text: '夜之城', sub: 'NIGHT CITY', hex: '#ff3fd8', pos: [-42, 31, 112], rot: 0.45, scale: [24, 12] },
      { text: 'NO SIGNAL', sub: '信号盲区', hex: '#ffb347', pos: [46, 24, 130], rot: -0.3, scale: [20, 10] },
    ];
    for (const d of defs) {
      const tex = canvasTexture(512, 256, (ctx, w, h) => {
        ctx.clearRect(0, 0, w, h);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '900 92px "Bahnschrift", "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.shadowColor = d.hex;
        ctx.shadowBlur = 22;
        ctx.fillStyle = hexToRgba(d.hex, 0.84);
        ctx.fillText(d.text, w / 2, h * 0.4);
        ctx.shadowBlur = 8;
        ctx.fillStyle = 'rgba(235,250,255,0.9)';
        ctx.fillText(d.text, w / 2, h * 0.4);
        ctx.font = '700 30px "Microsoft YaHei", "Bahnschrift", sans-serif';
        ctx.fillStyle = hexToRgba(d.hex, 0.85);
        ctx.fillText(d.sub, w / 2, h * 0.76);
      });
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        toneMapped: false,
        fog: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(d.scale[0], d.scale[1]), mat);
      mesh.position.set(...d.pos);
      mesh.rotation.y = Math.PI + d.rot;
      this.scene.add(mesh);
      this.holos.push({ mesh, mat, baseY: d.pos[1], phase: Math.random() * 6 });
    }
  }

  // ------------------------------------------------------------------ 查询
  platformAt(x, z) {
    let best = null;
    for (const p of this.platforms) {
      if (x >= p.minX && x <= p.maxX && z >= p.minZ && z <= p.maxZ) {
        if (!best || p.y > best.y) best = p;
      }
    }
    return best;
  }

  clampToPlatform(pos, radius, platform) {
    pos.x = clamp(pos.x, platform.minX + radius, platform.maxX - radius);
    pos.z = clamp(pos.z, platform.minZ + radius, platform.maxZ - radius);
    return pos;
  }

  // ------------------------------------------------------------------ 每帧更新
  update(dt, time, camera, playerPos) {
    this.time = time;
    if (this.sky) {
      this.sky.position.copy(camera.position);
      this.sky.material.uniforms.uTime.value = time;
    }
    if (this.moon) {
      this.moon.position.set(camera.position.x - 120, camera.position.y + 70, camera.position.z + 260);
    }

    // 太阳光跟随角色，让阴影贴图始终覆盖战斗区域
    if (this.sun && playerPos) {
      this.sun.position.set(playerPos.x + 14, playerPos.y + 26, playerPos.z + 12);
      this.sun.target.position.set(playerPos.x, playerPos.y, playerPos.z);
      this.sun.target.updateMatrixWorld();
    }

    if (this.lights.follow && playerPos) {
      this.lights.follow.position.set(
        playerPos.x + (camera.position.x - playerPos.x) * 0.32,
        playerPos.y + 2.9,
        playerPos.z + (camera.position.z - playerPos.z) * 0.32
      );
    }

    // 广告牌闪烁
    for (const s of this.screens) {
      const flick = 0.82 + 0.18 * Math.sin(time * 2.6 + s.phase) + (Math.sin(time * 37.0 + s.phase * 3.0) > 0.985 ? -0.25 : 0);
      s.mat.color.setScalar(clamp(flick, 0.45, 1.05));
    }

    // 雨滴
    if (this.rain) {
      const cx = playerPos ? playerPos.x : camera.position.x;
      const cy = playerPos ? playerPos.y + 3 : camera.position.y;
      const cz = playerPos ? playerPos.z : camera.position.z;
      const pos = this.rainPos;
      const drops = this.rainState;
      for (let i = 0; i < this.rainCount; i++) {
        const d = drops[i];
        d.y -= d.sp * dt;
        d.x += 2.6 * dt;
        d.z -= 1.2 * dt;
        if (d.y < cy - 12 || Math.abs(d.x - cx) > 24 || Math.abs(d.z - cz) > 24) {
          d.x = cx + randRange(-20, 20);
          d.y = cy + randRange(5, 15);
          d.z = cz + randRange(-20, 20);
        }
        const o = i * 6;
        pos[o] = d.x;
        pos[o + 1] = d.y;
        pos[o + 2] = d.z;
        pos[o + 3] = d.x + 0.08;
        pos[o + 4] = d.y - d.len;
        pos[o + 5] = d.z - 0.04;
      }
      this.rainGeo.attributes.position.needsUpdate = true;
    }

    // 空中车流
    for (const t of this.traffic) {
      t.mesh.position.addScaledVector(t.dir, t.speed * dt);
      const off = t.mesh.position.clone().sub(t.origin);
      if (off.length() > 150) t.mesh.position.copy(t.origin);
    }

    // 屏障
    for (const g of this.gates.values()) {
      g.fade += (g.target - g.fade) * Math.min(1, dt * 6);
      if (g.fade < 0.01 && g.target === 0) {
        g.fade = 0;
        g.group.visible = false;
      } else {
        g.group.visible = true;
        g.mat.uniforms.uTime.value = time;
        g.mat.uniforms.uOpacity.value = g.fade * (0.56 + 0.12 * Math.sin(time * 5.0));
        g.pylonMat.opacity = g.fade * 0.95;
      }
    }

    // 信标
    for (const b of this.beacons.values()) {
      const cfg = {
        locked: { crystal: 0.22, ring: 0.12, trim: 0.35 },
        cleared: { crystal: 0.75, ring: 0.3, trim: 0.6 },
        current: { crystal: 2.6, ring: 0.55, trim: 0.9 },
      }[b.state];
      b.crystalMat.emissiveIntensity += (cfg.crystal - b.crystalMat.emissiveIntensity) * Math.min(1, dt * 4);
      b.ringMat.opacity = cfg.ring + (b.state === 'current' ? 0.12 * Math.sin(time * 4 + b.phase) : 0);
      b.trimMat.opacity = cfg.trim;
      b.crystal.position.y = 1.25 + Math.sin(time * 2.2 + b.phase) * 0.1;
      b.crystal.rotation.y += dt * (b.state === 'current' ? 1.8 : 0.6);
      b.ring.rotation.z += dt * (b.state === 'current' ? 1.4 : 0.35);
      b.ring.scale.setScalar(1 + 0.08 * Math.sin(time * 2.6 + b.phase));
    }

    // 全息字
    for (const h of this.holos) {
      h.mesh.position.y = h.baseY + Math.sin(time * 0.5 + h.phase) * 0.7;
      h.mat.opacity = 0.55 + 0.16 * Math.sin(time * 1.7 + h.phase) + (Math.sin(time * 23 + h.phase) > 0.97 ? -0.2 : 0);
    }
  }
}
