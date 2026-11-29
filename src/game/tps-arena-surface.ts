import * as THREE from "three";

/** Original procedural textures, generated once on scene creation. No network assets. */
export const TPS_SURFACE_SIZE = 512;
export function arenaPanelPixels(size = TPS_SURFACE_SIZE): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + .5) / size * 2 - 1, v = (y + .5) / size * 2 - 1;
      const r = Math.hypot(u, v);
      const theta = (Math.atan2(v, u) + Math.PI * 2) % (Math.PI * 2);
      const lane = Math.floor(theta / (Math.PI / 6));
      const band = Math.floor(r * 5);
      const angularEdge = Math.min(theta % (Math.PI / 6), Math.PI / 6 - theta % (Math.PI / 6)) * r;
      const radialEdge = Math.min(r * 5 % 1, 1 - r * 5 % 1) / 5;
      const edge = r > .18 ? Math.min(angularEdge, radialEdge) : Math.abs(r - .18);
      const seam = edge < .0035;
      const bevel = edge >= .0035 && edge < .008;
      const noise = ((Math.imul(x + 11, 73856093) ^ Math.imul(y + 23, 19349663)) >>> 0) % 7 - 3;
      const brushed = Math.sin(x * .31 + Math.floor(y / 4) * .07) * 1.8;
      const panel = ((lane * 17 + band * 7) % 9) - 4;
      let k = 35 + panel + noise + brushed + (1 - Math.min(1, r)) * 7;
      if (seam) k = 13 + noise;
      else if (bevel) k += 16;
      // Restrained brass service markers outside the main fighting space.
      const stripe = r > .88 && r < .91 && Math.abs(Math.sin(theta * 12)) < .22;
      const index = (y * size + x) * 4;
      data[index] = stripe ? 104 : Math.round(k * .77);
      data[index + 1] = stripe ? 82 : Math.round(k);
      data[index + 2] = stripe ? 52 : Math.round(k * 1.24);
      data[index + 3] = 255;
    }
  }
  return data;
}

export function createArenaPanelMap(): THREE.DataTexture {
  const tex = new THREE.DataTexture(arenaPanelPixels(), TPS_SURFACE_SIZE, TPS_SURFACE_SIZE);
  tex.name = "tps-original-panel-albedo";
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowMap(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x + .5) / size * 2 - 1, (y + .5) / size * 2 - 1);
      const falloff = Math.max(0, 1 - r * r);
      const index = (y * size + x) * 4;
      data[index + 3] = Math.round(255 * falloff * falloff);
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.name = "tps-soft-contact-shadow";
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Batched static set dressing. All opaque vertical elements sit outside the
 * existing combat radius and shoulder-camera path. No new gameplay geometry. */
export function addArenaArchitecture(
  group: THREE.Group, disposables: Array<THREE.BufferGeometry | THREE.Material>, arenaRadius: number,
): void {
  const skirtGeometry = new THREE.CylinderGeometry(arenaRadius + .26, arenaRadius + .62, .68, 96, 1, true);
  const skirtMaterial = new THREE.MeshStandardMaterial({ color: 0x344558, metalness: .38, roughness: .58, side: THREE.DoubleSide });
  const skirt = new THREE.Mesh(skirtGeometry, skirtMaterial);
  skirt.name = "tps-platform-skirt";
  skirt.position.y = -.38;
  group.add(skirt);
  const apronGeometry = new THREE.RingGeometry(arenaRadius + .03, arenaRadius + 2.8, 96);
  const apronMaterial = new THREE.MeshStandardMaterial({ color: 0x172331, roughness: .82, metalness: .12 });
  const apron = new THREE.Mesh(apronGeometry, apronMaterial);
  apron.name = "tps-service-apron";
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -.73;
  group.add(apron);
  const housingGeometry = new THREE.BoxGeometry(.46, .18, .24);
  const housingMaterial = new THREE.MeshStandardMaterial({ color: 0x3a4a5b, metalness: .32, roughness: .56 });
  const lampGeometry = new THREE.BoxGeometry(.29, .026, .10);
  const lampMaterial = new THREE.MeshBasicMaterial({ color: 0x91d7ee });
  const housings = new THREE.InstancedMesh(housingGeometry, housingMaterial, 32);
  const lamps = new THREE.InstancedMesh(lampGeometry, lampMaterial, 32);
  housings.name = "tps-perimeter-housings";
  lamps.name = "tps-perimeter-lamps";
  const object = new THREE.Object3D();
  for (let i = 0; i < 32; i++) {
    const angle = i * Math.PI / 16, r = arenaRadius + .23;
    object.position.set(Math.cos(angle) * r, -.13, Math.sin(angle) * r);
    object.rotation.set(0, Math.PI / 2 - angle, 0);
    object.updateMatrix(); housings.setMatrixAt(i, object.matrix);
    object.position.y = -.025;
    object.updateMatrix(); lamps.setMatrixAt(i, object.matrix);
  }
  housings.instanceMatrix.needsUpdate = true; lamps.instanceMatrix.needsUpdate = true;
  group.add(housings, lamps);
  const towerGeometry = new THREE.BoxGeometry(1, 1, 1);
  const towerMaterial = new THREE.MeshStandardMaterial({ color: 0x172839, roughness: .88, metalness: .1 });
  const windowsGeometry = new THREE.BoxGeometry(1, 1, 1);
  const windowsMaterial = new THREE.MeshBasicMaterial({ color: 0x456579 });
  const towers = new THREE.InstancedMesh(towerGeometry, towerMaterial, 24);
  const windows = new THREE.InstancedMesh(windowsGeometry, windowsMaterial, 72);
  towers.name = "tps-distant-industrial-silhouette";
  windows.name = "tps-distant-window-bands";
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12 + .09;
    const r = arenaRadius + 11 + (i % 4) * 1.9;
    const h = 3.5 + (i * 7 % 11) * .58;
    const width = 1.1 + (i % 3) * .42;
    object.rotation.set(0, -a, 0);
    object.position.set(Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r);
    object.scale.set(width, h, 1.2); object.updateMatrix(); towers.setMatrixAt(i, object.matrix);
    for (let j = 0; j < 3; j++) {
      object.position.set(Math.cos(a) * (r - .015), h * (.25 + j * .22) - 1, Math.sin(a) * (r - .015));
      object.scale.set(width + .025, .045, 1.225); object.updateMatrix();
      windows.setMatrixAt(i * 3 + j, object.matrix);
    }
  }
  towers.instanceMatrix.needsUpdate = true; windows.instanceMatrix.needsUpdate = true;
  group.add(towers, windows);
  // InstancedMesh owns instance buffers separately from its shared geometry.
  towerGeometry.addEventListener("dispose", () => { towers.dispose(); windows.dispose(); housings.dispose(); lamps.dispose(); });
  disposables.push(skirtGeometry, skirtMaterial, apronGeometry, apronMaterial,
    housingGeometry, housingMaterial, lampGeometry, lampMaterial, towerGeometry,
    towerMaterial, windowsGeometry, windowsMaterial);
}
