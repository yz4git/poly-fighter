import * as THREE from "three";
import type { FighterDefinition } from "./types";

type Archetype = FighterDefinition["archetype"];
export interface HeadBounds {
  minY:number; maxY:number; centerX:number; halfWidth:number;
  minZ:number; maxZ:number;
}
const smooth=THREE.MathUtils.smoothstep;
function band(v:number,a:number,b:number,c:number,d:number):number{
  return smooth(v,a,b)*(1-smooth(v,c,d));
}

/** Based on the original UBC GLB's Head-dominant vertices:
 * male y 1.57657–1.81008; female y 1.53809–1.76664.
 * Both noses project around normalized height .30–.43; eyes and brows
 * are separate authored meshes above this region. Work in normalized
 * head coordinates so the result is independent of character scale. */
export function facialProfileDeltaZ(x01:number,h:number,z01:number,weight:number,archetype:Archetype):number{
  const influence=smooth(weight,.65,.95)*smooth(z01,.70,.90);
  const central=1-smooth(Math.abs(x01),.12,.32);
  const nose=band(h,.275,.32,.375,.435)*central;
  const mouth=band(h,.155,.195,.235,.275)*(1-smooth(Math.abs(x01),.22,.46));
  // Dimensionless displacement, multiplied by head height by caller.
  const delta = influence*(nose*(archetype==="POWER"?.018:-.024)+mouth*(archetype==="POWER"?.004:.009));
  return delta === 0 ? 0 : delta;
}

/** Continuous hairline: protect the forehead and eyes while extending the
 * under-hair color down the back and temples. No vertex threshold stripe. */
export function scalpCoverage(x01:number,h:number,z01:number,weight:number,archetype:Archetype):number{
  const front=smooth(z01,.28,.77);
  const temple=smooth(Math.abs(x01),.52,.88)*(1-smooth(z01,.75,.96));
  const part=archetype==="POWER" ? .018*x01 : -.022*x01;
  const line=.38+.32*front-.065*temple+part*front;
  return smooth(weight,.43,.80)*smooth(h,line-.022,line+.022);
}

/** Shape actual scalp vertices into a continuous fitted hair volume.
 * The coverage mask feathers toward zero at the hairline, while broad
 * swept/parted ridges add silhouette without separate intersecting spheres.
 * Return a fraction of the measured head height. */
export function scalpVolume(x01:number,h:number,z01:number,weight:number,archetype:Archetype):number{
  const coverage=scalpCoverage(x01,h,z01,weight,archetype);
  const crown=smooth(h,.40,.88);
  const flow=archetype==="POWER" ? x01+z01*.65 : Math.abs(x01-.12)-z01*.32;
  const ridge=.75+.25*Math.cos(flow*11);
  // Geometry (unlike pigment) must fade to zero at the Head-weight cutoff.
  return smooth(weight,.65,.95)*coverage*coverage*(.018+crown*(archetype==="POWER"?.043:.035))*ridge;
}

export function profilePosition(
  p:THREE.Vector3,b:HeadBounds,weight:number,archetype:Archetype,jaw:(x:number,center:number,half:number,h:number,w:number,a:Archetype)=>number,
  target=new THREE.Vector3(),
):THREE.Vector3{
  const height=b.maxY-b.minY, depth=b.maxZ-b.minZ;
  if(!(height>1e-5&&depth>1e-5&&b.halfWidth>1e-5&&weight>.65)) return target.copy(p);
  const h=(p.y-b.minY)/height, x01=(p.x-b.centerX)/b.halfWidth, z01=(p.z-b.minZ)/depth;
  const hair = height*scalpVolume(x01,h,z01,weight,archetype);
  const dx=x01, dy=(h-.48)*1.9, dz=(z01-.50)*2;
  const inv=1/Math.max(1e-5,Math.hypot(dx,dy,dz));
  return target.set(
    jaw(p.x,b.centerX,b.halfWidth,h,weight,archetype)+hair*dx*inv,
    p.y+hair*dy*inv,
    p.z+height*facialProfileDeltaZ(x01,h,z01,weight,archetype)+hair*dz*inv,
  );
}

/** Transform authored normals by the local inverse-transpose Jacobian rather
 * than welding the asset's deliberately split UV/normal seams. One-time load. */
export function profileNormal(
  p:THREE.Vector3,n:THREE.Vector3,b:HeadBounds,weight:number,archetype:Archetype,jaw:Parameters<typeof profilePosition>[4],
  target=new THREE.Vector3(),
):THREE.Vector3{
  const eps=Math.max(1e-6,(b.maxY-b.minY)*.0005);
  const derivative=(axis:"x"|"y"|"z")=>{
    const plus=p.clone(),minus=p.clone();
    plus[axis]+=eps;minus[axis]-=eps;
    return profilePosition(plus,b,weight,archetype,jaw).sub(profilePosition(minus,b,weight,archetype,jaw)).multiplyScalar(.5/eps);
  };
  const x=derivative("x"),y=derivative("y"),z=derivative("z");
  const jac=new THREE.Matrix3().set(x.x,y.x,z.x,x.y,y.y,z.y,x.z,y.z,z.z);
  if(Math.abs(jac.determinant())<.01) return target.copy(n);
  return target.copy(n).applyMatrix3(jac.invert().transpose()).normalize();
}
