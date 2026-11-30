import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { seraReferenceRegion, seraReferenceChestZ, seraReferenceJawX, buildSeraReferenceGarment, attachSeraReferenceGarment } from "../src/game/sera-turnaround-reference";
const bones=["pelvis","spine_03","neck_01","thigh_l","thigh_r","lowerarm_l","lowerarm_r","calf_l","calf_r"];

test("turnaround palette preserves facial skin and differentiates cropped top, shoulder, waist and thigh",()=>{
  const belly=seraReferenceRegion(0,1.15,.085,0,0,0,1);
  const chest=seraReferenceRegion(.10,1.32,.11,0,0,0,1);
  const center=seraReferenceRegion(0,1.32,.11,0,0,0,1);
  assert.ok(belly.skin>.9);
  assert.ok(chest.blue>.9&&center.dark>.9);
  assert.ok(seraReferenceRegion(.21,1.42,.01,0,1,0,0).skin>.9);
  assert.ok(seraReferenceRegion(.12,.80,.05,0,0,1,0).skin>.9);
  assert.equal(seraReferenceRegion(0,1.65,.08,1,0,0,0).skin,0);
});

test("reference garment uses original named joints with normalized weights and bounded geometry",()=>{
  assert.equal(buildSeraReferenceGarment([]),null);
  const g=buildSeraReferenceGarment(bones);
  assert.ok(g);
  const p=g.attributes.position,j=g.attributes.skinIndex,w=g.attributes.skinWeight;
  assert.equal(p.count,152);
  assert.ok(g.index!.count/3===154);
  for(let i=0;i<p.count;i++){
    const weights=[w.getX(i),w.getY(i),w.getZ(i),w.getW(i)];
    assert.ok(weights.every(x=>x>=0&&x<=1));
    assert.ok(Math.abs(weights.reduce((a,b)=>a+b,0)-1)<1e-6);
    assert.ok([j.getX(i),j.getY(i),j.getZ(i),j.getW(i)].every(x=>x>=0&&x<bones.length));
    assert.ok([p.getX(i),p.getY(i),p.getZ(i)].every(Number.isFinite));
  }
  assert.ok(g.boundingBox!.min.y>.12&&g.boundingBox!.max.y<1.56);
  g.dispose();
});
test("garment reuses the original skeleton and bind transform and is installed only once",()=>{
  const parent=new THREE.Group();
  const body=new THREE.SkinnedMesh(new THREE.BufferGeometry(),new THREE.MeshStandardMaterial());
  parent.add(body);
  const rig=bones.map(name=>{const b=new THREE.Bone();b.name=name;return b;});
  const skeleton=new THREE.Skeleton(rig);
  const bind=new THREE.Matrix4().makeTranslation(0,.2,0);
  body.bind(skeleton,bind);
  const garment=attachSeraReferenceGarment(body);
  assert.ok(garment);
  assert.equal(garment.skeleton,skeleton);
  assert.deepEqual(garment.bindMatrix.elements,body.bindMatrix.elements);
  assert.equal(garment.parent,parent);
  assert.equal(attachSeraReferenceGarment(body),null);
  garment.geometry.dispose();
  (garment.material as THREE.Material).dispose();
  body.geometry.dispose();(body.material as THREE.Material).dispose();skeleton.dispose();
});


test("extended waist cloth stays attached at belt and follows thigh at lower hem",()=>{
  const g=buildSeraReferenceGarment(bones);
  assert.ok(g);
  const p=g.attributes.position,j=g.attributes.skinIndex,w=g.attributes.skinWeight;
  for(let panel=0;panel<4;panel++){
    const first=panel*15;
    const thigh=panel<2?bones.indexOf("thigh_r"):bones.indexOf("thigh_l");
    for(let k=0;k<3;k++){
      assert.equal(j.getX(first+k),bones.indexOf("pelvis"));
      assert.equal(w.getX(first+k),1);
      assert.equal(j.getY(first+12+k),thigh);
      assert.equal(w.getY(first+12+k),1);
      assert.ok(p.getY(first+12+k)<.74);
      assert.ok(panel%2===0?p.getZ(first+12+k)>.06:p.getZ(first+12+k)<-.10);
    }
  }
  g.dispose();
});


test("reference torso and jaw sculpt preserve neck and eye region and are bounded",()=>{
  assert.equal(seraReferenceChestZ(0,1.15,.1,1),.1);
  assert.equal(seraReferenceChestZ(.25,1.32,.1,1),.1);
  assert.equal(seraReferenceChestZ(0,1.32,-.1,1),-.1);
  const chest=seraReferenceChestZ(.06,1.3,.13,1);
  assert.ok(chest<.13&&chest>=.112-1e-9);
  assert.equal(seraReferenceJawX(.07,0,.09,.55,1),.07);
  assert.equal(seraReferenceJawX(.07,0,.09,.04,1),.07);
  assert.equal(seraReferenceJawX(.07,0,.09,.28,.4),.07);
  const right=seraReferenceJawX(.07,0,.09,.28,1);
  assert.ok(right<.07&&right>.058);
  assert.ok(Math.abs(right+seraReferenceJawX(-.07,0,.09,.28,1))<1e-9);
});

test("fitted shin armor remains within measured calf envelope and follows each calf",()=>{
  const g=buildSeraReferenceGarment(bones);
  assert.ok(g);
  const p=g.attributes.position,j=g.attributes.skinIndex,w=g.attributes.skinWeight;
  for(let i=p.count-30;i<p.count;i++){
    assert.ok(p.getY(i)>.12&&p.getY(i)<.49);
    assert.ok(Math.abs(p.getX(i))>.07&&Math.abs(p.getX(i))<.15);
    assert.ok(p.getZ(i)>-.04&&p.getZ(i)<.04);
    assert.equal(w.getX(i),1);
    assert.equal(j.getX(i),bones.indexOf(p.getX(i)>0?"calf_l":"calf_r"));
  }
  g.dispose();
});
