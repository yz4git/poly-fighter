import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { arenaPanelPixels, createArenaPanelMap, createContactShadowMap, TPS_SURFACE_SIZE } from "../src/game/tps-arena-surface";
import { createCircularArena, TPS_ARENA_RADIUS } from "../src/game/tps-arena-factory";

test("original arena albedo is deterministic, opaque and correctly color tagged", () => {
  const a = arenaPanelPixels(64), b = arenaPanelPixels(64);
  assert.equal(a.length, 64 * 64 * 4);
  assert.deepEqual(a, b);
  const values = new Set<number>();
  for (let i = 0; i < a.length; i += 4) { assert.equal(a[i + 3], 255); values.add(a[i + 1]); }
  assert.ok(values.size > 10);
  const map = createArenaPanelMap();
  assert.equal(map.image.width, TPS_SURFACE_SIZE);
  assert.equal(map.colorSpace, THREE.SRGBColorSpace);
  assert.equal(map.generateMipmaps, true);
  map.dispose();
});

test("contact shadow mask is soft and transparent at the boundary", () => {
  const texture = createContactShadowMap();
  const { data, width, height } = texture.image;
  const alpha = (x: number, y: number) => data[(y * width + x) * 4 + 3];
  assert.ok(alpha(width / 2, height / 2) > 250);
  assert.ok(alpha(width / 4, height / 2) < alpha(width / 2, height / 2));
  assert.equal(alpha(0, 0), 0);
  texture.dispose();
});

test("arena architecture remains outside combat footprint and batches repeated props", () => {
  const { group, disposables } = createCircularArena();
  const floor = group.getObjectByName("tps-panel-floor") as THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial>;
  assert.equal(floor.geometry.parameters.radius, TPS_ARENA_RADIUS);
  assert.ok(floor.material.map);
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  for (const [name, count] of [
    ["tps-horizon-pillars", 12], ["tps-horizon-beacons", 12],
    ["tps-perimeter-housings", 32], ["tps-perimeter-lamps", 32],
    ["tps-distant-industrial-silhouette", 24], ["tps-distant-window-bands", 72],
  ] as const) {
    const mesh = group.getObjectByName(name) as THREE.InstancedMesh;
    assert.ok(mesh.isInstancedMesh);
    assert.equal(mesh.count, count);
    for (let i = 0; i < count; i++) {
      mesh.getMatrixAt(i, matrix); position.setFromMatrixPosition(matrix);
      assert.ok(Math.hypot(position.x, position.z) > TPS_ARENA_RADIUS);
    }
  }
  let textureDisposed = false;
  floor.material.map?.addEventListener("dispose", () => { textureDisposed = true; });
  disposables.forEach(value => value.dispose());
  assert.equal(textureDisposed, true);
});
