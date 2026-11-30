import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { createIdentityHair, fighterVisualIdentity } from "../src/game/character-visual-identity";
import { installTailoredGarmentMaterial } from "../src/game/character-tailored-outfit";

const ids=["KAIRO","SERA","VANTA","AXION"] as const;
test("all fighters have distinct visual and garment identities",()=>{
  const profiles=ids.map((id,i)=>fighterVisualIdentity({id:id.toLowerCase(),name:id,archetype:i===0||i===3?"POWER":"SPEED"}));
  for(const key of ["id","hairStyle","outfitStyle","seamWidth","iris"] as const)
    assert.equal(new Set(profiles.map(p=>p[key])).size,4);
  assert.equal(fighterVisualIdentity({id:"unknown",name:"unknown",archetype:"SPEED"}).id,"SERA");
  const keys=profiles.map(p=>{const m=new THREE.MeshStandardMaterial();installTailoredGarmentMaterial(m,"POWER",p);const k=m.customProgramCacheKey();m.dispose();return k;});
  assert.equal(new Set(keys).size,4);
});
test("batched hair is finite, bounded, closed and different per fighter",()=>{
  const counts:number[]=[];
  for(const id of ids){
    const g=createIdentityHair(id),p=g.attributes.position,ix=g.index!;
    counts.push(p.count);
    assert.ok(ix.count/3<=480);
    assert.ok(Array.from(p.array).every(Number.isFinite));
    assert.ok(Array.from(g.attributes.normal.array).every(Number.isFinite));
    assert.ok(g.boundingBox!.min.y>-.05&&g.boundingBox!.max.y<.14);
    assert.ok(g.boundingBox!.min.x>-.09&&g.boundingBox!.max.x<.09);
    const edges=new Map<string,number>();
    for(let i=0;i<ix.count;i+=3){
      const t=[ix.getX(i),ix.getX(i+1),ix.getX(i+2)];
      for(let j=0;j<3;j++){
        const a=t[j],b=t[(j+1)%3],k=a<b?a+":"+b:b+":"+a;
        edges.set(k,(edges.get(k)??0)+1);
      }
    }
    assert.ok([...edges.values()].every(v=>v===2));
    g.dispose();
  }
  assert.equal(new Set(counts).size,4);
});
