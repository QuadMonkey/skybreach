import * as THREE from 'three';

/** Pitch of the backdrop's "world" relative to the play plane: the sky's horizon sits 26 degrees below it. */
export const SKY_TILT = -26 * (Math.PI / 180);

/** Direction in untilted sky space: azimuth (degrees, positive right) and elevation above the horizon. */
export function skyDir(azimuth: number, elevation: number): THREE.Vector3 {
  const a = THREE.MathUtils.degToRad(azimuth);
  const e = THREE.MathUtils.degToRad(elevation);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

export const toWorld = (v: THREE.Vector3): THREE.Vector3 => v.applyAxisAngle(new THREE.Vector3(1, 0, 0), SKY_TILT);

const g = (v: number): string => v.toFixed(6);
export const vec3 = (v: THREE.Vector3): string => `vec3(${g(v.x)}, ${g(v.y)}, ${g(v.z)})`;
export const dirGlsl = (azimuth: number, elevation: number): string => vec3(skyDir(azimuth, elevation));

/** Tiling 64^3 value noise; every sky samples it, so many-octave shaders stay cheap to bake. */
export function noiseTexture(): THREE.Data3DTexture {
  const size = 64;
  const data = new Uint8Array(size * size * size);
  let state = 0x9e3779b9;
  for (let index = 0; index < data.length; index += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    data[index] = state >>> 24;
  }
  const texture = new THREE.Data3DTexture(data, size, size, size);
  texture.format = THREE.RedFormat;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

export const NOISE_GLSL = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
// textureLod keeps the D3D compiler from unrolling loops for implicit derivatives.
float n3(vec3 x){ vec3 i = floor(x), f = x - i; f = f * f * (3.0 - 2.0 * f); return textureLod(uNoise, (i + f + 0.5) / 64.0, 0.0).r; }
const mat3 ROT = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
float fbm(vec3 p, int octaves){
  float v = 0.0, a = 0.5;
  for (int o = 0; o < octaves; o++) { v += a * n3(p); p = ROT * p * 2.02 + 17.3; a *= 0.5; }
  return v + a; // the missing tail is replaced by its mean, so the range does not depend on the octave count
}
float hash12(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;

const FACE_VERTEX = 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Material that renders one cube face of a sky. `body` must define `vec3 sky(vec3 d)` in sky space. */
export function skyMaterial(body: string, noise: THREE.Data3DTexture, envLights: THREE.Vector4[], envColors: THREE.Vector3[]): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uNoise: { value: noise },
      uFace: { value: 0 },
      uSize: { value: 1 },
      uEnv: { value: 0 },
      uSamples: { value: 1 },
      uLightDir: { value: envLights },
      uLightColor: { value: envColors },
    },
    vertexShader: FACE_VERTEX,
    fragmentShader: /* glsl */ `
${NOISE_GLSL}
uniform int uFace;
uniform float uSize, uEnv;
uniform int uSamples;
uniform vec4 uLightDir[3];
uniform vec3 uLightColor[3];
float PX; // angular size of one texel, radians
${body}
void main(){
  // Rotated-grid supersampling for skies with hard edges (limbs, roof lines, window grids).
  vec3 color = vec3(0.0), w, d;
  for (int i = 0; i < uSamples; i++) {
    vec2 o = uSamples == 1 ? vec2(0.0) : i == 0 ? vec2(-0.125, -0.375) : i == 1 ? vec2(0.375, -0.125) : i == 2 ? vec2(0.125, 0.375) : vec2(-0.375, 0.125);
    vec2 q = (gl_FragCoord.xy + o) / uSize * 2.0 - 1.0;
    w = uFace == 0 ? vec3(1.0, -q.y, -q.x) : uFace == 1 ? vec3(-1.0, -q.y, q.x)
      : uFace == 2 ? vec3(q.x, 1.0, q.y) : uFace == 3 ? vec3(q.x, -1.0, -q.y)
      : uFace == 4 ? vec3(q.x, -q.y, 1.0) : vec3(-q.x, -q.y, -1.0);
    PX = 2.0 / uSize / dot(w, w) * length(w);
    w = normalize(w);
    const float c = ${g(Math.cos(-SKY_TILT))}, s = ${g(Math.sin(-SKY_TILT))};
    d = vec3(w.x, c * w.y - s * w.z, s * w.y + c * w.z);
    color += sky(d);
  }
  color /= float(uSamples);
  // Soft boxes for reflections only: metal hulls need bright shapes to mirror.
  if (uEnv > 0.5) for (int i = 0; i < 3; i++) color += uLightColor[i] * smoothstep(uLightDir[i].w, 1.0, dot(w, uLightDir[i].xyz));
  // R11F_G11F_B10F keeps 5-6 mantissa bits: relative dither hides the steps.
  color = max(color, 0.0) * (1.0 + (hash12(gl_FragCoord.xy + float(uFace) * 71.0) - 0.5) / 32.0);
  gl_FragColor = vec4(color, 1.0);
}`,
  });
}
