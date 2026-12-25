import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const FILES = import.meta.glob<string>('../assets/models/*.glb', { eager: true, query: '?url', import: 'default' });

export interface Part {
  geometry: THREE.BufferGeometry;
  /** The same part with about 40% of the triangles. */
  low: THREE.BufferGeometry;
  position: THREE.Vector3;
}

export interface Model {
  parts: Record<string, Part>;
  material: THREE.MeshStandardMaterial;
}

export type Models = Record<string, Model>;

/** Every model in src/assets/models, by file name. */
export async function loadModels(onProgress: (fraction: number) => void): Promise<Models> {
  const loader = new GLTFLoader();
  const models: Models = {};
  const files = Object.entries(FILES);
  let done = 0;
  await Promise.all(files.map(async ([path, url]) => {
    const gltf = await loader.loadAsync(url);
    const meshes: THREE.Mesh[] = [];
    gltf.scene.traverse((node) => { if (node instanceof THREE.Mesh) meshes.push(node); });
    const parts: Model['parts'] = {};
    for (const mesh of meshes) {
      if (mesh.name.endsWith('_LOD1')) continue;
      const low = meshes.find((candidate) => candidate.name === `${mesh.name}_LOD1`);
      parts[mesh.name] = { geometry: mesh.geometry, low: low?.geometry ?? mesh.geometry, position: mesh.position.clone() };
    }
    models[path.split('/').pop()!.replace('.glb', '')] = { parts, material: meshes[0]!.material as THREE.MeshStandardMaterial };
    done += 1;
    onProgress(done / files.length);
  }));
  return models;
}

/**
 * The game's one surface shader: three's standard PBR plus hit flash, ward shell, battle damage and
 * beat glow. `still` crowds never move, so damage can vary by place. State is (flash, ward, damage, glow), per instance for crowds or a uniform for single objects.
 */
export function entityMaterial(base: THREE.MeshStandardMaterial, instanced: boolean, still = false): THREE.MeshStandardMaterial & { state: THREE.Vector4 } {
  const material = base.clone() as THREE.MeshStandardMaterial & { state: THREE.Vector4 };
  const state = new THREE.Vector4(0, 0, 0, 1);
  material.state = state;
  material.emissiveIntensity = 2;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uState = { value: state };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${instanced ? 'attribute' : 'uniform'} vec4 uState;\nvarying vec4 vState;\nvarying vec3 vLocal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvState = uState;\nvLocal = position${still ? ' + instanceMatrix[3].xyz' : ''};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vState;
varying vec3 vLocal;
float cell(vec3 p) { p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float smoothCell(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(cell(i), cell(i + vec3(1,0,0)), f.x), mix(cell(i + vec3(0,1,0)), cell(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(cell(i + vec3(0,0,1)), cell(i + vec3(1,0,1)), f.x), mix(cell(i + vec3(0,1,1)), cell(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance *= vState.w;
if (vState.z > 0.) {
  float wound = smoothCell(vLocal * 2.6) * .65 + smoothCell(vLocal * 6.) * .35;
  float edge = vState.z * .62;
  diffuseColor.rgb *= mix(1., .16, smoothstep(edge + .1, edge - .04, wound));
  totalEmissiveRadiance += vec3(2.2, .55, .1) * smoothstep(.055, 0., abs(wound - edge)) * vState.z;
}`)
      .replace('#include <opaque_fragment>', `float rimLight = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.5);
outgoingLight += vec3(.25, .62, 1.3) * vState.y * (.05 + rimLight * 1.5);
outgoingLight = mix(outgoingLight, vec3(2.4), vState.x);
#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `entity-${instanced}-${still}`;
  return material;
}

const matrix = new THREE.Matrix4();

/** An instanced crowd of one part, refilled every frame. */
export class Crowd {
  readonly mesh: THREE.InstancedMesh;
  private readonly states: THREE.InstancedBufferAttribute;
  private count = 0;

  constructor(private readonly part: Part, material: THREE.Material, private readonly capacity: number) {
    this.states = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.mesh = new THREE.InstancedMesh(part.geometry, material, capacity);
    part.geometry.setAttribute('uState', this.states);
    part.low.setAttribute('uState', this.states);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  setLow(low: boolean): void { this.mesh.geometry = low ? this.part.low : this.part.geometry; }

  begin(): void { this.count = 0; }

  add(transform: THREE.Object3D, flash = 0, ward = 0, damage = 0, glow = 1): void {
    if (this.count >= this.capacity) return;
    transform.updateMatrix();
    this.mesh.setMatrixAt(this.count, matrix.copy(transform.matrix));
    this.states.setXYZW(this.count, flash, ward, damage, glow);
    this.count += 1;
  }

  end(): void {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.states.needsUpdate = true;
  }
}
