import * as THREE from 'three';
import { WORLD } from '../config';
import type { ArenaGrade } from './arenas/arenas';

type Quality = 'Low' | 'Medium' | 'High';

const SAMPLES: Record<Quality, number> = { Low: 0, Medium: 2, High: 4 };
const LEVELS: Record<Quality, number> = { Low: 4, Medium: 5, High: 6 };
const BLOOM_STRENGTH = 0.9;
const SHOCKS = 4;
const SHOCK_LIFE = 0.6;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// First downsample: 13 taps in five boxes, each weighted by 1/(1+luma) (Karis) so one hot pixel cannot flicker,
// then a soft knee so only HDR light blooms and the sky keeps its contrast.
const PREFILTER = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 tap(float x, float y) { return min(texture2D(uMap, vUv + uTexel * vec2(x, y)).rgb, vec3(60.0)); }
void box(inout vec3 sum, inout float weight, vec3 c, float k) {
  float w = k / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722)));
  sum += c * w;
  weight += w;
}
void main() {
  vec3 a = tap(-2.0, 2.0), b = tap(0.0, 2.0), c = tap(2.0, 2.0);
  vec3 d = tap(-2.0, 0.0), e = tap(0.0, 0.0), f = tap(2.0, 0.0);
  vec3 g = tap(-2.0, -2.0), h = tap(0.0, -2.0), i = tap(2.0, -2.0);
  vec3 j = tap(-1.0, 1.0), k = tap(1.0, 1.0), l = tap(-1.0, -1.0), m = tap(1.0, -1.0);
  vec3 sum = vec3(0.0);
  float weight = 0.0;
  box(sum, weight, (j + k + l + m) * 0.25, 0.5);
  box(sum, weight, (a + b + d + e) * 0.25, 0.125);
  box(sum, weight, (b + c + e + f) * 0.25, 0.125);
  box(sum, weight, (d + e + g + h) * 0.25, 0.125);
  box(sum, weight, (e + f + h + i) * 0.25, 0.125);
  vec3 color = sum / weight;
  float peak = max(color.r, max(color.g, color.b));
  float soft = clamp(peak - 0.6, 0.0, 0.8);
  color *= max(soft * soft / 1.6, peak - 1.0) / max(peak, 1e-4);
  gl_FragColor = vec4(color, 1.0);
}
`;

const DOWN = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(uMap, vUv).rgb * 4.0;
  c += texture2D(uMap, vUv + uTexel).rgb + texture2D(uMap, vUv - uTexel).rgb;
  c += texture2D(uMap, vUv + vec2(uTexel.x, -uTexel.y)).rgb + texture2D(uMap, vUv - vec2(uTexel.x, -uTexel.y)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}
`;

// Tent upsample blended over the finer level: a weighted average, so no energy is created.
const UP = /* glsl */ `
uniform sampler2D uMap;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    c += texture2D(uMap, vUv + uTexel * vec2(x, y)).rgb * float((2 - abs(x)) * (2 - abs(y)));
  }
  gl_FragColor = vec4(c / 16.0, 0.55);
}
`;

const FINAL = /* glsl */ `
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec4 uShock[${SHOCKS}]; // centre uv, age, strength
uniform float uAspect, uTime, uHeat, uPulse, uFade, uAberration, uExposure, uSaturation;
uniform vec3 uLift, uGain;
varying vec2 vUv;

vec3 aces(vec3 color) {
  // Identical to three's ACESFilmicToneMapping.
  const mat3 inputMat = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 outputMat = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  color = inputMat * (color * uExposure / 0.6);
  color = (color * (color + 0.0245786) - 0.000090537) / (color * (0.983729 * color + 0.4329510) + 0.238081);
  return clamp(outputMat * color, 0.0, 1.0);
}

void main() {
  vec2 uv = vUv;
  float ringLight = 0.0;
  for (int i = 0; i < ${SHOCKS}; i++) {
    vec4 s = uShock[i];
    if (s.w <= 0.0) continue;
    vec2 d = (vUv - s.xy) * vec2(uAspect, 1.0);
    float dist = length(d);
    float t = s.z / ${SHOCK_LIFE.toFixed(2)};
    float x = (dist - 0.34 * (1.0 - (1.0 - t) * (1.0 - t))) / (0.018 + 0.03 * t);
    float ring = exp(-x * x) * s.w * (1.0 - t) * (1.0 - t);
    uv -= d / max(dist, 1e-4) * ring * 0.03 / vec2(uAspect, 1.0);
    ringLight += ring;
  }
  if (uHeat > 0.0) {
    // Only at the flanks, where the plasma is: anything the player must read stays steady.
    float where = smoothstep(0.34, 0.5, abs(vUv.x - 0.5));
    uv += vec2(sin(vUv.y * 90.0 + uTime * 17.0 + sin(vUv.x * 23.0)), sin(vUv.x * 70.0 - uTime * 13.0)) * 0.0012 * where * uHeat;
  }
  vec2 c = vUv - 0.5;
  float edge = dot(c * vec2(1.25, 1.0), c * vec2(1.25, 1.0));
  vec3 color = texture2D(uScene, uv).rgb;
  if (uAberration > 0.0) {
    vec2 off = c * edge * (0.004 * uAberration + 0.02 * uPulse);
    color.r = texture2D(uScene, uv + off).r;
    color.b = texture2D(uScene, uv - off).b;
  }
  color += texture2D(uBloom, uv).rgb * ${BLOOM_STRENGTH.toFixed(2)};
  color *= 1.0 + ringLight * 0.5;
  color = aces(color);
  color = color * uGain + uLift * (1.0 - color);
  color = max(mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, uSaturation), 0.0);
  color *= 1.0 - smoothstep(0.18, 0.75, edge) * 0.28;
  color = mix(color, vec3(0.35, 0.0, 0.04), uPulse * smoothstep(0.08, 0.6, edge) * 0.3);
  color *= 1.0 - uFade;
  color = mix(color * 12.92, 1.055 * pow(color, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, color));
  // Triangular dither doubles as fine film grain and removes banding in dark skies.
  vec2 seed = gl_FragCoord.xy + fract(uTime * 7.3) * 311.0;
  float n1 = fract(sin(dot(seed, vec2(12.9898, 78.233))) * 43758.5453);
  float n2 = fract(sin(dot(seed, vec2(39.3467, 11.1353))) * 24634.6345);
  gl_FragColor = vec4(color + (n1 + n2 - 1.0) * (1.6 / 255.0) * (1.0 - uFade), 1.0);
}
`;

function pass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
}

export class PostProcessing {
  private readonly sceneTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: SAMPLES.High });
  private readonly bloom: THREE.WebGLRenderTarget[] = [];
  private readonly prefilter = pass(PREFILTER, { uMap: { value: null }, uTexel: { value: new THREE.Vector2() } });
  private readonly down = pass(DOWN, { uMap: { value: null }, uTexel: { value: new THREE.Vector2() } });
  private readonly up = pass(UP, { uMap: { value: null }, uTexel: { value: new THREE.Vector2() } });
  private readonly final = pass(FINAL, {
    uScene: { value: null }, uBloom: { value: null }, uShock: { value: Array.from({ length: SHOCKS }, () => new THREE.Vector4()) },
    uAspect: { value: 1 }, uTime: { value: 0 }, uHeat: { value: 0 }, uPulse: { value: 0 }, uFade: { value: 0 }, uAberration: { value: 1 },
    uExposure: { value: 1 }, uSaturation: { value: 1 }, uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) },
  });
  private readonly quad: THREE.Mesh;
  private readonly quadCamera = new THREE.OrthographicCamera();
  private readonly shocks = Array.from({ length: SHOCKS }, () => ({ x: 0, z: 0, age: SHOCK_LIFE, strength: 0 }));
  private readonly point = new THREE.Vector3();
  private readonly size = new THREE.Vector2();
  private quality: Quality = 'High';
  private reduceMotion = false;
  private heat = false;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly camera: THREE.Camera) {
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(triangle);
    this.quad.frustumCulled = false;
    this.up.transparent = true; // blends by its alpha over the finer level
    for (let i = 0; i < LEVELS.High; i += 1) {
      this.bloom.push(new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat, depthBuffer: false }));
    }
    renderer.getSize(this.size);
    this.resize(this.size.x, this.size.y);
  }

  /** CSS pixels; the targets follow the renderer's pixel ratio. */
  resize(width: number, height: number): void {
    const ratio = this.renderer.getPixelRatio();
    let w = Math.max(1, Math.floor(width * ratio));
    let h = Math.max(1, Math.floor(height * ratio));
    this.sceneTarget.setSize(w, h);
    this.final.uniforms.uAspect!.value = w / h;
    for (const target of this.bloom) {
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
      target.setSize(w, h);
    }
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    if (this.sceneTarget.samples !== SAMPLES[quality]) {
      this.sceneTarget.samples = SAMPLES[quality];
      this.sceneTarget.dispose();
    }
    this.final.uniforms.uAberration!.value = quality === 'Low' || this.reduceMotion ? 0 : 1;
  }

  setGrade(grade: ArenaGrade): void {
    const u = this.final.uniforms;
    u.uExposure!.value = grade.exposure;
    u.uSaturation!.value = grade.saturation;
    (u.uLift!.value as THREE.Vector3).copy(grade.lift);
    (u.uGain!.value as THREE.Vector3).copy(grade.gain);
  }

  shock(x: number, z: number, strength: number): void {
    if (this.reduceMotion) return;
    let slot = this.shocks[0]!;
    for (const s of this.shocks) if (s.age > slot.age) slot = s;
    slot.x = x;
    slot.z = z;
    slot.age = 0;
    slot.strength = strength;
  }

  setHeat(on: boolean): void {
    this.heat = on;
    this.final.uniforms.uHeat!.value = on && !this.reduceMotion ? 1 : 0;
  }

  setReduceMotion(on: boolean): void {
    this.reduceMotion = on;
    this.setHeat(this.heat);
    this.setQuality(this.quality);
    if (on) for (const s of this.shocks) s.strength = 0;
  }

  pulse(amount: number): void {
    const u = this.final.uniforms.uPulse!;
    u.value = Math.max(u.value as number, Math.min(1, amount) * (this.reduceMotion ? 0.35 : 1));
  }

  setFade(value: number): void { this.final.uniforms.uFade!.value = THREE.MathUtils.clamp(value, 0, 1); }

  render(dt: number): void {
    const u = this.final.uniforms;
    if (!this.reduceMotion) u.uTime!.value = ((u.uTime!.value as number) + dt) % 1000;
    u.uPulse!.value = Math.max(0, (u.uPulse!.value as number) - dt * 2.5);
    const slots = u.uShock!.value as THREE.Vector4[];
    this.shocks.forEach((s, i) => {
      s.age = Math.min(SHOCK_LIFE, s.age + dt);
      this.point.set(s.x, WORLD.planeY, s.z).project(this.camera);
      slots[i]!.set(this.point.x * 0.5 + 0.5, this.point.y * 0.5 + 0.5, s.age, s.age < SHOCK_LIFE ? s.strength : 0);
    });

    const renderer = this.renderer;
    const toneMapping = renderer.toneMapping;
    const autoClear = renderer.autoClear;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(this.sceneTarget);
    renderer.render(this.scene, this.camera);

    const levels = LEVELS[this.quality];
    let source = this.sceneTarget;
    for (let i = 0; i < levels; i += 1) {
      this.blit(i === 0 ? this.prefilter : this.down, source, this.bloom[i]!);
      source = this.bloom[i]!;
    }
    renderer.autoClear = false;
    for (let i = levels - 2; i >= 0; i -= 1) this.blit(this.up, this.bloom[i + 1]!, this.bloom[i]!);
    renderer.autoClear = autoClear;

    u.uScene!.value = this.sceneTarget.texture;
    u.uBloom!.value = this.bloom[0]!.texture;
    this.quad.material = this.final;
    renderer.setRenderTarget(null);
    renderer.render(this.quad, this.quadCamera);
    renderer.toneMapping = toneMapping;
  }

  private blit(material: THREE.ShaderMaterial, source: THREE.WebGLRenderTarget, target: THREE.WebGLRenderTarget): void {
    material.uniforms.uMap!.value = source.texture;
    (material.uniforms.uTexel!.value as THREE.Vector2).set(1 / source.width, 1 / source.height);
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.quadCamera);
  }
}
