import * as THREE from "three";
import type { FighterDefinition } from "./types";
import type { FighterDnaId } from "./fighter-dna";
import { sculptedHairLock } from "./character-sculpt-geometry";

export interface FighterVisualIdentity {
  id:FighterDnaId;
  hairStyle:string;
  outfitStyle:string;
  seamWidth:number;
  seamSlope:number;
  trimStrength:number;
  fabricRoughness:number;
  iris:number;
}
const IDENTITIES:Readonly<Record<FighterDnaId,FighterVisualIdentity>>={
  KAIRO:{id:"KAIRO",hairStyle:"SWEPT_UNDERCUT",outfitStyle:"FORGE_STRIKE_JACKET",seamWidth:.36,seamSlope:.14,trimStrength:.72,fabricRoughness:.83,iris:0x785034},
  SERA:{id:"SERA",hairStyle:"PARTED_PONYTAIL",outfitStyle:"PRISM_ATHLETIC_SUIT",seamWidth:.29,seamSlope:.20,trimStrength:.86,fabricRoughness:.74,iris:0x536d83},
  VANTA:{id:"VANTA",hairStyle:"ASYMMETRIC_BOB",outfitStyle:"NULL_DIAGONAL_SUIT",seamWidth:.49,seamSlope:-.18,trimStrength:.40,fabricRoughness:.91,iris:0x816b95},
  AXION:{id:"AXION",hairStyle:"CROPPED_RIDGE",outfitStyle:"GRAVITY_REINFORCED_SUIT",seamWidth:.58,seamSlope:.04,trimStrength:.56,fabricRoughness:.88,iris:0x8b7854},
};
export function fighterVisualIdentity(definition:Pick<FighterDefinition,"id"|"name"|"archetype">):FighterVisualIdentity{
  const name=definition.name.toUpperCase().trim() as FighterDnaId;
  const id=definition.id.toUpperCase().trim() as FighterDnaId;
  return IDENTITIES[name]??IDENTITIES[id]??IDENTITIES[definition.archetype==="POWER"?"KAIRO":"SERA"];
}

type Lock={w:number;h:number;d:number;x:number;y:number;z:number;tilt:number;pitch:number;tip:number};
const LOCKS:Record<FighterDnaId,readonly Lock[]>={
  KAIRO:[
    {w:.023,h:.054,d:.018,x:-.030,y:.085,z:.033,tilt:-.42,pitch:-.22,tip:-.006},
    {w:.025,h:.055,d:.018,x:-.009,y:.090,z:.034,tilt:-.52,pitch:-.20,tip:-.007},
    {w:.024,h:.046,d:.018,x:.014,y:.091,z:.025,tilt:-.65,pitch:-.32,tip:-.006},
    {w:.021,h:.042,d:.016,x:.035,y:.085,z:.008,tilt:-.70,pitch:-.40,tip:-.005},
  ],
  SERA:[
    {w:.026,h:.054,d:.019,x:-.027,y:.089,z:.040,tilt:-.62,pitch:-.13,tip:-.005},
    {w:.029,h:.053,d:.018,x:-.006,y:.092,z:.041,tilt:-.72,pitch:-.12,tip:-.005},
    {w:.025,h:.040,d:.016,x:.023,y:.094,z:.034,tilt:.46,pitch:-.16,tip:.003},
    {w:.017,h:.051,d:.016,x:-.051,y:.054,z:.010,tilt:.12,pitch:.08,tip:.003},
    {w:.016,h:.043,d:.016,x:.051,y:.058,z:.009,tilt:-.10,pitch:.08,tip:-.003},
  ],
  VANTA:[
    {w:.028,h:.052,d:.018,x:-.025,y:.087,z:.035,tilt:-.52,pitch:-.14,tip:-.006},
    {w:.027,h:.045,d:.016,x:.001,y:.090,z:.036,tilt:-.50,pitch:-.18,tip:-.006},
    {w:.023,h:.045,d:.016,x:.027,y:.088,z:.022,tilt:-.42,pitch:-.22,tip:-.004},
    {w:.025,h:.105,d:.025,x:-.050,y:.030,z:-.020,tilt:.16,pitch:.10,tip:.004},
    {w:.026,h:.083,d:.026,x:.051,y:.041,z:-.024,tilt:-.17,pitch:.12,tip:-.004},
    {w:.043,h:.096,d:.028,x:0,y:.028,z:-.058,tilt:.03,pitch:.16,tip:.004},
  ],
  AXION:[
    {w:.031,h:.029,d:.018,x:-.021,y:.091,z:.020,tilt:-.10,pitch:.08,tip:0},
    {w:.035,h:.032,d:.020,x:.008,y:.094,z:.013,tilt:-.11,pitch:.04,tip:.001},
    {w:.026,h:.026,d:.018,x:.028,y:.089,z:-.010,tilt:-.12,pitch:.10,tip:0},
  ],
};

/** Author distinct closed clumps, then batch into one indexed mesh. Keep all
 * clumps in canonical head-anchor coordinates; no additional skinning pass.
 * Central front locks remain above the existing eye-line envelope. */
export function createIdentityHair(id:FighterDnaId):THREE.BufferGeometry{
  const positions:number[]=[],normals:number[]=[],indices:number[]=[];
  for(const lock of LOCKS[id]){
    const g=sculptedHairLock(lock.w,lock.h,lock.d,lock.tip)
      .rotateZ(Math.PI).rotateX(lock.pitch).rotateZ(lock.tilt).translate(lock.x,lock.y,lock.z);
    const offset=positions.length/3;
    const p=g.getAttribute("position"),n=g.getAttribute("normal");
    for(let i=0;i<p.count;i++){
      positions.push(p.getX(i),p.getY(i),p.getZ(i));
      normals.push(n.getX(i),n.getY(i),n.getZ(i));
    }
    const ix=g.index!;
    for(let i=0;i<ix.count;i++)indices.push(ix.getX(i)+offset);
    g.dispose();
  }
  const result=new THREE.BufferGeometry();
  result.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  result.setAttribute("normal",new THREE.Float32BufferAttribute(normals,3));
  result.setIndex(indices);
  result.computeBoundingBox();result.computeBoundingSphere();
  result.userData.identity=IDENTITIES[id].hairStyle;
  return result;
}
