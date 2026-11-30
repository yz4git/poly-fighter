import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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


type Accessor={type:string;componentType:number;count:number;bufferView:number;byteOffset?:number;normalized?:boolean};
type Gltf={accessors:Accessor[];bufferViews:{byteOffset?:number;byteStride?:number}[];
  meshes:{primitives:{indices:number;attributes:Record<string,number>;material:number}[]}[];
  materials:{name:string}[];skins:{joints:number[]}[];nodes:{name:string}[]};

for(const sex of ["male","female"] as const){
  test(`actual ${sex} body refinement is bounded and keeps the original mesh prefix`,()=>{
    const bytes=readFileSync(new URL(`../public/models/quaternius/ubc-superhero-${sex}-flat.glb`,import.meta.url));
    const len=bytes.readUInt32LE(12);
    const gltf=JSON.parse(bytes.toString("utf8",20,20+len)) as Gltf;
    function read(index:number){
      const a=gltf.accessors[index],view=gltf.bufferViews[a.bufferView];
      const n=({SCALAR:1,VEC2:2,VEC3:3,VEC4:4} as Record<string,number>)[a.type];
      const size=a.componentType===5121?1:a.componentType===5123?2:4;
      const start=28+len+(view.byteOffset??0)+(a.byteOffset??0);
      const values=Array.from({length:a.count*n},(_,i)=>{
        const o=start+Math.floor(i/n)*(view.byteStride??n*size)+(i%n)*size;
        if(a.componentType===5126)return bytes.readFloatLE(o);
        if(a.componentType===5125)return bytes.readUInt32LE(o);
        if(a.componentType===5123)return bytes.readUInt16LE(o)/(a.normalized?65535:1);
        if(a.componentType===5121)return bytes.readUInt8(o)/(a.normalized?255:1);
        throw new Error("Unsupported fixture accessor");
      });
      return {n,values};
    }
    const primitive=gltf.meshes.flatMap(m=>m.primitives).find(p=>/MI_Superhero_/.test(gltf.materials[p.material].name));
    assert.ok(primitive);
    const head=gltf.skins[0].joints.findIndex(i=>gltf.nodes[i].name==="Head");
    assert.ok(head>=0);
    const g=new THREE.BufferGeometry();
    for(const [key,name] of [["POSITION","position"],["NORMAL","normal"],["TEXCOORD_0","uv"],["JOINTS_0","skinIndex"],["WEIGHTS_0","skinWeight"]]){
      const a=read(primitive.attributes[key]);
      g.setAttribute(name,name==="skinIndex"?new THREE.Uint16BufferAttribute(a.values,a.n):new THREE.Float32BufferAttribute(a.values,a.n));
    }
    g.setIndex(read(primitive.indices).values);
    const joints=g.attributes.skinIndex,weights=g.attributes.skinWeight;
    const rigid=(i:number)=>{
      let h=0,o=0;
      const js=[joints.getX(i),joints.getY(i),joints.getZ(i),joints.getW(i)];
      const ws=[weights.getX(i),weights.getY(i),weights.getZ(i),weights.getW(i)];
      for(let k=0;k<4;k++)if(js[k]===head)h+=ws[k];else o+=ws[k];
      return h>=.99999&&o<=1e-6;
    };
    const out=refineRigidHeadGeometry(g,rigid);
    assert.ok(out);
    const n=g.attributes.position.count;
    const expected=sex==="male"?{addedVertices:614,addedTriangles:1176}:{addedVertices:1194,addedTriangles:2328};
    assert.deepEqual(out.userData.headRefinement,expected);
    assert.ok(out.index!.count/g.index!.count<1.25);
    for(const name of Object.keys(g.attributes)){
      assert.deepEqual(Array.from(out.attributes[name].array).slice(0,n*g.attributes[name].itemSize),Array.from(g.attributes[name].array));
    }
    for(let i=n;i<out.attributes.position.count;i++){
      const p=out.attributes.position;
      assert.ok(p.getY(i)>1.5);
      assert.ok([p.getX(i),p.getY(i),p.getZ(i)].every(Number.isFinite));
    }
    out.dispose();g.dispose();
  });
}
