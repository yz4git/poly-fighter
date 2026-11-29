import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { sculptedHairLock, sculptedPanel, sculptedHairCap } from "../src/game/character-sculpt-geometry";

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
