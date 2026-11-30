import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { refineRigidHeadGeometry } from "../src/game/character-head-topology";
import { profilePosition, type HeadBounds } from "../src/game/character-head-profile";
import { seraReferenceJawX } from "../src/game/sera-turnaround-reference";
import { buildSeraFittedFringe, slimSeraBrows } from "../src/game/sera-fitted-fringe";

type Accessor={type:string;componentType:number;count:number;bufferView:number;byteOffset?:number;normalized?:boolean};
type Primitive={indices:number;attributes:Record<string,number>;material:number};
type Gltf={accessors:Accessor[];bufferViews:{byteOffset?:number;byteStride?:number}[];
  meshes:{name:string;primitives:Primitive[]}[];skins:{joints:number[]}[];nodes:{name:string}[]};

function fixture(){
  const bytes=readFileSync(new URL("../public/models/quaternius/ubc-superhero-female-flat.glb",import.meta.url));
  const len=bytes.readUInt32LE(12);
  const gltf=JSON.parse(bytes.toString("utf8",20,20+len)) as Gltf;
  function read(index:number){
    const a=gltf.accessors[index],view=gltf.bufferViews[a.bufferView];
    const n=a.type==="VEC4"?4:a.type==="VEC3"?3:1;
    const size=a.componentType===5121?1:a.componentType===5123?2:4;
    const start=28+len+(view.byteOffset??0)+(a.byteOffset??0);
    return Array.from({length:a.count*n},(_,i)=>{
      const o=start+Math.floor(i/n)*(view.byteStride??n*size)+(i%n)*size;
      if(a.componentType===5126)return bytes.readFloatLE(o);
      if(a.componentType===5125)return bytes.readUInt32LE(o);
      if(a.componentType===5123)return bytes.readUInt16LE(o)/(a.normalized?65535:1);
      if(a.componentType===5121)return bytes.readUInt8(o)/(a.normalized?255:1);
      throw new Error("Unsupported GLB accessor");
    });
  }
  function mesh(name:string){
    const p=gltf.meshes.find(m=>m.name===name)?.primitives[0];
    assert.ok(p);
    const g=new THREE.BufferGeometry();
    g.setAttribute("position",new THREE.Float32BufferAttribute(read(p.attributes.POSITION),3));
    g.setIndex(read(p.indices));
    if(p.attributes.JOINTS_0!==undefined&&p.attributes.WEIGHTS_0!==undefined){
      g.setAttribute("skinIndex",new THREE.Uint16BufferAttribute(read(p.attributes.JOINTS_0),4));
      g.setAttribute("skinWeight",new THREE.Float32BufferAttribute(read(p.attributes.WEIGHTS_0),4));
    }
    return g;
  }
  return {body:mesh("Superhero_Female"),brows:mesh("Eyebrows"),
    head:gltf.skins[0].joints.findIndex(i=>gltf.nodes[i].name==="Head")};
}
test("actual female GLB fringe fits the front surface with head-only weights",()=>{
  const {body,brows,head}=fixture();
  assert.ok(head>=0);
  const g=buildSeraFittedFringe(body,head);
  assert.ok(g,"all projected hair vertices must intersect the actual face");
  const p=g.attributes.position,j=g.attributes.skinIndex,w=g.attributes.skinWeight;
  assert.equal(p.count,209);
  assert.equal(g.index!.count/3,360);
  const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const probe=new THREE.Mesh(body,material);
  probe.updateMatrixWorld(true);
  const ray=new THREE.Raycaster();
  for(let i=0;i<p.count;i++){
    ray.set(new THREE.Vector3(p.getX(i),p.getY(i),.3),new THREE.Vector3(0,0,-1));
    const hit=ray.intersectObject(probe,false)[0];
    assert.ok(hit);
    const clearance=p.getZ(i)-hit.point.z;
    assert.ok(clearance>.0039&&clearance<.0101);
    assert.equal(j.getX(i),head);
    assert.equal(w.getX(i),1);
    assert.ok(p.getY(i)>=1.662&&p.getY(i)<1.76);
  }
  // Test triangle interiors as well as vertices: the original 48-triangle
  // ribbon passed its vertex checks despite cutting into the curved face.
  const ix=g.index!,a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),sample=new THREE.Vector3();
  let minClearance=Infinity,samples=0;
  for(let i=0;i<ix.count;i+=3){
    a.fromBufferAttribute(p,ix.getX(i));b.fromBufferAttribute(p,ix.getX(i+1));c.fromBufferAttribute(p,ix.getX(i+2));
    for(let u=0;u<=5;u++)for(let v=0;v<=5-u;v++){
      const t=u/5,s=v/5;
      sample.copy(a).multiplyScalar(t).addScaledVector(b,s).addScaledVector(c,1-t-s);
      ray.set(new THREE.Vector3(sample.x,sample.y,.3),new THREE.Vector3(0,0,-1));
      const hit=ray.intersectObject(probe,false)[0];
      assert.ok(hit,"fringe must stay inside the projected head silhouette");
      minClearance=Math.min(minClearance,sample.z-hit.point.z);
      samples++;
    }
  }
  assert.equal(samples,7560);
  assert.ok(minClearance>.001,`minimum sampled clearance: ${minClearance}`);
  // All triangles must project with the same positive winding. The
  // column grid has disjoint projected interiors, unlike crossing ribbons.
  let projectedArea=0;
  for(let i=0;i<ix.count;i+=3){
    a.fromBufferAttribute(p,ix.getX(i));b.fromBufferAttribute(p,ix.getX(i+1));c.fromBufferAttribute(p,ix.getX(i+2));
    const area=((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))*.5;
    assert.ok(area>0,"projected hair triangles must not fold over");
    projectedArea+=area;
  }
  assert.ok(projectedArea>.004&&projectedArea<.012);
  g.dispose();body.dispose();brows.dispose();material.dispose();
});
test("authored brow sculpt only changes vertical thickness",()=>{
  const {body,brows}=fixture();
  const p=brows.attributes.position;
  const before=Array.from(p.array);
  slimSeraBrows(brows);
  let changed=0;
  for(let i=0;i<p.count;i++){
    assert.equal(p.getX(i),before[i*3]);
    assert.equal(p.getZ(i),before[i*3+2]);
    const dy=Math.abs(p.getY(i)-before[i*3+1]);
    assert.ok(dy<.012);
    if(dy>1e-5)changed++;
  }
  assert.ok(changed>p.count*.5);
  body.dispose();brows.dispose();
});

test("fringe is fitted again after actual UBC head subdivision and profile sculpt",()=>{
  const {body,brows,head}=fixture();
  const weightAt=(g:THREE.BufferGeometry,i:number)=>{
    const j=g.getAttribute("skinIndex"),w=g.getAttribute("skinWeight");
    const js=[j.getX(i),j.getY(i),j.getZ(i),j.getW(i)];
    const ws=[w.getX(i),w.getY(i),w.getZ(i),w.getW(i)];
    let h=0,o=0;
    for(let k=0;k<4;k++){if(js[k]===head)h+=Math.max(0,ws[k]);else o+=Math.max(0,ws[k]);}
    return {h,o};
  };
  const refined=refineRigidHeadGeometry(body,i=>{const {h,o}=weightAt(body,i);return h>=.99999&&o<=1e-6;});
  assert.ok(refined);
  const p=refined.attributes.position;
  const bounds=new THREE.Box3();
  const point=new THREE.Vector3();
  const weights=Array.from({length:p.count},(_,i)=>weightAt(refined,i).h);
  for(let i=0;i<p.count;i++)if(weights[i]>=.65)bounds.expandByPoint(point.fromBufferAttribute(p,i));
  const b:HeadBounds={minY:bounds.min.y,maxY:bounds.max.y,centerX:(bounds.min.x+bounds.max.x)/2,halfWidth:(bounds.max.x-bounds.min.x)/2,minZ:bounds.min.z,maxZ:bounds.max.z};
  const q=new THREE.Vector3();
  for(let i=0;i<p.count;i++)if(weights[i]>.65){
    profilePosition(point.fromBufferAttribute(p,i),b,weights[i],"SPEED",seraReferenceJawX,q);
    p.setXYZ(i,q.x,q.y,q.z);
  }
  p.needsUpdate=true;refined.computeBoundingBox();refined.computeBoundingSphere();
  const fringe=buildSeraFittedFringe(refined,head);
  assert.ok(fringe,"fitted fringe must install on the sculpted head");
  const mat=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const probe=new THREE.Mesh(refined,mat);probe.updateMatrixWorld(true);
  const ray=new THREE.Raycaster(),dir=new THREE.Vector3(0,0,-1);
  const f=fringe.attributes.position,ix=fringe.index!;
  const a=new THREE.Vector3(),c=new THREE.Vector3(),d=new THREE.Vector3(),sample=new THREE.Vector3(),origin=new THREE.Vector3();
  let min=Infinity,samples=0;
  for(let i=0;i<ix.count;i+=3){
    a.fromBufferAttribute(f,ix.getX(i));c.fromBufferAttribute(f,ix.getX(i+1));d.fromBufferAttribute(f,ix.getX(i+2));
    for(let u=0;u<=5;u++)for(let v=0;v<=5-u;v++){
      const t=u/5,s=v/5;
      sample.copy(a).multiplyScalar(t).addScaledVector(c,s).addScaledVector(d,1-t-s);
      ray.set(origin.set(sample.x,sample.y,.3),dir);
      const hit=ray.intersectObject(probe,false)[0];
      assert.ok(hit);
      min=Math.min(min,sample.z-hit.point.z);samples++;
    }
  }
  assert.equal(samples,7560);
  assert.ok(min>0,`sculpted-head sampled clearance: ${min}`);
  fringe.dispose();refined.dispose();body.dispose();brows.dispose();mat.dispose();
});
