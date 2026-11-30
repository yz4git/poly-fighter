import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { createEyeColors, eyePigment } from "../src/game/character-eye-pigment";
import { scalpVolume, profilePosition, profileNormal } from "../src/game/character-head-profile";
import { sculptHeadLateralX } from "../src/game/quaternius-outfit-skin";

test("eye pigment has a dark pupil, colored iris and neutral sclera without a texture", () => {
  const iris=new THREE.Color(0x785034);
  const pupil=eyePigment(0,1,iris), middle=eyePigment(.65,1,iris), white=eyePigment(2,1,iris);
  assert.ok(pupil.r<.02&&pupil.g<.02&&pupil.b<.02);
  assert.ok(middle.r>middle.g&&middle.g>middle.b);
  assert.ok(white.r>.60&&white.g>.60&&white.b>.60);
  assert.ok(Math.abs(eyePigment(0,.2,iris).r-white.r)<1e-6);
});

for(const sex of ["male","female"]){
  test(`actual UBC ${sex} GLB contains bilateral painted pupils and sclera`,()=>{
    const bytes=readFileSync(new URL(`../public/models/quaternius/ubc-superhero-${sex}-flat.glb`,import.meta.url));
    assert.equal(bytes.readUInt32LE(0),0x46546c67);
    const length=bytes.readUInt32LE(12);
    const g=JSON.parse(bytes.toString("utf8",20,20+length)) as {
      meshes:{primitives:{material:number;attributes:{POSITION:number}}[]}[];
      materials:{name:string}[];
      accessors:{count:number;componentType:number;bufferView:number;byteOffset?:number}[];
      bufferViews:{byteOffset?:number;byteStride?:number}[];
    };
    const eye=g.meshes.flatMap(m=>m.primitives)
      .find(p=>g.materials[p.material]?.name==="MI_Eyes");
    assert.ok(eye);
    const a=g.accessors[eye.attributes.POSITION],view=g.bufferViews[a.bufferView];
    const start=28+length+(view.byteOffset??0)+(a.byteOffset??0);
    assert.equal(a.componentType,5126);
    const positions=new Float32Array(a.count*3);
    for(let i=0;i<a.count;i++)for(let j=0;j<3;j++)positions[i*3+j]=bytes.readFloatLE(start+i*(view.byteStride??12)+j*4);
    const colors=createEyeColors(new THREE.BufferAttribute(positions,3),new THREE.Color(0x785034));
    assert.ok(colors);
    assert.equal(colors.length,positions.length);
    for(const side of [-1,1]){
      let dark=0,light=0;
      for(let i=0;i<a.count;i++){
        if(Math.sign(positions[i*3])!==side) continue;
        const r=colors[i*3],g=colors[i*3+1],b=colors[i*3+2];
        assert.ok([r,g,b].every(c=>Number.isFinite(c)&&c>=0&&c<=1));
        if(Math.max(r,g,b)<.03)dark++;
        if(Math.min(r,g,b)>.55)light++;
      }
      assert.ok(dark>0,`missing pupil on side ${side}`);
      assert.ok(light>0,`missing sclera on side ${side}`);
    }
  });
}

test("fitted scalp volume preserves the face and grows from the real crown",()=>{
  for(const a of ["POWER","SPEED"] as const){
    assert.equal(scalpVolume(0,.52,1,1,a),0);
    assert.equal(scalpVolume(0,.96,.5,.2,a),0);
    assert.ok(scalpVolume(0,.96,.5,1,a)>.02);
    const bounds={minY:1.53809,maxY:1.76664,centerX:0,halfWidth:.089,minZ:-.113,maxZ:.112};
    const p=new THREE.Vector3(0,bounds.maxY,0);
    const q=profilePosition(p,bounds,1,a,sculptHeadLateralX);
    assert.ok(q.y>p.y&&q.distanceTo(p)<.016);
    const n=profileNormal(p,new THREE.Vector3(0,1,0),bounds,1,a,sculptHeadLateralX);
    assert.ok(n.toArray().every(Number.isFinite)&&Math.abs(n.length()-1)<1e-6);
  }
});
