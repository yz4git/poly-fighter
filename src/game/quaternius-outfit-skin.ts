import * as THREE from "three";
import { smoothSeraFaceNormals } from "./sera-face-normals";
import { attachSeraFittedFringe } from "./sera-fitted-fringe";
import { installSeraReferenceSurface } from "./sera-reference-surface";
import { seraReferenceRegion, seraReferenceChestZ, seraReferenceJawX, attachSeraReferenceGarment, SERA_REFERENCE_VERSION } from "./sera-turnaround-reference";
import { fighterVisualIdentity } from "./character-visual-identity";
import { garmentCoordinate, garmentMask, tailoredGarmentPosition, installTailoredGarmentMaterial, type GarmentBounds } from "./character-tailored-outfit";
import { refineRigidHeadGeometry } from "./character-head-topology";
import { scalpCoverage, profilePosition, profileNormal, type HeadBounds } from "./character-head-profile";
import type { FighterDefinition } from "./types";
import type { FighterVisual } from "./visual";

/**
 * Outfit strategy for the production Quaternius UBC skin.
 *
 * The base character already owns a proven SkinnedMesh and 65-joint UAL-compatible
 * rig. Rebinding a second full costume mesh at runtime would duplicate skinning
 * work and invite rest-pose mismatch. Instead, use the existing vertex weights as
 * semantic body regions: face/neck remain skin while torso, arms and legs receive
 * garment vertex colours. The upper Head-weighted scalp is tinted with the fighter
 * hair colour so gaps between authored hair pieces never expose skin-coloured hair.
 * Authored hair/eye materials still opt out per material group, so a multi-material
 * body mesh can be dressed without repainting those authored details.
 */
export const QUATERNIUS_OUTFIT_SKIN_ID = "QUATERNIUS_OUTFIT_SKIN_V3_SCALP_HAIR_VERTEX_COLOR";

type OutfitTone = "SKIN" | "LIGHT" | "PRIMARY" | "DARK";

interface OutfitPalette {
  skin: THREE.Color;
  hair: THREE.Color;
  light: THREE.Color;
  primary: THREE.Color;
  dark: THREE.Color;
}

function normalizedBoneName(rawName: string): string {
  return rawName.trim().toLowerCase();
}

export function quaterniusOutfitToneForBoneName(
  rawName: string,
  archetype: FighterDefinition["archetype"],
): OutfitTone {
  const name = normalizedBoneName(rawName);

  if (name === "head" || name.startsWith("neck")) return "SKIN";
  if (name.startsWith("spine_03") || name.startsWith("clavicle")) return "LIGHT";

  if (archetype === "POWER") {
    if (name.startsWith("spine_02") || name.startsWith("upperarm")) return "PRIMARY";
    if (
      name.startsWith("spine_01")
      || name === "pelvis"
      || name.startsWith("lowerarm")
      || name.startsWith("hand")
      || name.startsWith("thumb")
      || name.startsWith("index")
      || name.startsWith("middle")
      || name.startsWith("ring")
      || name.startsWith("pinky")
      || name.startsWith("thigh")
      || name.startsWith("calf")
      || name.startsWith("foot")
      || name.startsWith("ball")
      || name === "root"
    ) return "DARK";
    return "PRIMARY";
  }

  if (name.startsWith("spine_02")) return "DARK";
  if (name.startsWith("spine_01") || name === "pelvis" || name.startsWith("upperarm")) return "PRIMARY";
  if (name.startsWith("lowerarm") || name.startsWith("calf")) return "LIGHT";
  if (
    name.startsWith("hand")
    || name.startsWith("thumb")
    || name.startsWith("index")
    || name.startsWith("middle")
    || name.startsWith("ring")
    || name.startsWith("pinky")
    || name.startsWith("thigh")
    || name === "root"
  ) return "DARK";
  if (name.startsWith("foot") || name.startsWith("ball")) return "PRIMARY";
  return "DARK";
}

/**
 * UBC has no separate scalp bone: the face and scalp are both weighted to Head.
 * Use the upper portion of the Head-weighted vertex range as an under-hair region.
 * POWER keeps a slightly higher hairline; SPEED gets a little more crown coverage
 * to sit cleanly under SERA's fringe and ponytail.
 */
export function quaterniusShouldTintScalp(
  headWeight: number,
  normalizedHeadHeight: number,
  archetype: FighterDefinition["archetype"],
): boolean {
  if (headWeight < 0.45) return false;
  const hairline = archetype === "POWER" ? 0.68 : 0.66;
  return normalizedHeadHeight >= hairline;
}

/** Sculpt only the outer lower face, leaving eyes, central lips and the neck
 * transition untouched. Existing mesh indices and skin weights stay intact. */
export function sculptHeadLateralX(x: number, center: number, halfWidth: number, height01: number, headWeight: number, archetype: FighterDefinition["archetype"]): number {
  if (!(halfWidth > 1e-5) || headWeight < .65) return x;
  const lateral = THREE.MathUtils.smoothstep(Math.abs(x - center) / halfWidth, .35, .82);
  const jaw = THREE.MathUtils.smoothstep(height01, .10, .24) *
    (1 - THREE.MathUtils.smoothstep(height01, .40, .55));
  const influence = THREE.MathUtils.smoothstep(headWeight, .65, .95);
  return x + (x - center) * lateral * jaw * influence * (archetype === "POWER" ? .055 : -.095);
}

/** Color the deforming surface itself. The central insert and side panels
 * follow the original weights, with no separate chest or abdomen geometry. */
export function conformingTorsoMix(lateral01: number, torsoWeight: number, upperWeight: number) {
  const coverage = THREE.MathUtils.smoothstep(torsoWeight, .35, .85);
  const upper = THREE.MathUtils.clamp(upperWeight / Math.max(torsoWeight, .001), 0, 1);
  const side = THREE.MathUtils.smoothstep(Math.abs(lateral01), .24, .57);
  const trim = THREE.MathUtils.smoothstep(Math.abs(lateral01), .30, .39) *
    (1 - THREE.MathUtils.smoothstep(Math.abs(lateral01), .43, .52));
  return { coverage, upper, side, trim };
}

function outfitPalette(definition: FighterDefinition): OutfitPalette {
  const primary = new THREE.Color(definition.colors.primary);
  const secondary = new THREE.Color(definition.colors.secondary);
  if (definition.archetype === "POWER") {
    return {
      skin: new THREE.Color(definition.colors.skin),
      hair: new THREE.Color(definition.colors.hair),
      light: new THREE.Color(0xf0f1ef).lerp(primary, 0.10),
      primary: primary.clone().offsetHSL(0, 0.025, 0.01),
      dark: secondary.clone().lerp(new THREE.Color(0x20242d), 0.20),
    };
  }
  return {
    skin: new THREE.Color(definition.colors.skin),
    hair: new THREE.Color(definition.colors.hair),
    light: new THREE.Color(0xf1f7fb).lerp(primary, 0.13),
    primary: primary.clone().offsetHSL(0, 0.02, 0.015),
    dark: secondary.clone().lerp(new THREE.Color(0x1c2430), 0.22),
  };
}

function colorForTone(palette: OutfitPalette, tone: OutfitTone): THREE.Color {
  switch (tone) {
    case "SKIN": return palette.skin;
    case "LIGHT": return palette.light;
    case "PRIMARY": return palette.primary;
    case "DARK": return palette.dark;
  }
}

function skinIndexAt(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, vertex: number, slot: number): number {
  if (slot === 0) return Math.round(attribute.getX(vertex));
  if (slot === 1) return Math.round(attribute.getY(vertex));
  if (slot === 2) return Math.round(attribute.getZ(vertex));
  return Math.round(attribute.getW(vertex));
}

function skinWeightAt(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, vertex: number, slot: number): number {
  if (slot === 0) return attribute.getX(vertex);
  if (slot === 1) return attribute.getY(vertex);
  if (slot === 2) return attribute.getZ(vertex);
  return attribute.getW(vertex);
}

function headWeightAt(
  mesh: THREE.SkinnedMesh,
  skinIndex: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  skinWeight: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  vertex: number,
): number {
  let total = 0;
  for (let slot = 0; slot < 4; slot += 1) {
    const weight = Math.max(0, skinWeightAt(skinWeight, vertex, slot));
    if (weight <= 1e-5) continue;
    const boneIndex = skinIndexAt(skinIndex, vertex, slot);
    const boneName = normalizedBoneName(mesh.skeleton.bones[boneIndex]?.name ?? "");
    if (boneName === "head" || boneName.startsWith("head_")) total += weight;
  }
  return total;
}

function authoredMaterialTag(mesh: THREE.Mesh, material: THREE.Material): string {
  return `${mesh.name} ${material.name}`.toLowerCase();
}

function shouldKeepAuthoredMaterial(mesh: THREE.Mesh, material: THREE.Material): boolean {
  const tag = authoredMaterialTag(mesh, material);
  return tag.includes("hair")
    || tag.includes("eye")
    || tag.includes("iris")
    || tag.includes("brow")
    || tag.includes("lash")
    || tag.includes("teeth")
    || tag.includes("mouth");
}

function prepareOutfitMaterial(mesh: THREE.Mesh, material: THREE.Material): boolean {
  if (shouldKeepAuthoredMaterial(mesh, material)) return false;
  if (!(material instanceof THREE.MeshStandardMaterial)) return false;
  material.vertexColors = true;
  material.color.set(0xffffff);
  // Use original GLTF vertex normals for skin and flexible garments.
  // Rigid accessories retain the deliberately faceted shading.
  material.flatShading = false;
  material.roughness = 0.72;
  material.metalness = 0.035;
  material.envMapIntensity = 1.10;
  material.dithering = true;
  material.needsUpdate = true;
  return true;
}

/** SkeletonUtils clones bones but shares geometry. Never repaint the cached
 * source or another fighter using the same body type. */
export function setInstanceOutfitColors(mesh: THREE.Mesh, colors: Float32Array): void {
  if (colors.length !== mesh.geometry.getAttribute("position").count * 3) {
    throw new Error("Outfit color count does not match geometry");
  }
  if (!mesh.userData.instanceOutfitGeometry) {
    mesh.geometry = mesh.geometry.clone();
    mesh.userData.instanceOutfitGeometry = true;
  }
  mesh.geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

function applyWeightedOutfitColors(
  mesh: THREE.SkinnedMesh,
  definition: FighterDefinition,
): { vertices: number; skinVertices: number; hairVertices: number; clothingVertices: number; outfitMaterials: number } | null {
  let geometry = mesh.geometry;
  let position = geometry.getAttribute("position");
  let skinIndex = geometry.getAttribute("skinIndex");
  let skinWeight = geometry.getAttribute("skinWeight");
  if (!position || !skinIndex || !skinWeight || position.count === 0) return null;

  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const outfitMaterials = materials.reduce(
    (count, material) => count + (prepareOutfitMaterial(mesh, material) ? 1 : 0),
    0,
  );
  if (outfitMaterials === 0) return null;

  // Refine before evaluating scalp/face fields, so new vertices sample
  // the same continuous shape and pigment rather than interpolating a
  // finished coarse mesh. Only edges rigidly assigned to the same Head
  // bone are eligible; the neck and every body joint remain untouched.
  if (!mesh.userData.instanceOutfitGeometry) {
    const headBone = mesh.skeleton.bones.findIndex(bone => normalizedBoneName(bone.name) === "head");
    if (headBone >= 0) {
      const refined = refineRigidHeadGeometry(geometry, vertex => {
        let head = 0, other = 0;
        for (let slot = 0; slot < 4; slot++) {
          const w = Math.max(0, skinWeightAt(skinWeight, vertex, slot));
          if (skinIndexAt(skinIndex, vertex, slot) === headBone) head += w;
          else other += w;
        }
        return head >= .99999 && other <= 1e-6;
      });
      if (refined) {
        mesh.geometry = geometry = refined;
        mesh.userData.instanceOutfitGeometry = true;
        mesh.userData.headRefinement = refined.userData.headRefinement;
        position = geometry.getAttribute("position");
        skinIndex = geometry.getAttribute("skinIndex");
        skinWeight = geometry.getAttribute("skinWeight");
      }
    }
  }

  const palette = outfitPalette(definition);
  const isReferenceSera=fighterVisualIdentity(definition).id==="SERA";
  const referenceBlue=new THREE.Color(0x193cb7),referenceDark=new THREE.Color(0x202127);
  const colors = new Float32Array(position.count * 3);
  const headWeights = new Float32Array(position.count);
  const torsoWeights = new Float32Array(position.count);
  const upperWeights = new Float32Array(position.count);
  const blended = new THREE.Color();
  let headMinY = Number.POSITIVE_INFINITY;
  let headMaxY = Number.NEGATIVE_INFINITY;
  let headMinX = Infinity, headMaxX = -Infinity;
  let headMinZ = Infinity, headMaxZ = -Infinity;
  let torsoMinX = Infinity, torsoMaxX = -Infinity;
  let torsoMinY = Infinity, torsoMaxY = -Infinity, torsoMinZ = Infinity, torsoMaxZ = -Infinity;
  let bodyMinY = Infinity, bodyMaxY = -Infinity;

  for (let vertex = 0; vertex < position.count; vertex += 1) {
    const weight = headWeightAt(mesh, skinIndex, skinWeight, vertex);
    headWeights[vertex] = weight;
    let torso = 0, upper = 0;
    for (let slot = 0; slot < 4; slot++) {
      const w = Math.max(0, skinWeightAt(skinWeight, vertex, slot));
      const bone = normalizedBoneName(mesh.skeleton.bones[skinIndexAt(skinIndex, vertex, slot)]?.name ?? "");
      if (/^spine_0[123]|^clavicle/.test(bone)) torso += w;
      if (/^spine_03|^clavicle/.test(bone)) upper += w;
    }
    torsoWeights[vertex] = torso;
    upperWeights[vertex] = upper;
    const x = position.getX(vertex), y = position.getY(vertex);
    const z = position.getZ(vertex);
    bodyMinY = Math.min(bodyMinY,y); bodyMaxY = Math.max(bodyMaxY,y);
    if (torso >= .60) {
      torsoMinX = Math.min(torsoMinX,x); torsoMaxX = Math.max(torsoMaxX,x);
      torsoMinY = Math.min(torsoMinY,y); torsoMaxY = Math.max(torsoMaxY,y);
      torsoMinZ = Math.min(torsoMinZ,z); torsoMaxZ = Math.max(torsoMaxZ,z);
    }
    if (weight < .65) continue;
    headMinX = Math.min(headMinX, x); headMaxX = Math.max(headMaxX, x);
    headMinZ = Math.min(headMinZ, position.getZ(vertex)); headMaxZ = Math.max(headMaxZ, position.getZ(vertex));
    headMinY = Math.min(headMinY, y);
    headMaxY = Math.max(headMaxY, y);
  }
  const headRange = Number.isFinite(headMinY) && Number.isFinite(headMaxY)
    ? Math.max(1e-5, headMaxY - headMinY)
    : 0;

  const headCenterX = (headMinX + headMaxX) / 2;
  const headHalfWidth = (headMaxX - headMinX) / 2;
  const headBounds: HeadBounds = { minY: headMinY, maxY: headMaxY, centerX: headCenterX, halfWidth: headHalfWidth, minZ: headMinZ, maxZ: headMaxZ };
  const headDepth = headMaxZ - headMinZ;
  const torsoCenterX = (torsoMinX + torsoMaxX) / 2;
  const torsoHalfWidth = (torsoMaxX - torsoMinX) / 2;
  const garmentBounds: GarmentBounds = {
    centerX: torsoCenterX, halfWidth: torsoHalfWidth, minY: torsoMinY, maxY: torsoMaxY,
    centerZ: (torsoMinZ+torsoMaxZ)/2, halfDepth: (torsoMaxZ-torsoMinZ)/2, height: bodyMaxY-bodyMinY,
  };
  const tailored = Object.values(garmentBounds).every(Number.isFinite) &&
    garmentBounds.halfWidth > .001 && garmentBounds.halfDepth > .001 &&
    garmentBounds.maxY-garmentBounds.minY > .001 && garmentBounds.height > .001;
  const referenceRest=isReferenceSera?new Float32Array(position.count*3):null;
  const referenceRegions=isReferenceSera?new Float32Array(position.count*4):null;
  const outfitCoords = new Float32Array(position.count*3);
  const outfitMasks = new Float32Array(position.count*2);
  const rest = new THREE.Vector3(), coord = new THREE.Vector3();
  const garment = new THREE.Color(), outer = new THREE.Color(), inner = new THREE.Color();
  let skinVertices = 0;
  let hairVertices = 0;
  let clothingVertices = 0;

  for (let vertex = 0; vertex < position.count; vertex += 1) {
    blended.setRGB(0, 0, 0);
    let totalWeight = 0;
    let skinWeightTotal = 0;
    let armWeight=0,thighWeight=0,pelvisWeight=0,calfWeight=0,footWeight=0,neckWeight=0;
    for (let slot = 0; slot < 4; slot += 1) {
      const weight = Math.max(0, skinWeightAt(skinWeight, vertex, slot));
      if (weight <= 1e-5) continue;
      const boneIndex = skinIndexAt(skinIndex, vertex, slot);
      const boneName = mesh.skeleton.bones[boneIndex]?.name ?? "root";
      if(isReferenceSera){
        const name=normalizedBoneName(boneName);
        if(/^(upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)/.test(name))armWeight+=weight;
        if(name.startsWith("thigh"))thighWeight+=weight;
        if(name==="pelvis")pelvisWeight+=weight;
        if(name.startsWith("neck"))neckWeight+=weight;
        if(name.startsWith("calf"))calfWeight+=weight;
        if(/^(foot|ball)/.test(name))footWeight+=weight;
      }
      const tone = quaterniusOutfitToneForBoneName(boneName, definition.archetype);
      const toneColor = colorForTone(palette, tone);
      blended.r += toneColor.r * weight;
      blended.g += toneColor.g * weight;
      blended.b += toneColor.b * weight;
      totalWeight += weight;
      if (tone === "SKIN") skinWeightTotal += weight;
    }
    if (totalWeight > 1e-5) {
      blended.r /= totalWeight;
      blended.g /= totalWeight;
      blended.b /= totalWeight;
    } else {
      blended.copy(palette.dark);
    }

    const normalizedHeadHeight = headRange > 0
      ? THREE.MathUtils.clamp((position.getY(vertex) - headMinY) / headRange, 0, 1)
      : 0;
    const hairMix = headRange > 0 && headHalfWidth > 1e-5 && headDepth > 1e-5
      ? scalpCoverage((position.getX(vertex) - headCenterX) / headHalfWidth,
          normalizedHeadHeight, (position.getZ(vertex) - headMinZ) / headDepth,
          headWeights[vertex], definition.archetype) : 0;
    const scalpHair = hairMix >= .5;
    if (hairMix > 0) blended.lerp(palette.hair, hairMix);
    else if (torsoHalfWidth > 1e-5 && skinWeightTotal < .35) {
      const mix = conformingTorsoMix((position.getX(vertex) - torsoCenterX) / torsoHalfWidth, torsoWeights[vertex], upperWeights[vertex]);
      const power = definition.archetype === "POWER";
      outer.copy(palette.primary).lerp(palette.light, mix.upper * (power ? .30 : .86));
      inner.copy(palette.dark).lerp(palette.primary, mix.upper * (power ? .38 : .55));
      garment.copy(inner).lerp(outer, mix.side);
      garment.lerp(palette.light, mix.trim * (power ? .22 : .32));
      blended.lerp(garment, mix.coverage);
    }

    if(referenceRest&&referenceRegions){
      referenceRest.set([position.getX(vertex),position.getY(vertex),position.getZ(vertex)],vertex*3);
      referenceRegions.set([headWeights[vertex]+neckWeight,armWeight,torsoWeights[vertex]+pelvisWeight,thighWeight],vertex*4);
    }
    if(isReferenceSera&&hairMix===0){
      const region=seraReferenceRegion(position.getX(vertex),position.getY(vertex),position.getZ(vertex),
        headWeights[vertex],armWeight,thighWeight,torsoWeights[vertex]+pelvisWeight,calfWeight,footWeight);
      blended.lerp(referenceDark,region.dark).lerp(referenceBlue,region.blue).lerp(palette.skin,region.skin);
      skinWeightTotal=Math.max(skinWeightTotal,region.skin);
    }
    if (tailored) {
      rest.fromBufferAttribute(position,vertex);
      garmentCoordinate(rest,garmentBounds,coord);
      coord.toArray(outfitCoords,vertex*3);
      outfitMasks[vertex*2] = garmentMask(torsoWeights[vertex],skinWeightTotal);
      outfitMasks[vertex*2+1] = 1-THREE.MathUtils.smoothstep(skinWeightTotal,.08,.36);
    }
    const offset = vertex * 3;
    colors[offset] = blended.r;
    colors[offset + 1] = blended.g;
    colors[offset + 2] = blended.b;
    if (scalpHair) hairVertices += 1;
    else if (skinWeightTotal >= 0.5) skinVertices += 1;
    else clothingVertices += 1;
  }

  setInstanceOutfitColors(mesh, colors);
  if(referenceRest&&referenceRegions){
    mesh.geometry.setAttribute("pfSeraRest",new THREE.BufferAttribute(referenceRest,3));
    mesh.geometry.setAttribute("pfSeraRegion",new THREE.BufferAttribute(referenceRegions,4));
    for(const material of materials){
      if(material instanceof THREE.MeshStandardMaterial&&!shouldKeepAuthoredMaterial(mesh,material)){
        installSeraReferenceSurface(material,palette.skin);
        material.flatShading=false;
      }
    }
  }
  if (tailored) {
    mesh.geometry.setAttribute("pfOutfitCoord",new THREE.BufferAttribute(outfitCoords,3));
    mesh.geometry.setAttribute("pfOutfitMask",new THREE.BufferAttribute(outfitMasks,2));
    const fitted=mesh.geometry.getAttribute("position"), target=new THREE.Vector3();
    let fittedVertices=0;
    for (let i=0;i<fitted.count;i++) {
      const mask=outfitMasks[i*2];
      if (mask<=0) continue;
      rest.fromBufferAttribute(fitted,i);
      coord.fromArray(outfitCoords,i*3);
      tailoredGarmentPosition(rest,coord,garmentBounds,mask,definition.archetype,target);
      if(rest.distanceToSquared(target)<=1e-14)continue;
      fitted.setXYZ(i,target.x,target.y,target.z);
      fittedVertices++;
    }
    if (fittedVertices) {
      fitted.needsUpdate=true;
      mesh.geometry.computeBoundingBox();mesh.geometry.computeBoundingSphere();
    }
    mesh.userData.tailoredGarmentVertices=fittedVertices;
    for (const material of materials) {
      if (material instanceof THREE.MeshStandardMaterial && !shouldKeepAuthoredMaterial(mesh,material)) {
        if(!isReferenceSera)installTailoredGarmentMaterial(material,definition.archetype,fighterVisualIdentity(definition));
        // The reference calls for readable faceted planes rather than a glossy doll.
        if(isReferenceSera)material.flatShading=false;
      }
    }
  }
  if(isReferenceSera){
    const p=mesh.geometry.getAttribute("position");
    let corrected=0;
    for(let i=0;i<p.count;i++){
      const z=p.getZ(i),next=seraReferenceChestZ(p.getX(i),p.getY(i),z,torsoWeights[i]);
      if(Math.abs(next-z)>1e-7){p.setZ(i,next);corrected++;}
    }
    if(corrected){
      p.needsUpdate=true;
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    }
    mesh.userData.seraReferenceChestVertices=corrected;
  }
  // The geometry is now private to this fighter. Adjust only dominant Head
  // vertices on the side of the lower face, without touching the skeleton.
  if (headRange > 0 && headHalfWidth > 1e-5) {
    const sculpted = mesh.geometry.getAttribute("position");
    const normals = mesh.geometry.getAttribute("normal");
    const source = new THREE.Vector3(), normal = new THREE.Vector3();
    const target = new THREE.Vector3(), adjustedNormal = new THREE.Vector3();
    const jawProfile = isReferenceSera ? seraReferenceJawX : sculptHeadLateralX;
    let changed = 0;
    for (let vertex = 0; vertex < sculpted.count; vertex++) {
      if (headWeights[vertex] <= .65) continue;
      source.fromBufferAttribute(sculpted, vertex);
      profilePosition(source, headBounds, headWeights[vertex], definition.archetype, jawProfile, target);
      if (source.distanceToSquared(target) <= 1e-14) continue;
      if (normals) {
        normal.fromBufferAttribute(normals, vertex);
        profileNormal(source, normal, headBounds, headWeights[vertex], definition.archetype, jawProfile, adjustedNormal);
        normals.setXYZ(vertex, adjustedNormal.x, adjustedNormal.y, adjustedNormal.z);
      }
      sculpted.setXYZ(vertex, target.x, target.y, target.z);
      changed++;
    }
    if (changed) {
      sculpted.needsUpdate = true;
      if (normals) normals.needsUpdate = true;
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
      mesh.userData.sculptedHeadVertexCount = changed;
    }
  }
  if(isReferenceSera)mesh.userData.seraSmoothedFaceNormals=smoothSeraFaceNormals(mesh.geometry,headWeights);
  mesh.geometry.userData.quaterniusOutfitSkin = QUATERNIUS_OUTFIT_SKIN_ID;
  mesh.userData.quaterniusOutfitSkin = QUATERNIUS_OUTFIT_SKIN_ID;
  mesh.userData.quaterniusOutfitMaterialCount = outfitMaterials;
  return { vertices: position.count, skinVertices, hairVertices, clothingVertices, outfitMaterials };
}

function installOnPolishedHost(visual: FighterVisual, definition: FighterDefinition): boolean {
  let host: THREE.Object3D | null = null;
  visual.root.traverse((object) => {
    if (!host && object.name.startsWith("quaternius-ubc-") && object.name.endsWith("-runtime")) host = object;
  });
  if (!host) return false;
  if (!host.userData.characterGraphicsPolish) return false;
  if (host.userData.quaterniusOutfitSkin === QUATERNIUS_OUTFIT_SKIN_ID) return true;

  const referenceBodies:THREE.SkinnedMesh[]=[];
  let bodyMeshes = 0;
  let outfitMaterials = 0;
  let recoloredVertices = 0;
  let skinVertices = 0;
  let hairVertices = 0;
  let clothingVertices = 0;
  host.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || mesh.userData.seraReferenceLayer) return;
    const result = applyWeightedOutfitColors(mesh, definition);
    if (!result) return;
    bodyMeshes += 1;
    if(fighterVisualIdentity(definition).id==="SERA"&&result.vertices>3000)referenceBodies.push(mesh);
    outfitMaterials += result.outfitMaterials;
    recoloredVertices += result.vertices;
    skinVertices += result.skinVertices;
    hairVertices += result.hairVertices;
    clothingVertices += result.clothingVertices;
  });

  if (bodyMeshes === 0 || outfitMaterials === 0 || recoloredVertices === 0) return false;
  for(const body of referenceBodies){
    if(attachSeraReferenceGarment(body))visual.root.userData.seraReferenceVersion=SERA_REFERENCE_VERSION;
    if(attachSeraFittedFringe(body))visual.root.userData.seraFittedFringe=true;
  }
  host.userData.quaterniusOutfitSkin = QUATERNIUS_OUTFIT_SKIN_ID;
  visual.root.userData.quaterniusOutfitSkin = QUATERNIUS_OUTFIT_SKIN_ID;
  visual.root.userData.quaterniusOutfitSkinBodyMeshes = bodyMeshes;
  visual.root.userData.quaterniusOutfitSkinMaterialCount = outfitMaterials;
  visual.root.userData.quaterniusOutfitSkinVertices = recoloredVertices;
  visual.root.userData.quaterniusOutfitSkinCoverage = {
    skinVertices,
    hairVertices,
    clothingVertices,
    clothingRatio: clothingVertices / Math.max(1, skinVertices + hairVertices + clothingVertices),
    scalpHairRatio: hairVertices / Math.max(1, skinVertices + hairVertices),
  };
  return true;
}

export function scheduleQuaterniusOutfitSkin(visual: FighterVisual, definition: FighterDefinition): void {
  if (typeof window === "undefined") return;
  if (visual.root.userData.quaterniusOutfitSkinScheduled) return;
  visual.root.userData.quaterniusOutfitSkinScheduled = true;

  if (installOnPolishedHost(visual, definition)) return;
  let attempts = 0;
  const interval = window.setInterval(() => {
    attempts += 1;
    if (installOnPolishedHost(visual, definition) || attempts >= 180) {
      window.clearInterval(interval);
      visual.root.userData.quaterniusOutfitSkinAttempts = attempts;
    }
  }, 50);
}
