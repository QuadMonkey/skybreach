// Pooled CPU particles (drawn through Quads) and tumbling hull shards (an instanced mesh).
import * as THREE from 'three';
import { Shape, type Quads } from './quads';

export interface Particle {
  shape: Shape;
  /** 0 fire and smoke, 1 glows drawn over them. */
  layer: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  drag: number;
  gravity: number;
  /** Negative while waiting to start. */
  age: number;
  life: number;
  size0: number;
  size1: number;
  color: THREE.Color;
  intensity: number;
  alpha: number;
  param: number;
  /** Sparks: length per unit speed. */
  stretch: number;
  seed: number;
  spin: number;
  flat: boolean;
}

export class Particles {
  private readonly items: Particle[] = [];
  private next = 0;
  /** Fraction of the pool in use; lower quality recycles sooner. */
  limit: number;

  constructor(capacity: number) {
    for (let i = 0; i < capacity; i += 1) {
      this.items.push({ shape: Shape.Glow, layer: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, drag: 0, gravity: 0, age: 0, life: 0, size0: 1, size1: 1, color: new THREE.Color(), intensity: 1, alpha: 1, param: 0, stretch: 0, seed: 0, spin: 0, flat: false });
    }
    this.limit = capacity;
  }

  /** The oldest slot is recycled when full, so a burst is never silently dropped. */
  spawn(shape: Shape, x: number, y: number, z: number, life: number, size0: number, size1: number, color: THREE.Color, intensity: number): Particle {
    this.next = (this.next + 1) % this.limit;
    const p = this.items[this.next]!;
    p.shape = shape;
    p.layer = shape === Shape.Fire || shape === Shape.Smoke ? 0 : 1;
    p.x = x; p.y = y; p.z = z;
    p.vx = p.vy = p.vz = p.drag = p.gravity = p.age = p.stretch = p.spin = 0;
    p.life = life;
    p.size0 = size0;
    p.size1 = size1;
    p.color.copy(color);
    p.intensity = intensity;
    p.alpha = 1;
    p.param = 0;
    p.seed = Math.random();
    p.flat = false;
    return p;
  }

  update(dt: number, layers: readonly Quads[]): void {
    for (const p of this.items) {
      if (p.life <= 0) continue;
      p.age += dt;
      if (p.age < 0) continue;
      if (p.age >= p.life) {
        p.life = 0;
        continue;
      }
      const keep = Math.exp(-p.drag * dt);
      p.vx *= keep;
      p.vy = p.vy * keep + p.gravity * dt;
      p.vz *= keep;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.age / p.life;
      const size = p.size0 + (p.size1 - p.size0) * (1 - (1 - t) * (1 - t));
      const batch = layers[p.layer]!;
      // Fire and smoke fade inside the shader; everything else fades out here.
      const fade = p.layer === 0 ? p.alpha : p.alpha * (1 - t * t);
      if (p.shape === Shape.Spark || p.shape === Shape.Ribbon) {
        const k = p.stretch;
        batch.segment(p.shape, p.x - p.vx * k, p.y - p.vy * k, p.z - p.vz * k, p.x, p.y, p.z, size, p.color, p.intensity, fade, p.param);
      } else if (p.flat) {
        batch.flat(p.shape, p.x, p.y, p.z, 0, size, size, p.color, p.intensity, fade, p.param, t, p.seed);
      } else {
        batch.billboard(p.shape, p.x, p.y, p.z, size, p.color, p.intensity, fade, p.param, t, p.seed, p.seed * 6.28 + p.spin * p.age);
      }
    }
  }

  clear(): void { for (const p of this.items) p.life = 0; }
}

interface Shard {
  life: number; age: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  sx: number; sy: number; sz: number;
  rx: number; ry: number; spinX: number; spinY: number;
}

const SHARD_VERTEX = /* glsl */ `
attribute vec3 aGlow;
varying vec3 vColor;
varying vec3 vGlow;
varying vec3 vNormalW;
varying vec3 vView;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vNormalW = mat3(instanceMatrix) * normal;
  vView = cameraPosition - world.xyz;
  vColor = instanceColor;
  vGlow = aGlow;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

// A fixed studio key, sheen and a hot broken edge: shards must read on black space without scene lights.
const SHARD_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying vec3 vGlow;
varying vec3 vNormalW;
varying vec3 vView;
void main() {
  vec3 n = normalize(vNormalW), v = normalize(vView);
  if (!gl_FrontFacing) n = -n;
  vec3 l = normalize(vec3(0.4, 0.8, 0.35));
  float diffuse = max(dot(n, l), 0.0);
  float sheen = pow(max(dot(n, normalize(l + v)), 0.0), 24.0);
  float rim = pow(1.0 - abs(dot(n, v)), 3.0);
  gl_FragColor = vec4(vColor * (0.25 + diffuse) + sheen * (0.5 + vColor) + vGlow * (0.06 + rim * 0.7), 1.0);
}
`;

export class Shards {
  readonly mesh: THREE.InstancedMesh;
  private readonly items: Shard[] = [];
  private readonly glow: THREE.InstancedBufferAttribute;
  private readonly glowBase: Float32Array;
  private readonly dummy = new THREE.Object3D();
  private next = 0;

  constructor(private readonly capacity = 480) {
    const geometry = new THREE.TetrahedronGeometry(1);
    geometry.computeVertexNormals();
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.glow.setUsage(THREE.DynamicDrawUsage);
    this.glowBase = new Float32Array(capacity * 3);
    geometry.setAttribute('aGlow', this.glow);
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.ShaderMaterial({ vertexShader: SHARD_VERTEX, fragmentShader: SHARD_FRAGMENT, side: THREE.DoubleSide }), capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const black = new THREE.Color(0);
    for (let i = 0; i < capacity; i += 1) {
      this.mesh.setColorAt(i, black);
      this.items.push({ life: 0, age: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, sx: 0, sy: 0, sz: 0, rx: 0, ry: 0, spinX: 0, spinY: 0 });
    }
    this.clear();
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, sx: number, sy: number, sz: number, color: THREE.Color, glow: THREE.Color, intensity: number, life: number): void {
    const i = this.next = (this.next + 1) % this.capacity;
    const s = this.items[i]!;
    s.life = life * (0.75 + Math.random() * 0.5);
    s.age = 0;
    s.x = x; s.y = y; s.z = z;
    s.vx = vx; s.vy = vy; s.vz = vz;
    s.sx = sx; s.sy = sy; s.sz = sz;
    s.rx = Math.random() * 6.28;
    s.ry = Math.random() * 6.28;
    s.spinX = (Math.random() - 0.5) * 22;
    s.spinY = (Math.random() - 0.5) * 22;
    this.mesh.setColorAt(i, color);
    this.glowBase[i * 3] = glow.r * intensity;
    this.glowBase[i * 3 + 1] = glow.g * intensity;
    this.glowBase[i * 3 + 2] = glow.b * intensity;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    let live = 0;
    const d = this.dummy;
    for (let i = 0; i < this.capacity; i += 1) {
      const s = this.items[i]!;
      if (s.life <= 0) continue;
      s.age += dt;
      let scale = 0;
      if (s.age >= s.life) s.life = 0;
      else {
        live += 1;
        s.vy -= 14 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        s.rx += s.spinX * dt;
        s.ry += s.spinY * dt;
        const t = s.age / s.life;
        scale = 1 - t * t * t;
        const cool = (1 - t) * (1 - t);
        this.glow.setXYZ(i, this.glowBase[i * 3]! * cool, this.glowBase[i * 3 + 1]! * cool, this.glowBase[i * 3 + 2]! * cool);
      }
      d.position.set(s.x, s.y, s.z);
      d.rotation.set(s.rx, s.ry, 0);
      d.scale.set(s.sx * scale, s.sy * scale, s.sz * scale);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }
    this.mesh.visible = live > 0;
    if (live === 0) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.glow.needsUpdate = true;
  }

  clear(): void {
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.capacity; i += 1) {
      this.items[i]!.life = 0;
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = false;
  }
}
