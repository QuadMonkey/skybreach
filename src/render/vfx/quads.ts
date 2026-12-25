// Every translucent effect is one of these instanced quads: one shader, premultiplied alpha, so a single
// material does both additive glow (alpha 0) and opaque smoke or dark outlines (alpha > 0).
import * as THREE from 'three';

export const enum Shape {
  Glow, Ring, Spark, Fire, Smoke, Hex,
  Pulse, Shard, Lance, Drop, Dart, Orb, Needle,
  Beam, Line, Lane, Burn, Bolt, Shaft, Ribbon, Star, Flame,
}

const STRIDE = 16;

function noiseTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  let state = 0x2545f491;
  const random = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
  // Four independent channels of tileable value-noise fbm.
  for (let channel = 0; channel < 4; channel += 1) {
    const field = new Float32Array(size * size);
    for (let cells = 8, amplitude = 0.55; cells <= 64; cells *= 2, amplitude *= 0.55) {
      const lattice = Array.from({ length: cells * cells }, random);
      const at = (x: number, y: number): number => lattice[(y % cells) * cells + (x % cells)]!;
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const gx = x / size * cells;
          const gy = y / size * cells;
          const ix = Math.floor(gx);
          const iy = Math.floor(gy);
          const fx = (gx - ix) ** 2 * (3 - 2 * (gx - ix));
          const fy = (gy - iy) ** 2 * (3 - 2 * (gy - iy));
          const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * fx;
          const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * fx;
          field[y * size + x]! += (top + (bottom - top) * fy) * amplitude;
        }
      }
    }
    let low = Infinity;
    let high = -Infinity;
    for (const value of field) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    for (let index = 0; index < field.length; index += 1) data[index * 4 + channel] = (field[index]! - low) / (high - low) * 255;
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const VERTEX = /* glsl */ `
attribute vec4 aPos;   // centre, orientation: 0 billboard, 1 along an axis facing the camera, 2 flat on the ground
attribute vec4 aAxis;  // half axis vector (billboard: angle, half height), half width
attribute vec4 aColor; // linear HDR colour, opacity
attribute vec4 aData;  // shape, age 0..1, seed, shape parameter
varying vec2 vUv;
varying vec2 vSize;
varying vec4 vColor;
varying vec4 vData;
void main() {
  vec2 corner = position.xy;
  vec3 world;
  float w = aAxis.w;
  if (aPos.w < 0.5) {
    float h = aAxis.y > 0.0 ? aAxis.y : w;
    float c = cos(aAxis.x), s = sin(aAxis.x);
    vec2 p = mat2(c, s, -s, c) * (corner * vec2(w, h));
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    world = aPos.xyz + right * p.x + up * p.y;
    vSize = vec2(w, h);
  } else {
    vec3 u = aAxis.xyz;
    vec3 across = aPos.w < 1.5 ? cross(u, cameraPosition - aPos.xyz) : cross(u, vec3(0.0, 1.0, 0.0));
    vec3 side = across / max(length(across), 1e-5) * w;
    world = aPos.xyz + side * corner.x + u * corner.y;
    vSize = vec2(w, length(u));
  }
  vUv = corner;
  vColor = aColor;
  vData = aData;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
varying vec2 vUv;
varying vec2 vSize;
varying vec4 vColor;
varying vec4 vData;

float capsule(vec2 p, float half_, float tailRadius, float headRadius) {
  float t = clamp((p.y + half_) / (2.0 * half_), 0.0, 1.0);
  return length(vec2(p.x, p.y - clamp(p.y, -half_, half_))) - mix(tailRadius, headRadius, t);
}

// Premultiplied "over": puts colour c with coverage a on top of what is already in out.
void over(inout vec4 o, vec3 c, float a) { o.rgb = o.rgb * (1.0 - a) + c * a; o.a = o.a * (1.0 - a) + a; }

void main() {
  int shape = int(vData.x + 0.5);
  float age = vData.y, seed = vData.z, param = vData.w;
  vec2 uv = vUv;
  vec2 p = uv * vSize; // metres
  float d = length(uv);
  vec3 c = vColor.rgb;
  vec4 o = vec4(0.0);

  if (shape == ${Shape.Glow}) {
    float f = max(0.0, 1.0 - d);
    o.rgb = c * (f * f * mix(1.0, f * f * f, param) + param * smoothstep(0.35, 0.0, d));
  } else if (shape == ${Shape.Ring}) {
    float band = max(0.0, 1.0 - abs(d - (1.0 - param)) / param);
    o.rgb = c * band * band;
  } else if (shape == ${Shape.Spark}) {
    float head = smoothstep(-1.0, 0.8, uv.y);
    float across = max(0.0, 1.0 - abs(uv.x));
    o.rgb = c * across * across * head * smoothstep(1.0, 0.75, uv.y);
  } else if (shape == ${Shape.Fire}) {
    if (d > 1.0) discard;
    vec2 q = uv * 0.19 + vec2(seed * 7.31, seed * 3.17);
    vec2 warp = texture2D(uNoise, q * 0.8 + age * 0.1).rg - 0.5;
    vec2 at = q + warp * 0.3 - uv * age * 0.05;
    float n = texture2D(uNoise, at).b;
    float m = texture2D(uNoise, at * 2.4 + age * 0.2).a;
    float turb = n * 0.7 + m * 0.3;
    // Lit from the top: the difference to a sample toward the light reads as rounded lobes.
    float lit = clamp((n - texture2D(uNoise, at + vec2(0.0, 0.035)).b) * 5.0 + 0.5, 0.0, 1.0);
    float ball = 1.0 - d * (1.0 + age * 0.25);
    float density = ball + (turb - 0.55) * (0.9 + age) - age * age * 0.45;
    float body = smoothstep(0.02, 0.45, density);
    float heat = clamp(ball * 1.15 + (turb - 0.5) * 2.2 - age * 1.3 + 0.1, 0.0, 1.0);
    vec3 glow = c * (0.25 + 0.8 * lit + 3.2 * smoothstep(0.1, 0.65, heat));
    glow = mix(glow, c * 2.2 + vec3(3.8, 3.2, 2.6), smoothstep(0.62, 1.0, heat));
    glow *= smoothstep(0.95, 0.3, age);
    vec3 soot = mix(vec3(0.014, 0.012, 0.016), vec3(0.09, 0.08, 0.085) + c * 0.05, lit * lit);
    float cover = body * mix(0.55, 0.8, smoothstep(0.2, 0.6, age)) * (1.0 - smoothstep(0.45, 1.0, age));
    o = vec4(soot * cover + glow * body * (0.35 + 0.65 * smoothstep(0.0, 0.35, heat)), cover);
  } else if (shape == ${Shape.Smoke}) {
    if (d > 1.0) discard;
    float n = texture2D(uNoise, uv * 0.3 + seed * 5.7 + age * 0.08).g;
    float a = smoothstep(0.0, 0.5, n * 1.4 - d * d - age * 0.35) * (1.0 - age) * vColor.a;
    o = vec4(c * a, a);
  } else if (shape == ${Shape.Hex}) {
    float r = 1.0 - param * 0.5;
    vec2 q = abs(uv);
    float hex = max(q.x * 0.866 + q.y * 0.5, q.y);
    float edge = max(0.0, 1.0 - abs(hex - r) / 0.09);
    vec2 g = p * 3.2;
    vec2 cell = mod(g, vec2(1.0, 1.732)) - vec2(0.5, 0.866);
    vec2 cell2 = mod(g - vec2(0.5, 0.866), vec2(1.0, 1.732)) - vec2(0.5, 0.866);
    vec2 h = abs(dot(cell, cell) < dot(cell2, cell2) ? cell : cell2);
    float lattice = smoothstep(0.38, 0.5, max(h.x, h.x * 0.5 + h.y * 0.866));
    o.rgb = c * (edge * edge * 1.6 + lattice * smoothstep(r, r * 0.4, hex) * 0.55 + lattice * edge);
  } else if (shape == ${Shape.Pulse}) {
    float r = param, h = vSize.y * 0.62;
    float s = capsule(p, h, r * 0.2, r * 1.15);
    float tail = smoothstep(-vSize.y, vSize.y * 0.4, p.y);
    float halo = max(0.0, 1.0 - max(s, 0.0) / (r * 2.2));
    // A thin dark-teal skirt keeps the bolt legible against white cloud.
    over(o, c * 0.04, 0.55 * smoothstep(r * 1.1, 0.0, s) * step(0.0, s) * tail);
    over(o, c * 2.4, smoothstep(0.03, -0.03, s) * mix(0.45, 1.0, tail));
    over(o, vec3(7.0, 8.0, 8.0), smoothstep(0.0, -r * 0.7, s) * smoothstep(0.2, 0.65, tail));
    o.rgb += c * halo * halo * halo * 0.6 * tail;
  } else if (shape == ${Shape.Shard}) {
    float r = param;
    float s = (abs(p.x) / (r * 1.15) + abs(p.y) / (vSize.y * 0.75) - 1.0) * r;
    float fade = smoothstep(1.0, 0.5, d);
    over(o, c * 0.04, 0.45 * smoothstep(r, 0.0, s) * step(0.0, s));
    over(o, c * 2.4, smoothstep(0.03, -0.03, s));
    over(o, vec3(7.0), smoothstep(-r * 0.15, -r * 0.7, s));
    o.rgb += c * exp(-max(s, 0.0) / (r * 0.8)) * 0.5 * fade;
    o *= vColor.a;
  } else if (shape == ${Shape.Lance}) {
    float r = param;
    float n = texture2D(uNoise, vec2(p.x * 0.6, p.y * 0.16 + uTime * 5.0)).r;
    float s = capsule(p, vSize.y * 0.75, r * 0.12, r * (0.85 + n * 0.35));
    float fade = max(0.0, 1.0 - uv.x * uv.x) * max(0.0, 1.0 - uv.y * uv.y);
    over(o, c * 0.04, 0.5 * smoothstep(r * 0.9, 0.0, s) * step(0.0, s));
    over(o, c * 2.8, smoothstep(0.03, -0.03, s));
    over(o, vec3(9.0, 10.0, 10.0), smoothstep(0.0, -r * 0.65, s));
    o.rgb += c * exp(-max(s, 0.0) / (r * (0.4 + n * 0.5))) * 0.8 * fade * fade;
  } else if (shape == ${Shape.Drop} || shape == ${Shape.Dart} || shape == ${Shape.Needle}) {
    float r = param, s;
    float head = vSize.y - r * 3.2;
    float len = vSize.y * 1.45;
    if (shape == ${Shape.Drop}) {
      float t = clamp((head - p.y) / len, 0.0, 1.0);
      s = length(vec2(p.x, p.y - clamp(p.y, head - len, head))) - r * 1.1 * (1.0 - t * 0.92);
    } else if (shape == ${Shape.Dart}) {
      // Spearhead: a sharp point, widest just behind it, then a long thinning tail.
      float y = head + r * 2.4 - p.y;
      float w = y < r * 3.0 ? y * 0.34 : mix(r * 1.02, 0.0, clamp((y - r * 3.0) / (len - r * 3.0), 0.0, 1.0));
      s = max(abs(p.x) - w, max(-y, y - len));
    } else {
      s = capsule(p, vSize.y * 0.66, r * 0.1, r * 0.72);
      head = vSize.y * 0.66;
    }
    // Capsule-distance falloff, exactly zero before the quad border.
    float halo = max(0.0, 1.0 - max(s, 0.0) / (r * 1.8));
    o.rgb = c * halo * halo * halo * 0.6;
    // Dark outline first, so the shape holds against bright cloud and fire.
    over(o, vec3(0.012, 0.0, 0.01), smoothstep(r * 0.55, r * 0.3, s) * 0.85);
    over(o, c * 2.1, smoothstep(r * 0.12, -r * 0.12, s));
    float core = shape == ${Shape.Drop} ? smoothstep(r * 1.0, r * 0.1, length(vec2(p.x, (p.y - head) * 0.55))) : smoothstep(r * 0.55, 0.0, abs(p.x)) * smoothstep(head - len * 0.7, head, p.y);
    over(o, vec3(7.0) + c, core * smoothstep(r * 0.05, -r * 0.25, s));
  } else if (shape == ${Shape.Orb}) {
    float r = param;
    float l = length(p);
    float beat = 0.5 + 0.5 * sin(uTime * 14.0 + seed * 20.0);
    float halo = max(0.0, 1.0 - max(l - r * 1.5, 0.0) / (r * 1.6));
    o.rgb = c * halo * halo * halo * 0.55;
    over(o, vec3(0.012, 0.0, 0.01), smoothstep(r * 1.95, r * 1.75, l) * 0.92);
    over(o, c * (1.8 + beat * 0.6), smoothstep(r * 1.38, r * 1.22, l));
    over(o, c * 0.12, smoothstep(r * 0.98, r * 0.86, l));
    over(o, vec3(7.0) + c, smoothstep(r * (0.7 + beat * 0.12), r * 0.2, l));
  } else if (shape == ${Shape.Beam}) {
    float n = texture2D(uNoise, vec2(uv.x * 0.35 + seed, p.y * 0.07 - uTime * 2.6)).r;
    float m = texture2D(uNoise, vec2(uv.x * 0.8, p.y * 0.19 - uTime * 4.7)).g;
    float x = abs(uv.x) / (0.34 + 0.2 * n + 0.08 * m); // param of the hit width: the quad is 2x as wide
    float ends = smoothstep(1.0, 0.94, abs(uv.y));
    o.rgb = c * exp(-x * x * 0.8) * 0.55;
    over(o, c * (2.2 + 2.0 * m), smoothstep(1.25, 0.8, x));
    over(o, vec3(8.0, 5.0, 6.0), smoothstep(0.55, 0.1, x + (m - 0.5) * 1.2));
    o *= ends * smoothstep(1.0, 0.8, abs(uv.x)) * vColor.a;
  } else if (shape == ${Shape.Line}) {
    // param: how far the warning has progressed. A wide sleeve closes onto a thin hard line.
    float x = abs(p.x);
    float sleeve = mix(vSize.x * 0.82, 0.12, param);
    float dash = 0.65 + 0.35 * step(0.45, fract(p.y * 0.55 - uTime * 3.0));
    over(o, vec3(0.02, 0.0, 0.01), smoothstep(0.18, 0.11, x) * 0.7);
    over(o, c * (1.8 + param * 1.8), smoothstep(0.065, 0.03, x) * dash);
    o.rgb += c * (smoothstep(0.07, 0.0, abs(x - sleeve)) * 1.4 + smoothstep(sleeve, 0.0, x) * 0.14 + exp(-x * 7.0) * param);
    o *= smoothstep(1.0, 0.94, abs(uv.y)) * vColor.a;
  } else if (shape == ${Shape.Lane}) {
    float x = abs(uv.x);
    float edge = smoothstep(0.86, 0.91, x) * smoothstep(1.0, 0.96, x);
    float chevron = step(0.55, fract((p.y - abs(p.x) * 0.9) * 0.34 - uTime * 2.4)) * smoothstep(0.82, 0.74, x);
    float pulse = 0.65 + 0.35 * sin(uTime * (8.0 + param * 18.0));
    over(o, vec3(0.03, 0.0, 0.012), (0.2 + 0.2 * param) * step(x, 0.97));
    over(o, c * (0.5 + param * 1.3) * pulse, chevron * (0.28 + 0.6 * param * param));
    over(o, c * (1.6 + 2.0 * param), edge);
    o.rgb += c * pow(x, 3.0) * 0.25;
    o *= smoothstep(1.0, 0.8, abs(uv.y)) * vColor.a;
  } else if (shape == ${Shape.Burn}) {
    vec2 q = vec2(p.x * 0.16 + seed, p.y * 0.1);
    float n = texture2D(uNoise, q + vec2(0.0, -uTime * 0.55)).r;
    float m = texture2D(uNoise, q * 2.4 + vec2(uTime * 0.2, -uTime * 1.3)).g;
    float flame = smoothstep(0.32, 0.95, n * 0.7 + m * 0.6 - abs(uv.x) * 0.3);
    float edge = smoothstep(0.82, 0.9, abs(uv.x)) * smoothstep(1.0, 0.94, abs(uv.x));
    over(o, vec3(0.03, 0.004, 0.0), 0.7 * smoothstep(1.0, 0.9, abs(uv.x)));
    o.rgb += mix(c * 1.2, vec3(7.0, 3.6, 1.2), flame * flame) * flame + c * edge * 2.5;
    o *= smoothstep(1.0, 0.92, abs(uv.y)) * vColor.a;
  } else if (shape == ${Shape.Bolt}) {
    float t = floor(uTime * 24.0) * 0.137 + seed;
    float wander = (texture2D(uNoise, vec2(p.y * 0.07, t)).r - 0.5) * 1.5 + (texture2D(uNoise, vec2(p.y * 0.3, t * 2.0)).g - 0.5) * 0.5;
    float x = abs(uv.x - wander * (1.0 - param * 0.5));
    o.rgb = vec3(4.5, 5.0, 6.5) * smoothstep(0.07, 0.015, x) + c * (exp(-x * 9.0) * 0.9 + exp(-abs(uv.x) * 3.0) * 0.12);
    o *= smoothstep(1.0, 0.93, abs(uv.y)) * smoothstep(1.0, 0.8, abs(uv.x)) * vColor.a;
  } else if (shape == ${Shape.Shaft}) {
    float across = max(0.0, 1.0 - abs(uv.x));
    float up = 0.5 + uv.y * 0.5;
    o.rgb = c * across * across * (1.0 - up) * (0.75 + 0.25 * sin(p.y * 4.0 - uTime * 7.0)) * vColor.a;
  } else if (shape == ${Shape.Ribbon}) {
    float across = max(0.0, 1.0 - abs(uv.x));
    // A negative param gives a tent along the length: overlapping trail pieces then sum without seams.
    float along = param < 0.0 ? max(0.0, 1.0 - abs(uv.y)) : mix(param, 1.0, 0.5 + uv.y * 0.5);
    o.rgb = c * across * along * vColor.a;
  } else if (shape == ${Shape.Flame}) {
    // An engine cone, nozzle at the head (uv.y = 1). param: how much it flickers.
    float t = 0.5 - uv.y * 0.5;
    float n = texture2D(uNoise, vec2(uv.x * 0.22 + seed, t * 0.55 - uTime * 3.2)).r - 0.5;
    float w = 0.72 * sqrt(smoothstep(0.0, 0.14, t)) * max(0.0, 1.0 - t * (1.0 + n * param));
    float x = abs(uv.x + n * param * 0.35 * t);
    float cone = smoothstep(w, w * 0.25, x) * step(0.001, w);
    float hot = smoothstep(w * 0.62, 0.0, x) * step(0.001, w) * clamp(1.0 - t * 1.9, 0.0, 1.0);
    float soft = max(0.0, 1.0 - abs(uv.x));
    o.rgb = (c * (cone * (1.0 - t * 0.7) + soft * soft * soft * (1.0 - t) * smoothstep(0.0, 0.2, t) * 0.3) + vec3(5.0, 6.0, 6.5) * hot) * vColor.a;
  } else if (shape == ${Shape.Star}) {
    float f = max(0.0, 1.0 - d);
    float rays = max(0.0, 1.0 - abs(uv.x) * 9.0) * max(0.0, 1.0 - abs(uv.y)) + max(0.0, 1.0 - abs(uv.y) * 9.0) * max(0.0, 1.0 - abs(uv.x));
    o.rgb = c * (rays * rays + f * f * f * f);
  }
  // Glow-like shapes fade through their colour, which already carries opacity.
  if (shape <= ${Shape.Spark} || shape == ${Shape.Hex} || shape == ${Shape.Star}) o.rgb *= vColor.a;
  if (shape == ${Shape.Fire}) o *= vColor.a;
  gl_FragColor = o;
}
`;

/** An immediate-mode batch: call the push methods every frame, then end(). */
export class Quads {
  readonly mesh: THREE.Mesh;
  private readonly data: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly range = { start: 0, count: 0 };
  private count = 0;

  constructor(readonly capacity: number, material: THREE.ShaderMaterial, renderOrder: number) {
    this.data = new Float32Array(capacity * STRIDE);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    ['aPos', 'aAxis', 'aColor', 'aData'].forEach((name, index) => this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, index * 4)));
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
  }

  static material(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { uNoise: { value: noiseTexture() }, uTime: { value: 0 } },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
  }

  private write(x: number, y: number, z: number, mode: number, ux: number, uy: number, uz: number, w: number, color: THREE.Color, intensity: number, alpha: number, shape: Shape, age: number, seed: number, param: number): void {
    if (this.count >= this.capacity) return;
    const d = this.data;
    let i = this.count * STRIDE;
    d[i++] = x; d[i++] = y; d[i++] = z; d[i++] = mode;
    d[i++] = ux; d[i++] = uy; d[i++] = uz; d[i++] = w;
    d[i++] = color.r * intensity; d[i++] = color.g * intensity; d[i++] = color.b * intensity; d[i++] = alpha;
    d[i++] = shape; d[i++] = age; d[i++] = seed; d[i] = param;
    this.count += 1;
  }

  billboard(shape: Shape, x: number, y: number, z: number, size: number, color: THREE.Color, intensity: number, alpha = 1, param = 0, age = 0, seed = 0, angle = 0): void {
    this.write(x, y, z, 0, angle, 0, 0, size, color, intensity, alpha, shape, age, seed, param);
  }

  /** A quad from tail to head that turns to face the camera. */
  segment(shape: Shape, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, width: number, color: THREE.Color, intensity: number, alpha = 1, param = 0, age = 0, seed = 0): void {
    this.write((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 1, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2, width, color, intensity, alpha, shape, age, seed, param);
  }

  /** Lies flat at height y; (dx, dz) is the half length, so the quad's "up" points that way. */
  flat(shape: Shape, x: number, y: number, z: number, dx: number, dz: number, width: number, color: THREE.Color, intensity: number, alpha = 1, param = 0, age = 0, seed = 0): void {
    this.write(x, y, z, 2, dx, 0, dz, width, color, intensity, alpha, shape, age, seed, param);
  }

  end(): void {
    this.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    this.range.count = this.count * STRIDE;
    this.buffer.clearUpdateRanges();
    if (this.count > 0) this.buffer.updateRanges.push(this.range);
    this.buffer.needsUpdate = true;
    this.count = 0;
  }
}
