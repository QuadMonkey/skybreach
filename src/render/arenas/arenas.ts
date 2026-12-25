import * as THREE from 'three';
import type { ArenaHazards } from '../../sim/arena';
import { noiseTexture, skyDir, skyMaterial, toWorld } from './common';
import { type Overlay, overlay, particles, type ParticleSpec, rockField, starField } from './layers';
import { SKIES } from './skies';

export type ArenaQuality = 'Low' | 'Medium' | 'High';

export interface ArenaGrade {
  exposure: number;
  lift: THREE.Vector3;
  gain: THREE.Vector3;
  saturation: number;
}

type RGB = [number, number, number];
interface Light { az: number; el: number; color: RGB; intensity: number }

interface Look {
  /** Samples per texel in the full bake. */
  samples: number;
  /** World-space light sources, given as camera-friendly azimuth/elevation (not tilted). */
  key: Light;
  rim: Light;
  /** Reflection soft boxes: azimuth, elevation, cosine of the radius, colour. */
  env: [number, number, number, RGB][];
  fog: RGB;
  exposure: number;
  lift: RGB;
  gain: RGB;
  saturation: number;
  particles: ParticleSpec[];
}

const LOOKS: Look[] = [
  {
    samples: 4,
    key: { az: 55, el: 48, color: [1, 0.9, 0.8], intensity: 2.6 },
    rim: { az: 17, el: 8, color: [1, 0.62, 0.36], intensity: 2.2 },
    env: [[50, 45, 0.86, [1.6, 1.5, 1.4]], [-70, 25, 0.8, [0.25, 0.4, 0.75]], [15, -18, 0.93, [1.8, 0.9, 0.45]]],
    fog: [0.004, 0.008, 0.018], exposure: 1, lift: [0, 0, 0.002], gain: [1, 1, 1.03], saturation: 1,
    particles: [{ count: 140, min: [-45, -22, -55], size: [90, 18, 65], velocity: [0.12, 0, 0.45], width: 0.06, length: 0.06, color: [0.35, 0.45, 0.6], opacity: 0.45 }],
  },
  {
    samples: 4,
    key: { az: -70, el: 22, color: [1, 0.97, 0.93], intensity: 3 },
    rim: { az: 40, el: 16, color: [0.45, 0.62, 1], intensity: 1.4 },
    env: [[-65, 25, 0.9, [2.2, 2.15, 2.05]], [40, 25, 0.86, [0.22, 0.4, 0.8]], [0, -40, 0.75, [0.24, 0.24, 0.25]]],
    fog: [0.006, 0.007, 0.009], exposure: 1, lift: [0, 0, 0.001], gain: [0.99, 1, 1.02], saturation: 1,
    particles: [{ count: 240, min: [-48, -26, -60], size: [96, 22, 72], velocity: [0.55, -0.05, 0.2], width: 0.07, length: 0.07, color: [0.3, 0.32, 0.36], opacity: 0.45 }],
  },
  {
    samples: 2,
    key: { az: -40, el: 40, color: [1, 0.66, 0.44], intensity: 2.4 },
    rim: { az: -13, el: 4, color: [1, 0.42, 0.14], intensity: 3 },
    env: [[-20, 8, 0.82, [2.2, 0.9, 0.3]], [30, 55, 0.84, [0.55, 0.6, 0.85]], [0, -55, 0.75, [0.5, 0.14, 0.05]]],
    fog: [0.05, 0.018, 0.012], exposure: 1, lift: [0.001, 0, 0.001], gain: [1.04, 0.99, 0.96], saturation: 1,
    particles: [
      // Burning streaks rising past the ship, kept to the flanks and well below the field.
      { count: 45, min: [-52, -26, -55], size: [28, 24, 68], velocity: [-5, 15, 9], width: 0.07, length: 2.2, color: [1, 0.34, 0.08], opacity: 0.45 },
      { count: 45, min: [24, -26, -55], size: [28, 24, 68], velocity: [5, 15, 9], width: 0.07, length: 2.2, color: [1, 0.34, 0.08], opacity: 0.45 },
      { count: 90, min: [-40, -30, -60], size: [80, 22, 72], velocity: [0, 11, 7], width: 0.04, length: 0.7, color: [0.8, 0.3, 0.12], opacity: 0.25 },
      { count: 14, min: [-55, -34, -75], size: [110, 8, 85], velocity: [0.6, 0, 3.5], width: 5, length: 14, color: [0.016, 0.007, 0.01], opacity: 0.22, puff: true },
    ],
  },
  {
    samples: 2,
    key: { az: -25, el: 55, color: [0.62, 0.72, 1], intensity: 1.8 },
    rim: { az: -8, el: 8, color: [0.6, 0.7, 0.9], intensity: 1.8 },
    env: [[-10, 4, 0.86, [1.0, 1.15, 1.4]], [-35, 60, 0.8, [0.45, 0.55, 0.95]], [70, 20, 0.86, [0.2, 0.22, 0.35]]],
    fog: [0.008, 0.012, 0.022], exposure: 1.05, lift: [0, 0, 0.002], gain: [0.97, 1, 1.05], saturation: 0.92,
    particles: [
      { count: 520, min: [-40, -20, -50], size: [80, 34, 62], velocity: [-2.5, -26, 0], width: 0.022, length: 0.75, color: [0.3, 0.37, 0.52], opacity: 0.3 },
      { count: 16, min: [-55, -30, -75], size: [110, 8, 85], velocity: [1.6, 0, 0.5], width: 5, length: 11, color: [0.014, 0.018, 0.032], opacity: 0.55, puff: true },
    ],
  },
  {
    samples: 4,
    key: { az: 40, el: 45, color: [0.66, 0.72, 0.9], intensity: 1.7 },
    rim: { az: -18, el: 6, color: [1, 0.45, 0.18], intensity: 2.4 },
    env: [[-30, 2, 0.86, [1.6, 0.6, 0.2]], [40, 50, 0.84, [0.6, 0.68, 0.95]], [30, -5, 0.93, [0.8, 0.34, 0.12]]],
    fog: [0.014, 0.01, 0.012], exposure: 1.05, lift: [0.001, 0, 0.001], gain: [1.02, 0.99, 1], saturation: 0.96,
    particles: [
      { count: 130, min: [-44, -24, -55], size: [88, 26, 66], velocity: [0.7, 1.4, 0.2], width: 0.05, length: 0.09, color: [0.9, 0.3, 0.07], opacity: 0.4 },
      { count: 160, min: [-44, -26, -55], size: [88, 24, 66], velocity: [0.5, -0.6, 0.3], width: 0.07, length: 0.07, color: [0.2, 0.2, 0.22], opacity: 0.35 },
      { count: 10, min: [-55, -34, -70], size: [110, 8, 75], velocity: [0.9, 0, 0.2], width: 6, length: 12, color: [0.02, 0.012, 0.011], opacity: 0.5, puff: true },
    ],
  },
];

const FACE_SIZE: Record<ArenaQuality, number> = { High: 2048, Medium: 1536, Low: 1024 };
const DENSITY: Record<ArenaQuality, number> = { High: 1, Medium: 0.65, Low: 0.35 };
const PREVIEW_SIZE = 384;
const TILE = 512;
const MAX_CACHED = 2;

interface Arena {
  material: THREE.ShaderMaterial;
  layers: THREE.Group;
  environment?: THREE.WebGLRenderTarget;
  preview?: THREE.WebGLCubeRenderTarget;
  full?: THREE.WebGLCubeRenderTarget;
  fullSize: number;
  /** Next tile to bake while `full` is incomplete. */
  tile: number;
  compiled: boolean;
}

export class ArenaBackdrop {
  readonly grade: ArenaGrade = { exposure: 1, lift: new THREE.Vector3(), gain: new THREE.Vector3(1, 1, 1), saturation: 1 };
  /** Blender props are placed here later. */
  readonly props = new THREE.Group();

  private readonly arenas: Arena[];
  private readonly time: THREE.IUniform<number> = { value: 0 };
  private readonly overlay: Overlay = overlay();
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly bakeScene = new THREE.Scene();
  private readonly bakeMesh: THREE.Mesh;
  private readonly bakeCamera = new THREE.Camera();
  private readonly queue: number[] = [];
  private readonly recent: number[] = [];
  private readonly fog = new THREE.Fog('#000000', 90, 420);
  private quality: ArenaQuality = 'High';
  private index = 0;
  private flash = 0;
  private striking = false;
  private seed = 1;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly keyLight: THREE.DirectionalLight,
    private readonly rimLight: THREE.DirectionalLight,
  ) {
    const noise = noiseTexture();
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.bakeMesh = new THREE.Mesh(triangle);
    this.bakeMesh.frustumCulled = false;
    this.bakeScene.add(this.bakeMesh);

    this.arenas = SKIES.map((body, index) => {
      const look = LOOKS[index]!;
      const lights = look.env.map(([az, el, cos]) => {
        const d = skyDir(az, el);
        return new THREE.Vector4(d.x, d.y, d.z, cos);
      });
      const material = skyMaterial(body, noise, lights, look.env.map((light) => new THREE.Vector3(...light[3])));
      const layers = new THREE.Group();
      for (const spec of look.particles) layers.add(particles(spec, noise, this.time));
      layers.visible = false;
      scene.add(layers);
      return { material, layers, fullSize: 0, tile: 0, compiled: false };
    });

    // Stars: the planet disc (direction, cosine of angular radius) hides those behind it.
    const blocker = (az: number, el: number, degrees: number): THREE.Vector4 => {
      const d = skyDir(az, el);
      return new THREE.Vector4(d.x, d.y, d.z, Math.cos(THREE.MathUtils.degToRad(degrees)));
    };
    this.arenas[0]!.layers.add(starField(3200, [blocker(0, -56, 57.6), blocker(-17, 3.6, 1.6)], this.time));
    this.arenas[1]!.layers.add(starField(2400, [blocker(0, -46, 42), blocker(18.5, 3.4, 2.5)], this.time));
    this.arenas[1]!.layers.add(rockField(46, toWorld(skyDir(-60, 30)), this.time));

    scene.add(this.overlay.mesh, this.props);
    scene.fog = this.fog;
    this.setArena(0);
  }

  setArena(index: number): void {
    this.index = THREE.MathUtils.clamp(Math.trunc(index), 0, this.arenas.length - 1);
    const arena = this.arenas[this.index]!;
    const look = LOOKS[this.index]!;
    this.arenas.forEach((other, at) => { other.layers.visible = at === this.index; });
    this.touch(this.index);
    this.ensureEnvironment(arena);
    if (!this.isBaked(arena)) {
      // A small bake is on screen at once; the full-size one replaces it a few frames later.
      arena.preview ??= this.bakeCube(arena, PREVIEW_SIZE);
      this.enqueue(this.index, true);
    }
    this.showSky(arena);
    this.scene.environment = arena.environment!.texture;
    this.applyLight(this.keyLight, look.key);
    this.applyLight(this.rimLight, look.rim);
    this.fog.color.setRGB(...look.fog);
    this.grade.exposure = look.exposure;
    this.grade.lift.set(...look.lift);
    this.grade.gain.set(...look.gain);
    this.grade.saturation = look.saturation;
    this.overlay.uniforms.uBeams.value = this.index === 4 ? 1 : 0;
    this.overlay.mesh.visible = this.index === 4;
    this.flash = 0;
    this.striking = false;
    for (const flash of this.overlay.flashes) flash.w = 0;
  }

  prewarm(index: number): void {
    const arena = this.arenas[index];
    if (!arena || this.isBaked(arena)) return;
    this.touch(index);
    this.enqueue(index, false);
    if (!arena.compiled) {
      this.bakeMesh.material = arena.material;
      // Compile with a sky target bound: three keys programs on the output, so compiling for the canvas would be wasted.
      const previous = this.renderer.getRenderTarget();
      const scratch = this.cubeTarget(1);
      this.renderer.setRenderTarget(scratch);
      const compiling = this.renderer.compileAsync(this.bakeScene, this.bakeCamera);
      this.renderer.setRenderTarget(previous);
      void compiling.then(() => {
        scratch.dispose();
        arena.compiled = true;
        this.ensureEnvironment(arena);
      });
    }
  }

  setQuality(quality: ArenaQuality): void {
    this.quality = quality;
    for (const arena of this.arenas) {
      for (const layer of arena.layers.children) {
        if (!(layer instanceof THREE.Mesh) || !(layer.geometry instanceof THREE.InstancedBufferGeometry)) continue;
        const geometry = layer.geometry;
        const total = (geometry.getAttribute('seed') ?? geometry.getAttribute('offset')).count;
        geometry.instanceCount = Math.ceil(total * DENSITY[quality]);
      }
    }
    // Re-bake what is on screen at the new size; the old cube stays up until bakeStep replaces it.
    if (!this.isBaked(this.arenas[this.index]!)) this.enqueue(this.index, true);
  }

  /** True once the current arena is showing its full-resolution sky. */
  get ready(): boolean { return this.isBaked(this.arenas[this.index]!); }

  update(dt: number, time: number, hazards: ArenaHazards, cameraX: number): void {
    this.time.value = time;
    this.bakeStep();
    // Bounded drift: the sky breathes without ever turning the composition away.
    const yaw = Math.sin(time * 0.021) * 0.018 + cameraX * 0.0006;
    this.scene.backgroundRotation.set(0, yaw, 0);
    this.scene.environmentRotation.set(0, yaw, 0);
    for (const layer of this.arenas[this.index]!.layers.children) if (layer instanceof THREE.Points) layer.rotation.y = yaw;
    this.overlay.uniforms.uYaw.value = yaw;
    if (this.index === 3) this.updateLightning(dt, hazards);
  }

  private updateLightning(dt: number, hazards: ArenaHazards): void {
    const striking = hazards.lightningRemaining > 0;
    if (striking && !this.striking) {
      this.flash = 1;
      const main = this.random();
      // Inside one of the cloud towers or the deck, never the same spot twice in a row.
      const sites: [number, number][] = [[-27, 1], [-24, -7], [-8, -10], [12, -13], [27, 3], [23, -5], [4, -6]];
      const first = Math.floor(main * sites.length);
      this.overlay.flashes.forEach((flash, i) => {
        const [az, el] = sites[(first + i * 3) % sites.length]!;
        const d = skyDir(az + (this.random() - 0.5) * 8, el + (this.random() - 0.5) * 4);
        flash.set(d.x, d.y, d.z, 0);
      });
    }
    this.striking = striking;
    this.flash = striking ? 1 : Math.max(0, this.flash - dt * 2.4);
    const flicker = this.flash * this.flash * (0.65 + 0.35 * Math.sin(this.time.value * 73));
    this.overlay.flashes.forEach((flash, i) => { flash.w = flicker * [1, 0.55, 0.3][i]!; });
    this.overlay.mesh.visible = this.flash > 0;
    this.rimLight.intensity = LOOKS[3]!.rim.intensity + flicker * 4;
  }

  private random(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  private applyLight(light: THREE.DirectionalLight, spec: Light): void {
    light.color.setRGB(...spec.color);
    light.intensity = spec.intensity;
    // Given in play-plane space, around the middle of the field.
    light.position.copy(skyDir(spec.az, spec.el)).multiplyScalar(60).add(light.target.position);
  }

  private isBaked(arena: Arena): boolean {
    return !!arena.full && arena.fullSize === FACE_SIZE[this.quality] && arena.tile >= this.tileCount(arena.fullSize);
  }

  private tileCount(size: number): number { return 6 * Math.ceil(size / TILE) ** 2; }

  private showSky(arena: Arena): void {
    const target = arena.full && arena.tile >= this.tileCount(arena.fullSize) ? arena.full : arena.preview!;
    this.scene.background = target.texture;
    this.overlay.uniforms.uSky.value = target.texture;
  }

  private enqueue(index: number, first: boolean): void {
    const at = this.queue.indexOf(index);
    if (at >= 0) {
      if (!first) return;
      this.queue.splice(at, 1);
    }
    if (first) this.queue.unshift(index);
    else this.queue.push(index);
  }

  /** Keeps the newest few full-size skies; a 2048 cube in R11F_G11F_B10F is about 100 MB. */
  private touch(index: number): void {
    const at = this.recent.indexOf(index);
    if (at >= 0) this.recent.splice(at, 1);
    this.recent.unshift(index);
    for (const old of this.recent.splice(MAX_CACHED)) {
      // The sky on screen is never dropped, however many others are prewarmed.
      if (old === this.index) { this.recent.push(old); continue; }
      const arena = this.arenas[old]!;
      arena.full?.dispose();
      arena.full = undefined;
      arena.tile = 0;
      const queued = this.queue.indexOf(old);
      if (queued >= 0) this.queue.splice(queued, 1);
    }
  }

  private cubeTarget(size: number): THREE.WebGLCubeRenderTarget {
    return new THREE.WebGLCubeRenderTarget(size, {
      type: THREE.UnsignedInt101111Type,
      format: THREE.RGBFormat,
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
    });
  }

  /** Renders one tile (or a whole face) of `arena` into `target`, restoring renderer state. */
  private render(arena: Arena, target: THREE.WebGLCubeRenderTarget, face: number, x: number, y: number, size: number): void {
    const previous = this.renderer.getRenderTarget();
    const previousFace = this.renderer.getActiveCubeFace();
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    arena.material.uniforms.uFace!.value = face;
    arena.material.uniforms.uSize!.value = target.width;
    this.bakeMesh.material = arena.material;
    target.scissorTest = true;
    target.scissor.set(x, y, size, size);
    this.renderer.setRenderTarget(target, face);
    this.renderer.render(this.bakeScene, this.bakeCamera);
    this.renderer.setRenderTarget(previous, previousFace);
    this.renderer.autoClear = autoClear;
  }

  private bakeCube(arena: Arena, size: number): THREE.WebGLCubeRenderTarget {
    const target = this.cubeTarget(size);
    for (let face = 0; face < 6; face += 1) this.render(arena, target, face, 0, 0, size);
    arena.compiled = true;
    return target;
  }

  private ensureEnvironment(arena: Arena): void {
    if (arena.environment) return;
    arena.material.uniforms.uEnv!.value = 1;
    const cube = this.bakeCube(arena, 128);
    arena.material.uniforms.uEnv!.value = 0;
    arena.environment = this.pmrem.fromCubemap(cube.texture);
    cube.dispose();
  }

  /** One tile per frame, so a full bake never stalls the game. */
  private bakeStep(): void {
    const index = this.queue[0];
    if (index === undefined) return;
    const arena = this.arenas[index]!;
    if (!arena.compiled) {
      if (index !== this.index) return; // compileAsync is still working
      arena.compiled = true;
    }
    const size = FACE_SIZE[this.quality];
    if (arena.fullSize !== size || !arena.full) {
      // Never free the cube that is currently the background.
      const old = arena.full;
      if (old && this.scene.background === old.texture) {
        arena.preview ??= this.bakeCube(arena, PREVIEW_SIZE);
        this.scene.background = arena.preview.texture;
      }
      old?.dispose();
      arena.full = this.cubeTarget(size);
      arena.fullSize = size;
      arena.tile = 0;
      return;
    }
    const perSide = Math.ceil(size / TILE);
    const face = Math.floor(arena.tile / (perSide * perSide));
    const cell = arena.tile % (perSide * perSide);
    arena.material.uniforms.uSamples!.value = LOOKS[index]!.samples;
    this.render(arena, arena.full, face, (cell % perSide) * TILE, Math.floor(cell / perSide) * TILE, TILE);
    arena.material.uniforms.uSamples!.value = 1;
    arena.tile += 1;
    if (arena.tile < this.tileCount(size)) return;
    this.queue.shift();
    if (index === this.index) this.showSky(arena);
  }
}
