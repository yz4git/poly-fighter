import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { refineRigidHeadGeometry } from "../src/game/character-head-topology";

function quad(splitSeam=false){
  const g=new THREE.BufferGeometry();
  const positions=splitSeam?[0,0,0,1,0,0,0,1,0,1,0,0,1,1,0,0,1,0]:[0,0,0,1,0,0,0,1,0,1,1,0];
  const n=positions.length/3;
  g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute("normal",new THREE.Float32BufferAttribute(Array.from({length:n},()=>[0,0,1]).flat(),3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute(Array.from({length:n},(_,i)=>[positions[i*3],positions[i*3+1]]).flat(),2));
  g.setAttribute("skinIndex",new THREE.Uint16BufferAttribute(Array.from({length:n},()=>[6,0,0,0]).flat(),4));
  g.setAttribute("skinWeight",new THREE.Float32BufferAttribute(Array.from({length:n},()=>[1,0,0,0]).flat(),4));
  g.setIndex(splitSeam?[0,1,2,3,4,5]:[0,1,2,1,3,2]);
  g.addGroup(0,3,0);g.addGroup(3,3,1);
  return g;
}
function area(g:THREE.BufferGeometry){
  const p=g.attributes.position,ix=g.index!;
  let total=0;
  for(let i=0;i<ix.count;i+=3){
    const a=new THREE.Vector3().fromBufferAttribute(p,ix.getX(i));
    const b=new THREE.Vector3().fromBufferAttribute(p,ix.getX(i+1));
    const c=new THREE.Vector3().fromBufferAttribute(p,ix.getX(i+2));
    const z=b.sub(a).cross(c.sub(a)).z;
    assert.ok(z>0,"triangle winding and degeneracy");
    total+=z/2;
  }
  return total;
}
test("rigid head refinement shares indexed midpoints and preserves area, normals, UVs, and skinning",()=>{
  const original=quad();
  const g=refineRigidHeadGeometry(original,()=>true);
  assert.ok(g);
  assert.equal(g.attributes.position.count,9);
  assert.equal(g.index!.count,24);
  assert.equal(original.attributes.position.count,4);
  assert.equal(original.index!.count,6);
  assert.equal(area(g),area(original));
  assert.deepEqual(g.groups.map(x=>[x.start,x.count,x.materialIndex]),[[0,12,0],[12,12,1]]);
  for(let i=0;i<g.attributes.position.count;i++){
    assert.equal(g.attributes.skinIndex.getX(i),6);
    assert.equal(g.attributes.skinWeight.getX(i),1);
    assert.equal(g.attributes.normal.getZ(i),1);
    assert.equal(g.attributes.uv.getX(i),g.attributes.position.getX(i));
  }
  g.dispose();original.dispose();
});
test("split one shared rigid edge while leaving neck vertices and triangle winding intact",()=>{
  const original=quad();
  const g=refineRigidHeadGeometry(original,i=>i===1||i===2);
  assert.ok(g);
  assert.equal(g.attributes.position.count,5);
  assert.equal(g.index!.count,12);
  assert.equal(area(g),area(original));
  assert.deepEqual(g.groups.map(x=>x.count),[6,6]);
  g.dispose();original.dispose();
});
test("coincident UV seams never split on only one side",()=>{
  const original=quad(true);
  // The duplicate shared edge is rigid only on one side. Do not split it.
  const g=refineRigidHeadGeometry(original,i=>i<3);
  assert.ok(g);
  assert.equal(g.attributes.position.count,8);
  assert.equal(g.index!.count,12);
  assert.equal(area(g),area(original));
  assert.deepEqual(g.groups.map(x=>x.count),[9,3]);
  assert.equal(refineRigidHeadGeometry(original,()=>false),null);
  g.dispose();original.dispose();
});
