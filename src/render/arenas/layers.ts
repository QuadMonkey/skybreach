import * as THREE from 'three';
import { NOISE_GLSL, SKY_TILT, skyDir } from './common';

// Live GPU-animated layers in front of the baked sky: stars, streak/mote particles, tumbling rocks,
// and the sky overlay (lightning, searchlights). Nothing here loops over particles on the CPU.

export interface ParticleSpec {
  count: number;
  min: [number, number, number];
  size: [number, number, number];
  velocity: [number, number, number];
  width: number;
  /** Streak half length along the velocity; equal to width for round motes. */
  length: number;
  color: [number, number, number];
  opacity: number;
  /** Soft noisy billows with normal blending instead of additive light. */
  puff?: boolean;
}

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

export function particles(spec: ParticleSpec, noise: THREE.Data3DTexture, time: THREE.IUniform<number>): THREE.Mesh<THREE.InstancedBufferGeometry> {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const random = seeded(spec.count * 7 + 13);
  const seeds = new Float32Array(spec.count * 4);
  for (let index = 0; index < seeds.length; index += 1) seeds[index] = random();
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = spec.count;
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: spec.puff ? THREE.NormalBlending : THREE.AdditiveBlending,
    defines: spec.puff ? { PUFF: 1 } : {},
    uniforms: {
      uNoise: { value: noise },
      uTime: time,
      uMin: { value: new THREE.Vector3(...spec.min) },
      uSize: { value: new THREE.Vector3(...spec.size) },
      uVelocity: { value: new THREE.Vector3(...spec.velocity) },
      uShape: { value: new THREE.Vector2(spec.width, spec.length) },
      uColor: { value: new THREE.Color().setRGB(...spec.color) },
      uOpacity: { value: spec.opacity },
    },
    vertexShader: /* glsl */ `
attribute vec4 seed;
uniform float uTime;
uniform vec3 uMin, uSize, uVelocity;
uniform vec2 uShape;
varying vec2 vUv;
varying float vFade, vSeed;
void main(){
  vec3 phase = fract(seed.xyz + uVelocity * uTime * (0.7 + 0.6 * seed.w) / uSize);
  // Fade at the faces the particle crosses, so wrapping is invisible.
  vec3 edge = smoothstep(0.0, 0.12, phase) * smoothstep(0.0, 0.12, 1.0 - phase);
  vec3 moving = step(vec3(0.001), abs(uVelocity));
  vec3 e = mix(vec3(1.0), edge, moving);
  vFade = e.x * e.y * e.z * (0.35 + 0.65 * fract(seed.w * 7.31));
  vSeed = seed.w;
  vUv = position.xy;
  vec4 mv = modelViewMatrix * vec4(uMin + phase * uSize, 1.0);
  vec2 axis = normalize((viewMatrix * vec4(uVelocity, 0.0)).xy + vec2(1e-4, 0.0));
  float scale = 0.6 + 0.8 * fract(seed.w * 3.77);
  mv.xy += (axis * position.x * uShape.y + vec2(-axis.y, axis.x) * position.y * uShape.x) * scale;
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
${NOISE_GLSL}
uniform vec3 uColor;
uniform float uOpacity, uTime;
varying vec2 vUv;
varying float vFade, vSeed;
void main(){
  float r = length(vUv);
  float a = max(1.0 - r * r, 0.0);
  a *= a;
#ifdef PUFF
  a *= smoothstep(0.28, 0.75, fbm(vec3(vUv * vec2(3.0, 1.6) + vSeed * 40.0, uTime * 0.04), 5));
#endif
  gl_FragColor = vec4(uColor, a * vFade * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

/** Crisp twinkling stars at native resolution; the planet's disc and the moon are cut out in the vertex shader. */
export function starField(count: number, blockers: THREE.Vector4[], time: THREE.IUniform<number>): THREE.Points {
  const random = seeded(91);
  const positions = new Float32Array(count * 3);
  const data = new Float32Array(count * 3);
  const band = new THREE.Vector3(0.42, 0.75, 0.3).normalize();
  const point = new THREE.Vector3();
  for (let index = 0; index < count;) {
    // Biased toward the visible forward sky and the Milky Way.
    const forward = random() < 0.7;
    point.copy(skyDir((random() - 0.5) * (forward ? 90 : 360), forward ? -14 + random() * 36 : -20 + random() * 110));
    if (index % 2 === 0 && Math.abs(point.dot(band)) > 0.22) continue;
    point.toArray(positions, index * 3);
    data[index * 3] = random();
    data[index * 3 + 1] = random();
    data[index * 3 + 2] = random();
    index += 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('star', new THREE.BufferAttribute(data, 3));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    defines: { BLOCKERS: Math.max(blockers.length, 1) },
    uniforms: { uTime: time, uBlockers: { value: blockers.length ? blockers : [new THREE.Vector4(0, 1, 0, 2)] } },
    vertexShader: /* glsl */ `
attribute vec3 star;
uniform float uTime;
uniform vec4 uBlockers[BLOCKERS];
varying vec3 vColor;
void main(){
  vec3 d = position;
  float visible = 1.0;
  for (int i = 0; i < BLOCKERS; i++) visible *= step(dot(d, uBlockers[i].xyz), uBlockers[i].w);
  float magnitude = pow(star.x, 9.0);
  float twinkle = 0.82 + 0.18 * sin(uTime * (1.0 + star.z * 3.0) + star.y * 40.0);
  vec3 tint = mix(vec3(0.75, 0.83, 1.0), vec3(1.0, 0.87, 0.72), star.y);
  vColor = tint * (0.035 + magnitude * 0.7) * twinkle * visible;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(d * 800.0, 1.0);
  gl_PointSize = (2.0 + magnitude * 2.4) * visible;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vColor;
void main(){
  float a = max(1.0 - length(gl_PointCoord - 0.5) * 2.0, 0.0);
  gl_FragColor = vec4(vColor * a * 1.6, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const points = new THREE.Points(geometry, material);
  points.rotation.order = 'YXZ'; // tilt first, then the same world yaw as the background
  points.rotation.x = SKY_TILT;
  points.frustumCulled = false;
  return points;
}

/** A sparse field of large dark rocks far below the play plane, tumbling in the vertex shader. */
export function rockField(count: number, sun: THREE.Vector3, time: THREE.IUniform<number>): THREE.Mesh<THREE.InstancedBufferGeometry> {
  const base = new THREE.IcosahedronGeometry(1, 3);
  const position = base.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let index = 0; index < position.count; index += 1) {
    v.fromBufferAttribute(position, index);
    const lump = 1 + 0.28 * Math.sin(v.x * 3.1 + v.y * 1.7) * Math.sin(v.z * 2.7 - v.x * 2.2) + 0.14 * Math.sin(v.y * 7.3 + v.z * 5.1) * Math.sin(v.x * 6.7);
    v.multiplyScalar(lump);
    position.setXYZ(index, v.x, v.y * 0.7, v.z * 0.85);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', position);
  const random = seeded(5);
  const offsets = new Float32Array(count * 4);
  for (let index = 0; index < count; index += 1) {
    const side = index % 2 === 0 ? -1 : 1;
    const depth = random();
    offsets.set([side * (16 + random() * 34), -14 - random() * 24, 4 - depth * 75, 0.25 + Math.pow(random(), 4) * 2.6], index * 4);
  }
  geometry.setAttribute('offset', new THREE.InstancedBufferAttribute(offsets, 4));
  geometry.instanceCount = count;
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uSun: { value: sun } },
    vertexShader: /* glsl */ `
attribute vec4 offset;
uniform float uTime;
varying vec3 vWorld;
void main(){
  float a = uTime * (0.03 + fract(offset.x * 0.37) * 0.09) + offset.z;
  float c = cos(a), s = sin(a);
  vec3 p = position;
  p.xy = mat2(c, s, -s, c) * p.xy;
  p.yz = mat2(c, s, -s, c) * p.yz;
  vec3 world = offset.xyz + p * offset.w;
  world.x += sin(uTime * 0.04 + offset.z) * 1.5;
  vWorld = world;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uSun;
varying vec3 vWorld;
void main(){
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  float lit = max(dot(n, uSun), 0.0);
  float rim = pow(1.0 - abs(dot(n, normalize(cameraPosition - vWorld))), 3.0);
  vec3 color = vec3(0.003, 0.0032, 0.0045) + vec3(0.06, 0.058, 0.055) * lit + vec3(0.004, 0.009, 0.02) * rim;
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

export interface Overlay {
  mesh: THREE.Mesh;
  /** xyz = sky-space direction, w = brightness. */
  flashes: THREE.Vector4[];
  beamBases: THREE.Vector3[];
  beamTips: THREE.Vector3[];
  uniforms: { uSky: THREE.IUniform<THREE.CubeTexture | null>; uYaw: THREE.IUniform<number>; uBeams: THREE.IUniform<number> };
}

/** Additive dome at infinity: lightning inside the baked clouds, or searchlight beams. */
export function overlay(): Overlay {
  const flashes = [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()];
  const beamBases = [skyDir(-27, -9), skyDir(21, -7.5), skyDir(5, -3.5)];
  const beamTips = [skyDir(-18, 12), skyDir(14, 12), skyDir(9, 10)];
  const uniforms = {
    uSky: { value: null as THREE.CubeTexture | null },
    uYaw: { value: 0 },
    uBeams: { value: 0 },
    uFlash: { value: flashes },
    uBase: { value: beamBases },
    uTip: { value: beamTips },
  };
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
uniform samplerCube uSky;
uniform float uYaw, uBeams;
uniform vec4 uFlash[3];
uniform vec3 uBase[3], uTip[3];
varying vec3 vDir;
void main(){
  vec3 w = normalize(vDir);
  const float c = ${Math.cos(-SKY_TILT).toFixed(6)}, s = ${Math.sin(-SKY_TILT).toFixed(6)};
  vec3 d = vec3(w.x, c * w.y - s * w.z, s * w.y + c * w.z);
  vec3 color = vec3(0.0);
  float flash = 0.0, core = 0.0;
  for (int i = 0; i < 3; i++) {
    float away = 1.0 - dot(d, uFlash[i].xyz);
    flash += uFlash[i].w * exp(-away / 0.012);
    core += uFlash[i].w * exp(-away / 0.0016);
  }
  if (flash > 0.001) {
    float cy = cos(uYaw), sy = sin(uYaw);
    vec3 base = textureCube(uSky, vec3(cy * w.x - sy * w.z, w.y, sy * w.x + cy * w.z)).rgb;
    // Lit from inside: thick, structured cloud glows; the gaps between stay dark.
    color += (base * base * 40.0 + base * 1.4) * vec3(0.8, 0.86, 1.25) * flash + base * core * 7.0;
  }
  if (uBeams > 0.5) for (int i = 0; i < 3; i++) {
    vec3 axis = uTip[i] - uBase[i];
    float h = clamp(dot(d - uBase[i], axis) / dot(axis, axis), 0.0, 1.0);
    float dist = length(d - normalize(uBase[i] + axis * h));
    float width = 0.0025 + 0.016 * h;
    color += vec3(0.04, 0.046, 0.058) * exp(-pow(dist / width, 2.0)) * (1.0 - h * 0.8) * smoothstep(0.0, 0.05, h);
  }
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), material);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, flashes, beamBases, beamTips, uniforms };
}
