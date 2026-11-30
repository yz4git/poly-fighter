import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { sculptHeadLateralX, conformingTorsoMix } from "../src/game/quaternius-outfit-skin";
import { sculptedHairLock, sculptedPanel, sculptedHairCap, sculptedPonytail } from "../src/game/character-sculpt-geometry";

test("sculpted accessory lofts are closed, finite, outward-wound and inexpensive", () => {
  for (const geometry of [sculptedHairLock(.05,.12,.026,.004), sculptedPanel(.07,.15,.015,.9,1)]) {
    const pos = geometry.getAttribute("position"), normals = geometry.getAttribute("normal");
    const index = geometry.index!;
    assert.ok(index.count / 3 <= 80);
    assert.ok(Array.from(pos.array).every(Number.isFinite));
    assert.ok(Array.from(normals.array).every(Number.isFinite));
    const edges = new Map<string, number>();
    let signedVolume = 0;
    const a=new THREE.Vector3(), b=new THREE.Vector3(), c=new THREE.Vector3();
    for(let i=0;i<index.count;i+=3){
      const triangle=[index.getX(i),index.getX(i+1),index.getX(i+2)];
      for(let j=0;j<3;j++){
        const v=triangle[j],w=triangle[(j+1)%3],key=v<w?`${v}:${w}`:`${w}:${v}`;
        edges.set(key,(edges.get(key)??0)+1);
      }
      a.fromBufferAttribute(pos,triangle[0]); b.fromBufferAttribute(pos,triangle[1]); c.fromBufferAttribute(pos,triangle[2]);
      signedVolume+=a.dot(b.clone().cross(c))/6;
    }
    assert.ok(signedVolume>0);
    assert.ok([...edges.values()].every(count=>count===2));
    geometry.dispose();
  }
});

test("panel and lock retain bounded silhouette dimensions", () => {
  const panel=sculptedPanel(.06,.10,.012,.82,1);
  const lock=sculptedHairLock(.03,.08,.02,.004);
  const p=panel.boundingBox!.getSize(new THREE.Vector3());
  const l=lock.boundingBox!.getSize(new THREE.Vector3());
  assert.ok(p.x<=.060001&&p.y<=.100001&&p.z<=.012001);
  assert.ok(l.x<=.035&&l.y<=.080001&&l.z<=.022);
  panel.dispose();lock.dispose();
});

test("scalp caps have distinct shape and bounded expansion", () => {
  const a=sculptedHairCap(.08,"SWEPT"), b=sculptedHairCap(.08,"PARTED");
  assert.notDeepEqual(Array.from(a.attributes.position.array),Array.from(b.attributes.position.array));
  for(const g of [a,b]){
    const size=g.boundingBox!.getSize(new THREE.Vector3());
    assert.ok(Math.max(size.x,size.y,size.z)<.18);
    assert.ok(g.attributes.position.count/3<=320);
    g.dispose();
  }
});


test("jaw sculpt preserves central facial landmarks, upper head and neck while differentiating fighter silhouettes", () => {
  const center=0,half=.06;
  for(const a of ["POWER","SPEED"] as const){
    assert.equal(sculptHeadLateralX(0,center,half,.3,1,a),0);
    assert.equal(sculptHeadLateralX(.05,center,half,.75,1,a),.05);
    assert.equal(sculptHeadLateralX(.05,center,half,.05,1,a),.05);
    assert.equal(sculptHeadLateralX(.05,center,half,.3,.4,a),.05);
    const right=sculptHeadLateralX(.05,center,half,.3,1,a);
    const left=sculptHeadLateralX(-.05,center,half,.3,1,a);
    assert.ok(Math.abs(right+left)<1e-8);
    assert.ok(Math.abs(right-.05)<.006);
    assert.ok(a==="POWER"?right>.05:right<.05);
  }
});

test("conforming garment palette remains bounded and fades out at torso joints", () => {
  assert.equal(conformingTorsoMix(0,.1,.1).coverage,0);
  assert.equal(conformingTorsoMix(0,1,.5).side,0);
  assert.equal(conformingTorsoMix(1,1,.5).side,1);
  assert.equal(conformingTorsoMix(0,1,.5).coverage,1);
  for(let i=0;i<=100;i++){
    const u=i/100;
    const mix=conformingTorsoMix(u*2-1,u,u*.75);
    assert.ok(Object.values(mix).every(v=>Number.isFinite(v)&&v>=0&&v<=1));
    assert.deepEqual(mix,conformingTorsoMix(1-u*2,u,u*.75));
  }
});


test("continuous ponytail is closed, tapered, bounded and cheaper than three separate locks",()=>{
  const g=sculptedPonytail(), p=g.attributes.position, ix=g.index!;
  const edges=new Map<string,number>();
  let volume=0;
  for(let i=0;i<ix.count;i+=3){
    const t=[ix.getX(i),ix.getX(i+1),ix.getX(i+2)];
    for(let j=0;j<3;j++){
      const a=t[j],b=t[(j+1)%3],k=a<b?a+":"+b:b+":"+a;
      edges.set(k,(edges.get(k)??0)+1);
    }
    const a=new THREE.Vector3().fromBufferAttribute(p,t[0]);
    const b=new THREE.Vector3().fromBufferAttribute(p,t[1]);
    const c=new THREE.Vector3().fromBufferAttribute(p,t[2]);
    volume+=a.dot(b.cross(c))/6;
  }
  assert.ok([...edges.values()].every(n=>n===2));
  assert.ok(volume>0);
  assert.ok(ix.count/3<240);
  assert.ok(g.boundingBox!.min.y>=-.113 && g.boundingBox!.max.y<=.095);
  assert.ok(g.boundingBox!.min.z>=-.19 && g.boundingBox!.max.z<-.03);
  g.dispose();
});
