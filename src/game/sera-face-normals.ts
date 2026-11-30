import * as THREE from "three";

/** Blend area-weighted geometric normals across coincident head vertices.
 * Preserve UVs, indices and every skin weight; only modify the normal
 * attribute of the private body geometry. Keep hard creases (including
 * mouth/eye socket surfaces) whose face normals oppose the authored normal. */
export function smoothSeraFaceNormals(geometry:THREE.BufferGeometry,headWeights:ArrayLike<number>):number{
  const p=geometry.getAttribute("position"),n=geometry.getAttribute("normal"),ix=geometry.index;
  if(!p||!n||!ix||headWeights.length!==p.count||n.count!==p.count)return 0;
  const keys=Array.from({length:p.count},(_,i)=>[p.getX(i),p.getY(i),p.getZ(i)].map(v=>Math.round(v*1e5)).join(","));
  const faces=new Map<string,THREE.Vector3[]>();
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),ab=new THREE.Vector3(),ac=new THREE.Vector3();
  for(let i=0;i<ix.count;i+=3){
    const ids=[ix.getX(i),ix.getX(i+1),ix.getX(i+2)];
    if(!ids.some(j=>headWeights[j]>.65))continue;
    a.fromBufferAttribute(p,ids[0]);b.fromBufferAttribute(p,ids[1]);c.fromBufferAttribute(p,ids[2]);
    const area=ab.subVectors(b,a).cross(ac.subVectors(c,a));
    if(area.lengthSq()<1e-16)continue;
    for(const k of new Set(ids.filter(j=>headWeights[j]>.65).map(j=>keys[j]))){
      const group=faces.get(k)??[];
      group.push(area.clone());faces.set(k,group);
    }
  }
  const original=new THREE.Vector3(),sum=new THREE.Vector3(),direction=new THREE.Vector3();
  let changed=0;
  for(let i=0;i<p.count;i++){
    if(headWeights[i]<=.65)continue;
    const group=faces.get(keys[i]);if(!group?.length)continue;
    original.fromBufferAttribute(n,i).normalize();
    if(original.lengthSq()<.5)continue;
    sum.set(0,0,0);
    for(const face of group){
      direction.copy(face).normalize();
      if(direction.dot(original)>.35)sum.add(face);
    }
    if(sum.lengthSq()<1e-16)continue;
    const strength=.85*THREE.MathUtils.smoothstep(headWeights[i],.65,.95);
    direction.copy(original).lerp(sum.normalize(),strength).normalize();
    if(direction.distanceToSquared(original)>1e-10){
      n.setXYZ(i,direction.x,direction.y,direction.z);changed++;
    }
  }
  if(changed)n.needsUpdate=true;
  return changed;
}
