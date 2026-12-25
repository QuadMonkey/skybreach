export interface CircleHitbox {
  shape: 'circle';
  x: number;
  z: number;
  radius: number;
}

export interface CapsuleHitbox {
  shape: 'capsule';
  x: number;
  z: number;
  radius: number;
  length: number;
}

export interface BoxHitbox {
  shape: 'box';
  x: number;
  z: number;
  width: number;
  depth: number;
}

export type Hitbox = CircleHitbox | CapsuleHitbox | BoxHitbox;

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function segmentCircleTime(
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  centerX: number,
  centerZ: number,
  radius: number,
): number | undefined {
  const dx = endX - startX;
  const dz = endZ - startZ;
  const fx = startX - centerX;
  const fz = startZ - centerZ;
  const a = dx * dx + dz * dz;
  if (a === 0) return fx * fx + fz * fz <= radius * radius ? 0 : undefined;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - radius * radius;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return undefined;
  const root = Math.sqrt(discriminant);
  const first = (-b - root) / (2 * a);
  const second = (-b + root) / (2 * a);
  if (first >= 0 && first <= 1) return first;
  if (second >= 0 && second <= 1) return second;
  return c <= 0 ? 0 : undefined;
}

function pointSegmentDistanceSquared(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared === 0 ? 0 : clamp01(((px - ax) * dx + (pz - az) * dz) / lengthSquared);
  const x = ax + dx * t - px;
  const z = az + dz * t - pz;
  return x * x + z * z;
}

export function segmentSegmentDistanceSquared(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): number {
  const ux = bx - ax;
  const uz = bz - az;
  const vx = dx - cx;
  const vz = dz - cz;
  const wx = ax - cx;
  const wz = az - cz;
  const a = ux * ux + uz * uz;
  const b = ux * vx + uz * vz;
  const c = vx * vx + vz * vz;
  const d = ux * wx + uz * wz;
  const e = vx * wx + vz * wz;
  const denominator = a * c - b * b;
  let s = denominator === 0 ? 0 : clamp01((b * e - c * d) / denominator);
  let t = c === 0 ? 0 : clamp01((a * e - b * d) / denominator);
  if (c !== 0) t = clamp01((b * s + e) / c);
  if (a !== 0) s = clamp01((b * t - d) / a);
  const px = ax + ux * s;
  const pz = az + uz * s;
  const qx = cx + vx * t;
  const qz = cz + vz * t;
  return (px - qx) ** 2 + (pz - qz) ** 2;
}

export function segmentBoxTime(
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  centerX: number,
  centerZ: number,
  width: number,
  depth: number,
  padding = 0,
): number | undefined {
  const dx = endX - startX;
  const dz = endZ - startZ;
  let minimum = 0;
  let maximum = 1;
  const minX = centerX - width / 2 - padding;
  const maxX = centerX + width / 2 + padding;
  const minZ = centerZ - depth / 2 - padding;
  const maxZ = centerZ + depth / 2 + padding;
  if (Math.abs(dx) < Number.EPSILON) {
    if (startX < minX || startX > maxX) return undefined;
  } else {
    const first = (minX - startX) / dx;
    const second = (maxX - startX) / dx;
    minimum = Math.max(minimum, Math.min(first, second));
    maximum = Math.min(maximum, Math.max(first, second));
    if (minimum > maximum) return undefined;
  }
  if (Math.abs(dz) < Number.EPSILON) {
    if (startZ < minZ || startZ > maxZ) return undefined;
  } else {
    const first = (minZ - startZ) / dz;
    const second = (maxZ - startZ) / dz;
    minimum = Math.max(minimum, Math.min(first, second));
    maximum = Math.min(maximum, Math.max(first, second));
    if (minimum > maximum) return undefined;
  }
  return minimum >= 0 && minimum <= 1 ? minimum : undefined;
}

export function sweptHitTime(
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  projectileRadius: number,
  projectileLength: number,
  hitbox: Hitbox,
): number | undefined {
  const dx = endX - startX;
  const dz = endZ - startZ;
  const magnitude = Math.hypot(dx, dz);
  const extension = magnitude === 0 ? 0 : projectileLength / 2;
  const unitX = magnitude === 0 ? 0 : dx / magnitude;
  const unitZ = magnitude === 0 ? 0 : dz / magnitude;
  const ax = startX - unitX * extension;
  const az = startZ - unitZ * extension;
  const bx = endX + unitX * extension;
  const bz = endZ + unitZ * extension;
  if (hitbox.shape === 'circle') {
    return segmentCircleTime(ax, az, bx, bz, hitbox.x, hitbox.z, hitbox.radius + projectileRadius);
  }
  if (hitbox.shape === 'box') {
    return segmentBoxTime(ax, az, bx, bz, hitbox.x, hitbox.z, hitbox.width, hitbox.depth, projectileRadius);
  }
  const halfLength = hitbox.length / 2;
  const radius = hitbox.radius + projectileRadius;
  const distance = segmentSegmentDistanceSquared(
    ax, az, bx, bz,
    hitbox.x, hitbox.z - halfLength,
    hitbox.x, hitbox.z + halfLength,
  );
  if (distance > radius * radius) return undefined;
  return segmentCircleTime(ax, az, bx, bz, hitbox.x, hitbox.z, halfLength + radius) ?? 0;
}

export function circleOverlapsBox(
  x: number,
  z: number,
  radius: number,
  boxX: number,
  boxZ: number,
  width: number,
  depth: number,
): boolean {
  const nearestX = Math.max(boxX - width / 2, Math.min(x, boxX + width / 2));
  const nearestZ = Math.max(boxZ - depth / 2, Math.min(z, boxZ + depth / 2));
  return (x - nearestX) ** 2 + (z - nearestZ) ** 2 <= radius * radius;
}

export { pointSegmentDistanceSquared };
