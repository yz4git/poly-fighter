import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { garmentCoordinate, garmentMask, tailoredGarmentPosition, installTailoredGarmentMaterial, TAILORED_OUTFIT_VERSION } from "../src/game/character-tailored-outfit";

const bounds={centerX:0,halfWidth:.17,minY:.9,maxY:1.52,centerZ:-.01,halfDepth:.11,height:1.8};

test("garment fit preserves non-cloth and neck while adding bounded radial thickness",()=>{
  const p=new THREE.Vector3(.13,1.12,.07);
  const c=garmentCoordinate(p,bounds);
  const m=garmentMask(1,0);
  assert.equal(m,1);
  assert.equal(garmentMask(0,0),0);
  assert.equal(garmentMask(1,1),0);
  for(const a of ["POWER","SPEED"] as const){
    const q=tailoredGarmentPosition(p,c,bounds,m,a);
    assert.ok(q.x>p.x&&q.z>p.z);
    assert.equal(q.y,p.y);
    assert.ok(q.distanceTo(p)<.012);
    assert.deepEqual(tailoredGarmentPosition(p,c,bounds,0,a).toArray(),p.toArray());
    for(const y of [.9,1.52]){
      const v=new THREE.Vector3(.12,y,.08);
      assert.deepEqual(tailoredGarmentPosition(v,garmentCoordinate(v,bounds),bounds,1,a).toArray(),v.toArray());
    }
  }
});

test("cloth shape is symmetric and smooth across duplicated vertices",()=>{
  const p=new THREE.Vector3(.12,1.15,.06),q=p.clone();q.x=-q.x;
  const a=tailoredGarmentPosition(p,garmentCoordinate(p,bounds),bounds,1,"SPEED");
  const b=tailoredGarmentPosition(q,garmentCoordinate(q,bounds),bounds,1,"SPEED");
  assert.ok(Math.abs(a.x+b.x)<1e-10);
  assert.equal(a.z,b.z);
  for(let i=0;i<100;i++){
    const mask=garmentMask(i/100,.1);
    assert.ok(mask>=0&&mask<=1);
    assert.ok(Math.abs(mask-garmentMask((i+.001)/100,.1))<.001);
  }
});

test("garment material preserves base shader chunks and has stable per-style program keys",()=>{
  const a=new THREE.MeshStandardMaterial(),b=new THREE.MeshStandardMaterial();
  installTailoredGarmentMaterial(a,"POWER");installTailoredGarmentMaterial(b,"SPEED");
  const key=a.customProgramCacheKey();
  assert.notEqual(key,b.customProgramCacheKey());
  installTailoredGarmentMaterial(a,"POWER");
  assert.equal(a.customProgramCacheKey(),key);
  assert.equal(a.userData.tailoredOutfit,TAILORED_OUTFIT_VERSION);
  const shader={vertexShader:"#include <common>\n#include <begin_vertex>",
    fragmentShader:"#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>"} as Parameters<typeof a.onBeforeCompile>[0];
  a.onBeforeCompile(shader,{} as THREE.WebGLRenderer);
  assert.match(shader.vertexShader,/attribute vec3 pfOutfitCoord/);
  assert.match(shader.vertexShader,/vPfMask=pfOutfitMask/);
  assert.match(shader.fragmentShader,/fwidth\(distanceToLine\)/);
  assert.match(shader.fragmentShader,/#include <roughnessmap_fragment>/);
  assert.match(shader.fragmentShader,/roughnessFactor=mix/);
  a.dispose();b.dispose();
});
