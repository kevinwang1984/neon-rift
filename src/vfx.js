import * as THREE from 'three';
import {
  clamp,
  easeOutCubic,
  getGlowTexture,
  lerp,
  makeArcGeometry,
  randRange,
  TAU,
} from './utils.js';

/**
 * 刀光、火花、冲击波、生成光柱等临时特效的统一管理。
 * 所有特效都登记在 items 里，按寿命自动淡出并从场景移除、释放显存。
 */
export class VFX {
  constructor(scene, camera) {
    this.scene = scene;
    this.camera = camera;
    this.items = [];
    this.glowTex = getGlowTexture();
  }

  add(obj, life, update) {
    this.scene.add(obj);
    this.items.push({ obj, life, age: 0, update });
    return obj;
  }

  disposeObject(obj) {
    obj.traverse((c) => {
      if (c.geometry) c.geometry.dispose();
      if (c.material) {
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        for (const m of mats) m.dispose();
      }
    });
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const t = clamp(it.age / it.life, 0, 1);
      if (it.update) it.update(t, dt, it);
      if (it.age >= it.life) {
        this.scene.remove(it.obj);
        this.disposeObject(it.obj);
        this.items.splice(i, 1);
      }
    }
  }

  clear() {
    for (const it of this.items) {
      this.scene.remove(it.obj);
      this.disposeObject(it.obj);
    }
    this.items.length = 0;
  }

  // ------------------------------------------------------------------ 刀光
  _slashMaterial(color, opacity = 1) {
    return new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: opacity },
      },
      vertexShader: /* glsl */ `
        attribute float aU;
        attribute float aV;
        varying float vU;
        varying float vV;
        void main() {
          vU = aU;
          vV = aV;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vU;
        varying float vV;
        void main() {
          float band = smoothstep(0.0, 0.35, vV) * (1.0 - smoothstep(0.6, 1.0, vV));
          float hot = smoothstep(0.72, 0.93, vV) * (1.0 - smoothstep(0.93, 1.0, vV));
          float streak = 0.65 + 0.35 * sin(vU * 48.0 + vV * 7.0);
          float tail = smoothstep(0.0, 0.2, vU) * pow(max(vU, 0.0001), 1.4);
          float alpha = (band * 0.72 + hot * 0.75) * tail * streak * uOpacity * 0.9;
          vec3 col = mix(uColor, vec3(1.0), hot * 0.3) * (1.0 + vV * 0.9);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
  }

  slash({ position, yaw = 0, kind = 'horizontal', color = '#7ff6ff', scale = 1 }) {
    const group = new THREE.Group();
    group.position.copy(position);
    group.rotation.y = yaw;

    if (kind === 'spin') {
      const defs = [
        { color: '#ff7be6', inner: 1.0, outer: 3.0 },
        { color: '#7ff6ff', inner: 0.7, outer: 2.2 },
      ];
      const mats = [];
      for (const d of defs) {
        const geo = makeArcGeometry(d.inner * scale, d.outer * scale, TAU * 0.86, 44);
        const mat = this._slashMaterial(d.color, 1);
        mats.push(mat);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.x = Math.PI / 2;
        group.add(mesh);
      }
      group.position.y += 0.15;
      const spin = randRange(-0.4, 0.4);
      this.add(group, 0.34, (t) => {
        group.rotation.y = yaw + spin + easeOutCubic(t) * TAU * 0.94;
        const s = 0.82 + easeOutCubic(t) * 0.38;
        group.scale.setScalar(s);
        const op = Math.pow(1 - t, 1.3) * 1.25;
        for (const m of mats) m.uniforms.uOpacity.value = op;
      });
      return;
    }

    if (kind === 'vertical') {
      const geo = makeArcGeometry(0.8 * scale, 2.55 * scale, 2.25, 30);
      const mat = this._slashMaterial(color, 1);
      const mesh = new THREE.Mesh(geo, mat);
      group.add(mesh);
      group.position.y -= 0.1;
      const baseZ = -0.85;
      this.add(group, 0.26, (t) => {
        mesh.rotation.z = baseZ + easeOutCubic(t) * 1.4;
        const s = 0.9 + easeOutCubic(t) * 0.18;
        group.scale.setScalar(s);
        mat.uniforms.uOpacity.value = Math.pow(1 - t, 1.4) * 1.25;
      });
      return;
    }

    // 横斩（包括空中横斩）
    const geo = makeArcGeometry(0.85 * scale, 2.45 * scale, 2.5, 30);
    const mat = this._slashMaterial(color, 1);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = Math.PI / 2;
    group.add(mesh);
    this.add(group, 0.25, (t) => {
      group.rotation.y = yaw + 0.8 - easeOutCubic(t) * 1.7;
      const s = 0.92 + easeOutCubic(t) * 0.16;
      group.scale.setScalar(s);
      mat.uniforms.uOpacity.value = Math.pow(1 - t, 1.35) * 1.25;
    });
  }

  // ------------------------------------------------------------------ 火花与闪光
  hitSpark(position, color = '#9ff8ff', count = 12, power = 1) {
    const n = Math.max(3, Math.floor(count));
    const positions = new Float32Array(n * 3);
    const velocities = [];
    for (let i = 0; i < n; i++) {
      positions[i * 3] = randRange(-0.08, 0.08);
      positions[i * 3 + 1] = randRange(-0.08, 0.08);
      positions[i * 3 + 2] = randRange(-0.08, 0.08);
      const a = Math.random() * TAU;
      const up = randRange(-0.2, 1.0);
      const sp = randRange(2.2, 7.5) * power;
      velocities.push(new THREE.Vector3(Math.cos(a) * sp, up * sp * 0.85 + 1.2, Math.sin(a) * sp));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color,
      size: 0.24 * Math.sqrt(power),
      map: this.glowTex,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    const points = new THREE.Points(geo, mat);
    points.position.copy(position);
    points.frustumCulled = false;
    this.add(points, 0.42, (t, dt) => {
      const pos = geo.attributes.position.array;
      for (let i = 0; i < n; i++) {
        const v = velocities[i];
        pos[i * 3] += v.x * dt;
        pos[i * 3 + 1] += v.y * dt;
        pos[i * 3 + 2] += v.z * dt;
        v.y -= 16 * dt;
        v.multiplyScalar(1 - 1.8 * dt);
      }
      geo.attributes.position.needsUpdate = true;
      mat.opacity = Math.pow(1 - t, 1.5);
    });

    // 中心闪光
    const sm = new THREE.SpriteMaterial({
      map: this.glowTex,
      color,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const sprite = new THREE.Sprite(sm);
    sprite.position.copy(position);
    sprite.scale.setScalar(0.24 * power);
    this.add(sprite, 0.13, (t) => {
      const s = (0.24 + t * 0.55) * power;
      sprite.scale.setScalar(s);
      sm.opacity = Math.pow(1 - t, 1.6) * 0.55;
    });
  }

  flash(position, color = '#ffffff', size = 2, life = 0.2) {
    const mat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(position);
    sp.scale.setScalar(size * 0.5);
    this.add(sp, life, (t) => {
      sp.scale.setScalar(size * (0.5 + t * 0.9));
      mat.opacity = Math.pow(1 - t, 1.5);
    });
  }

  // ------------------------------------------------------------------ 冲击波
  shockwave(position, color = '#ff6be0', maxRadius = 5, life = 0.5, yOffset = 0.07) {
    const geo = new THREE.RingGeometry(0.8, 1.0, 56);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(position.x, position.y + yOffset, position.z);
    mesh.frustumCulled = false;
    this.add(mesh, life, (t) => {
      const r = lerp(0.35, maxRadius, easeOutCubic(t));
      mesh.scale.set(r, r, 1);
      mat.opacity = Math.pow(1 - t, 1.6) * 0.85;
    });
  }

  groundGlow(position, color = '#ff3fd8', radius = 3, life = 0.5) {
    const geo = new THREE.CircleGeometry(1, 40);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(position.x, position.y + 0.05, position.z);
    mesh.scale.setScalar(radius);
    this.add(mesh, life, (t) => {
      mesh.scale.setScalar(radius * (0.6 + t * 0.7));
      mat.opacity = Math.pow(1 - t, 1.5) * 0.3;
    });
  }

  // ------------------------------------------------------------------ 生成光柱
  spawnBeam(position, color = '#ff3fd8', duration = 0.85, radius = 1.0, height = 8) {
    const group = new THREE.Group();
    group.position.set(position.x, position.y, position.z);
    const geo = new THREE.CylinderGeometry(radius, radius * 1.25, height, 18, 1, true);
    geo.translate(0, height / 2, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: 1 },
        uTime: { value: 0 },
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
        uniform float uOpacity;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float bands = 0.55 + 0.45 * sin(vUv.y * 90.0 - uTime * 26.0);
          float fade = pow(max(0.0, 1.0 - vUv.y), 1.4);
          float edge = 0.6 + 0.4 * sin(vUv.x * 40.0 + vUv.y * 12.0);
          float alpha = fade * bands * edge * uOpacity;
          gl_FragColor = vec4(uColor * (1.3 + fade), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    group.add(mesh);
    const life = duration;
    this.add(group, life, (t, dt) => {
      mat.uniforms.uTime.value += dt;
      const appear = Math.min(1, t * 10);
      const fadeOut = t > 0.72 ? 1 - (t - 0.72) / 0.28 : 1;
      mat.uniforms.uOpacity.value = appear * Math.max(0, fadeOut) * 1.15;
      const s = 1.0 - t * 0.25;
      group.scale.set(s, 1, s);
    });
  }

  // ------------------------------------------------------------------ 击杀爆裂 / 冲刺 / 落地
  deathBurst(position, color = '#ff3fd8', scale = 1) {
    this.hitSpark(position, color, 14 * scale, 0.9 * scale);
    this.flash(position, '#ffd7f5', 1.15 * scale, 0.16);
    this.shockwave({ x: position.x, y: position.y - 0.8, z: position.z }, color, 3.0 * scale, 0.44);
  }

  dashBurst(position, color = '#35f2ff') {
    this.shockwave(position, color, 1.8, 0.24, 0.25);
    this.hitSpark({ x: position.x, y: position.y + 0.8, z: position.z }, color, 9, 0.65);
  }

  landDust(position, radius = 1.6, color = '#9ab8ff') {
    this.shockwave(position, color, radius, 0.26, 0.05);
    const n = 10;
    const positions = new Float32Array(n * 3);
    const velocities = [];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const r = randRange(0.1, 0.5);
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = randRange(0.02, 0.2);
      positions[i * 3 + 2] = Math.sin(a) * r;
      velocities.push(new THREE.Vector3(Math.cos(a) * randRange(1, 2.6), randRange(0.6, 1.8), Math.sin(a) * randRange(1, 2.6)));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color,
      size: 0.25,
      map: this.glowTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.position.set(position.x, position.y + 0.05, position.z);
    pts.frustumCulled = false;
    this.add(pts, 0.4, (t, dt) => {
      const pos = geo.attributes.position.array;
      for (let i = 0; i < n; i++) {
        const v = velocities[i];
        pos[i * 3] += v.x * dt;
        pos[i * 3 + 1] += v.y * dt;
        pos[i * 3 + 2] += v.z * dt;
        v.multiplyScalar(1 - 2.2 * dt);
      }
      geo.attributes.position.needsUpdate = true;
      mat.opacity = 0.65 * Math.pow(1 - t, 1.4);
    });
  }

  plungeImpact(position, color = '#7ff6ff') {
    this.shockwave(position, color, 5.4, 0.55);
    this.shockwave(position, '#bff8ff', 3.2, 0.34);
    this.groundGlow(position, color, 3.4, 0.46);
    this.hitSpark({ x: position.x, y: position.y + 0.3, z: position.z }, color, 12, 0.82);
    this.flash({ x: position.x, y: position.y + 0.6, z: position.z }, '#dffcff', 1.7, 0.16);
  }
}
