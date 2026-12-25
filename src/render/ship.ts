import * as THREE from 'three';
import { PLAYER, WORLD, type ShipId } from '../config';
import type { PlayerSim } from '../sim/player';
import { entityMaterial, type Models } from './assets';

/** The player's ship: selected hull, recoiling cannon, banking and dash roll. */
export class ShipView {
  readonly group = new THREE.Group();
  private readonly hulls = {} as Record<ShipId, { root: THREE.Group; cannon: THREE.Mesh; cannonZ: number; material: ReturnType<typeof entityMaterial> }>;
  private readonly meshes: { mesh: THREE.Mesh; high: THREE.BufferGeometry; low: THREE.BufferGeometry }[] = [];
  private bank = 0;
  private roll = 0;

  constructor(models: Models) {
    this.group.rotation.order = 'YXZ';
    for (const id of ['warden', 'kestrel', 'anvil'] as const) {
      const material = entityMaterial(models[id]!.material, false);
      const root = new THREE.Group();
      for (const [name, part] of Object.entries(models[id]!.parts)) {
        const mesh = new THREE.Mesh(part.geometry, material);
        mesh.name = name;
        mesh.position.copy(part.position);
        mesh.castShadow = mesh.receiveShadow = true;
        this.meshes.push({ mesh, high: part.geometry, low: part.low });
        root.add(mesh);
      }
      const cannon = root.getObjectByName('Cannon') as THREE.Mesh;
      this.hulls[id] = { root, cannon, cannonZ: cannon.position.z, material };
      this.group.add(root);
    }
  }

  setLow(low: boolean): void { for (const item of this.meshes) item.mesh.geometry = low ? item.low : item.high; }

  show(ship: ShipId): void { for (const [id, hull] of Object.entries(this.hulls)) hull.root.visible = id === ship; }

  update(player: PlayerSim, alpha: number, time: number, dt: number, blink: boolean): void {
    this.show(player.ship);
    const hull = this.hulls[player.ship];
    this.bank = THREE.MathUtils.damp(this.bank, -player.vx / player.stats.maxSpeed * 0.42, 14, dt);
    this.roll = player.dashing ? (1 - player.dashTime / PLAYER.dashDuration) * Math.PI * 2 * -player.dashDirection : 0;
    this.group.position.set(THREE.MathUtils.lerp(player.previousX, player.x, alpha), WORLD.planeY + Math.sin(time * 1.6) * 0.05, WORLD.playerZ);
    this.group.rotation.set(0, this.bank * 0.25, THREE.MathUtils.clamp(this.bank, -0.6, 0.6) + this.roll);
    const recoil = player.recoil / PLAYER.recoilDuration;
    hull.cannon.position.z = hull.cannonZ + recoil * 0.28;
    // Shield down and one life left both read on the hull itself.
    const protectedFlash = blink && !player.dashing && player.invulnerability > 0 && player.shield && Math.floor(time * 12) % 2 === 0;
    hull.material.state.set(!player.shield && player.invulnerability > PLAYER.shieldGrace - 0.08 ? 0.8 : protectedFlash ? 0.35 : 0, 0, player.lives <= 1 ? 0.45 : player.shield ? 0 : 0.2, 1 + recoil * 0.8 + (player.overdriveActive ? 1.2 : 0) + player.charge);
    this.group.visible = true;
  }

  /** Free pose for the title and hangar. */
  pose(ship: ShipId, position: THREE.Vector3, yaw: number): void {
    this.show(ship);
    this.group.visible = true;
    this.group.position.copy(position);
    this.group.rotation.set(0, yaw, 0);
    this.hulls[ship].material.state.set(0, 0, 0, 1);
  }
}
