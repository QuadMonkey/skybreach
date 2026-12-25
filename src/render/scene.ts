import * as THREE from 'three';
import { BOSS, CAMERA, RENDER, WAVES_PER_ARENA, WORLD } from '../config';
import type { Game } from '../game';
import type { Quality } from '../storage';
import { PostProcessing } from './post';

const position = new THREE.Vector3();
const target = new THREE.Vector3();
const point = new THREE.Vector3();
const PLAY_POSITION = new THREE.Vector3(CAMERA.position.x, CAMERA.position.y, CAMERA.position.z);
const PLAY_TARGET = new THREE.Vector3(CAMERA.target.x, CAMERA.target.y, CAMERA.target.z);
const smooth = (value: number): number => THREE.MathUtils.smootherstep(value, 0, 1);

/** Renderer, lights and the camera's whole performance. */
export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
  readonly keyLight = new THREE.DirectionalLight();
  readonly rimLight = new THREE.DirectionalLight();
  readonly post: PostProcessing;
  reduceMotion = false;
  private quality: Quality = 'High';
  private trauma = 0;
  private sway = 0;
  private focus = 0;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.append(this.renderer.domElement);
    const { shadow } = this.keyLight;
    this.keyLight.castShadow = true;
    shadow.mapSize.setScalar(RENDER.shadowMapHigh);
    Object.assign(shadow.camera, { left: -30, right: 30, top: 34, bottom: -34, near: 1, far: 150 });
    shadow.bias = -0.0004;
    shadow.normalBias = 0.03;
    this.keyLight.target.position.z = this.rimLight.target.position.z = CAMERA.target.z;
    // Soft light from the camera's side, so nothing facing the player is ever pure black.
    const fill = new THREE.DirectionalLight('#aebfd8', 0.9);
    fill.position.set(4, 14, 30);
    this.scene.add(fill, this.keyLight, this.keyLight.target, this.rimLight, this.rimLight.target);
    this.camera.position.copy(PLAY_POSITION);
    this.camera.lookAt(PLAY_TARGET);
    this.post = new PostProcessing(this.renderer, this.scene, this.camera);
    this.resize();
  }

  resize(): void {
    const width = window.innerWidth;
    const height = Math.max(1, window.innerHeight);
    this.camera.aspect = width / height;
    const half = Math.tan(THREE.MathUtils.degToRad(CAMERA.fov) / 2);
    // Narrow windows widen the lens so the whole field stays in view.
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(half * Math.max(1, CAMERA.minimumAspect / this.camera.aspect)));
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.quality === 'High' ? Math.min(window.devicePixelRatio, RENDER.pixelRatioCap) : this.quality === 'Medium' ? 1 : 0.75);
    this.renderer.setSize(width, height);
    this.post.resize(width, height);
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    const { shadow } = this.keyLight;
    // Switching castShadow would recompile every material mid-game, on the machines least able to afford it.
    const shadows = quality !== 'Low';
    shadow.intensity = shadows ? 1 : 0;
    shadow.autoUpdate = shadows;
    const size = quality === 'High' ? RENDER.shadowMapHigh : RENDER.shadowMapMedium;
    if (shadow.mapSize.x !== size) {
      shadow.mapSize.setScalar(size);
      shadow.map?.dispose();
      shadow.map = null;
    }
    this.post.setQuality(quality);
    this.resize();
  }

  /** 0..1. Shake follows the square, so small knocks stay subtle. */
  shake(amount: number): void { this.trauma = Math.min(1, this.trauma + amount); }

  update(game: Game, dt: number, time: number): void {
    const { state, time: elapsed } = game.machine;
    const { wave } = game;
    position.copy(PLAY_POSITION);
    target.copy(PLAY_TARGET);
    // The camera leans with the ship just enough to give the field depth.
    this.sway = THREE.MathUtils.damp(this.sway, state === 'TITLE' ? 0 : wave.player.x, 3, dt);
    if (!this.reduceMotion) {
      position.x += this.sway * 0.09;
      target.x += this.sway * 0.05;
    }
    let focus = 0;
    if (state === 'TITLE') {
      const drift = this.reduceMotion ? 0 : Math.sin(time * 0.12) * 0.35;
      position.set(-3.4 + drift, 2.7, 8.4);
      target.set(-1.9, 0.75, 0);
    } else if (state === 'WAVE_INTRO' && !this.reduceMotion) {
      const t = smooth(elapsed / game.introDuration);
      if (wave.boss) {
        const settle = smooth((elapsed - 2.7) / 1.7);
        position.set(-15 + elapsed * 2.6, 12.5, 4 - elapsed * 0.8).lerp(PLAY_POSITION, settle);
        target.set(0, 0.5, WORLD.formationFrontZ - 2).lerp(PLAY_TARGET, settle);
      } else if ((wave.wave - 1) % WAVES_PER_ARENA === 0) {
        position.set(-5, 7, 13).lerp(PLAY_POSITION, t);
        target.set(0, 0, -20).lerp(PLAY_TARGET, t);
      } else {
        position.y -= (1 - t) * 5;
        position.z -= (1 - t) * 5;
      }
    } else if (state === 'PLAYER_DEATH') focus = smooth(elapsed / 0.5) * (1 - smooth((elapsed - 1.1) / 0.6));
    else if (state === 'GAME_OVER') focus = 0.5;
    this.focus = this.reduceMotion ? 0 : THREE.MathUtils.damp(this.focus, focus, 10, dt);
    if (this.focus > 0.001) {
      position.lerp(point.set(wave.player.x, 0, WORLD.playerZ), this.focus * 0.3);
      target.lerp(point.set(wave.player.x, 0, WORLD.playerZ - 4), this.focus * 0.45);
    }
    if (wave.boss?.destroyed && state === 'PLAYING' && !this.reduceMotion) {
      position.lerp(point.set(wave.boss.x, 0, wave.boss.z), Math.sin(Math.min(1, wave.boss.deathElapsed / BOSS.deathDuration) * Math.PI) * 0.22);
    }
    this.camera.position.copy(position);
    this.camera.lookAt(target);
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    const shake = this.reduceMotion ? 0 : this.trauma * this.trauma;
    if (shake > 0) {
      this.camera.position.x += Math.sin(time * 71) * shake * 0.55;
      this.camera.position.y += Math.sin(time * 83 + 2) * shake * 0.45;
      this.camera.rotateZ(Math.sin(time * 59 + 1) * shake * 0.012);
    }
  }

  /** Draws everything once behind the loading screen: shaders and textures are then ready before they first appear in play. */
  warmUp(): void {
    const restore: (() => void)[] = [];
    this.scene.traverse((object) => {
      const { visible, frustumCulled } = object;
      restore.push(() => Object.assign(object, { visible, frustumCulled }));
      object.visible = true;
      object.frustumCulled = false;
      if (object instanceof THREE.InstancedMesh) {
        const { count } = object;
        restore.push(() => { object.count = count; });
        object.count = Math.max(1, count);
      }
      const geometry = object instanceof THREE.Mesh ? object.geometry : undefined;
      if (geometry instanceof THREE.InstancedBufferGeometry) {
        const { instanceCount } = geometry;
        restore.push(() => { geometry.instanceCount = instanceCount; });
        geometry.instanceCount = Math.max(1, instanceCount);
      }
    });
    this.render(0);
    for (const undo of restore) undo();
  }

  render(dt: number): void {
    this.renderer.info.reset();
    this.post.render(dt);
  }
}
