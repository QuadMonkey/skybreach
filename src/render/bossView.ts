import * as THREE from 'three';
import { BOSS, ENEMY, WORLD } from '../config';
import type { BossSim } from '../sim/boss';
import type { BossId } from '../sim/events';
import { entityMaterial, type Model, type Models } from './assets';

type EntityMaterial = ReturnType<typeof entityMaterial>;

interface Built { root: THREE.Group; hull: EntityMaterial; weak: EntityMaterial[]; nodes: Record<string, THREE.Mesh>; meshes: { mesh: THREE.Mesh; high: THREE.BufferGeometry; low: THREE.BufferGeometry }[] }

function build(model: Model): Built {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const hull = entityMaterial(model.material, false);
  const weak: EntityMaterial[] = [];
  const nodes: Built['nodes'] = {};
  const meshes: Built['meshes'] = [];
  for (const [name, part] of Object.entries(model.parts)) {
    const index = name.startsWith('Weak') ? Number(name.slice(4)) - 1 : -1;
    const material = index >= 0 ? (weak[index] = entityMaterial(model.material, false)) : hull;
    const mesh = new THREE.Mesh(part.geometry, material);
    mesh.position.copy(part.position);
    mesh.castShadow = mesh.receiveShadow = true;
    nodes[name] = mesh;
    meshes.push({ mesh, high: part.geometry, low: part.low });
    root.add(mesh);
  }
  return { root, hull, weak, nodes, meshes };
}

export class BossView {
  readonly group = new THREE.Group();
  private readonly bosses = {} as Record<BossId, Built>;

  constructor(models: Models) {
    for (const id of ['carrier', 'eye', 'scorcher', 'stormbringer', 'overlord'] as const) {
      this.bosses[id] = build(models[id]!);
      this.bosses[id].root.visible = false;
      this.group.add(this.bosses[id].root);
    }
  }

  setLow(low: boolean): void { for (const boss of Object.values(this.bosses)) for (const item of boss.meshes) item.mesh.geometry = low ? item.low : item.high; }

  update(boss: BossSim | undefined, time: number, arrival: number): void {
    for (const [id, built] of Object.entries(this.bosses)) built.root.visible = boss?.design.id === id && !boss.finished;
    if (!boss || boss.finished) return;
    const { root, hull, weak, nodes } = this.bosses[boss.design.id];
    const away = (1 - arrival) ** 3;
    const dying = boss.destroyed ? boss.deathElapsed / BOSS.deathDuration : 0;
    root.position.set(boss.x + (dying > 0 ? Math.sin(time * 47) * 0.15 : 0), WORLD.planeY + away * 9 - dying ** 2 * 5, boss.z - away * 150);
    root.rotation.set(away * 0.25 + dying * 0.35, 0, Math.sin(boss.elapsed * 0.75 + 1) * 0.04 + dying * 0.4);
    const progress = boss.progress;
    hull.state.set(0, 0, Math.max(progress * 0.55, dying), 0.9 + Math.sin(time * 2.4) * 0.25 + (boss.beamWarning > 0 ? 2.5 : 0));
    weak.forEach((material, index) => {
      const exposed = boss.exposed === index;
      const spent = !boss.design.phases.slice(boss.phase).some((phase) => phase.weak === index);
      material.state.set(exposed && boss.flash > 0 ? 0.55 * boss.flash / ENEMY.flashDuration : 0, 0, spent ? 1 : 0, spent ? 0.05 : exposed ? 2.4 + Math.sin(time * 6) * 0.9 : 0.04);
      const node = nodes[`Weak${index + 1}`]!;
      if (boss.design.id === 'overlord') node.position.set(boss.weakX(index) - boss.x, node.position.y, boss.weakZ(index) - boss.z);
      node.scale.setScalar(exposed ? 1.12 + Math.sin(time * 6) * 0.05 : 1);
    });
    if (nodes.ClawL) nodes.ClawL.position.set(boss.weakX(0) - boss.x, nodes.ClawL.position.y, boss.weakZ(0) - boss.z);
    if (nodes.ClawR) nodes.ClawR.position.set(boss.weakX(1) - boss.x, nodes.ClawR.position.y, boss.weakZ(1) - boss.z);
    if (nodes.Ring) nodes.Ring.rotation.y = boss.ringAngle;
  }
}
