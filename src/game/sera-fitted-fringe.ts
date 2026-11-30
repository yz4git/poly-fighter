import * as THREE from "three";

type Knot=readonly [number,number,number];
/** One nonoverlapping, asymmetric fringe surface, in measured female GLB
 * bind space: x, lower hairline y, upper crown y. Diagonal ridges replace
 * the former intersecting ribbons. The outline is explicitly tapered. */
const OUTLINE:readonly Knot[]=[
  [-.067,1.681,1.713],[-.053,1.674,1.734],[-.040,1.687,1.747],
  [-.025,1.677,1.754],[-.010,1.690,1.757],[.008,1.699,1.757],
  [.025,1.708,1.754],[.041,1.690,1.747],[.054,1.678,1.734],[.067,1.665,1.713],
];

/** Sample the actual sculpted head mesh with a front ray in rest space.
 * All new vertices are on the face surface plus a small hair thickness.
 * A single projected grid prevents overlapping triangles in the front view. */
export function buildSeraFittedFringe(source:THREE.BufferGeometry,headIndex:number):THREE.BufferGeometry|null{
  if(headIndex<0)return null;
  const probeMaterial=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const probe=new THREE.Mesh(source,probeMaterial);
  probe.updateMatrixWorld(true);
  const ray=new THREE.Raycaster(),origin=new THREE.Vector3(),direction=new THREE.Vector3(0,0,-1);
  const pos:number[]=[],col:number[]=[],indices:number[]=[],joints:number[]=[],weights:number[]=[];
  const base=new THREE.Color(0x292320);
  try{
    const subdivisions=2,rows=10,stride=rows+1;
    const columns=(OUTLINE.length-1)*subdivisions+1;
    for(let i=0;i<columns;i++){
      const q=Math.min(OUTLINE.length-2,Math.floor(i/subdivisions)),t=i/subdivisions-q;
      const [a,b]=[OUTLINE[q],OUTLINE[q+1]];
      const x=THREE.MathUtils.lerp(a[0],b[0],t);
      const lo=THREE.MathUtils.lerp(a[1],b[1],t);
      const hi=THREE.MathUtils.lerp(a[2],b[2],t);
      for(let k=0;k<=rows;k++){
        const u=k/rows,y=THREE.MathUtils.lerp(lo,hi,u);
        origin.set(x,y,.30);ray.set(origin,direction);
        const hit=ray.intersectObject(probe,false)[0];
        if(!hit)return null;
        const flow=(x+.55*(y-1.71))*85;
        const ridge=Math.sin(flow)**2;
        const lift=.0045+.0045*ridge*Math.sin(Math.PI*u);
        pos.push(x,y,hit.point.z+lift);
        const pigment=base.clone().multiplyScalar(.95+.18*ridge);
        col.push(pigment.r,pigment.g,pigment.b);
        joints.push(headIndex,0,0,0);weights.push(1,0,0,0);
      }
    }
    for(let i=0;i<columns-1;i++)for(let k=0;k<rows;k++){
      const a=i*stride+k,b=a+stride,c=a+1,d=b+1;
      indices.push(a,b,c,c,b,d);
    }
  }finally{probeMaterial.dispose();}
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute("color",new THREE.Float32BufferAttribute(col,3));
  g.setAttribute("skinIndex",new THREE.Uint16BufferAttribute(joints,4));
  g.setAttribute("skinWeight",new THREE.Float32BufferAttribute(weights,4));
  g.setIndex(indices);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
  return g;
}

export function attachSeraFittedFringe(body:THREE.SkinnedMesh):boolean{
  if(!body.parent||body.userData.seraFittedFringe)return false;
  const index=body.skeleton.bones.findIndex(b=>b.name.toLowerCase()==="head");
  const g=buildSeraFittedFringe(body.geometry,index);
  if(!g)return false;
  const hair=new THREE.SkinnedMesh(g,new THREE.MeshStandardMaterial({
    vertexColors:true,flatShading:true,roughness:.83,metalness:0,side:THREE.DoubleSide,
  }));
  hair.name="sera-reference-fitted-fringe";
  hair.position.copy(body.position);hair.quaternion.copy(body.quaternion);hair.scale.copy(body.scale);
  hair.bindMode=body.bindMode;hair.bind(body.skeleton,body.bindMatrix);
  hair.frustumCulled=false;hair.userData.seraReferenceLayer=true;
  body.parent.add(hair);
  body.userData.seraFittedFringe=true;
  return true;
}

/** Keep the authored eyebrow angle but reduce the bulky cross section.
 * Each local x column uses the nearby original min/max as its center. */
export function slimSeraBrows(geometry:THREE.BufferGeometry):void{
  const p=geometry.getAttribute("position");
  if(!p)return;
  const xs=Array.from({length:p.count},(_,i)=>p.getX(i));
  const ys=Array.from({length:p.count},(_,i)=>p.getY(i));
  for(let i=0;i<p.count;i++){
    let lo=ys[i],hi=ys[i];
    for(let j=0;j<p.count;j++){
      if(Math.abs(xs[i]-xs[j])>.0035||Math.sign(xs[i])!==Math.sign(xs[j]))continue;
      lo=Math.min(lo,ys[j]);hi=Math.max(hi,ys[j]);
    }
    const center=(lo+hi)/2;
    p.setY(i,center+(ys[i]-center)*.58);
  }
  p.needsUpdate=true;geometry.computeBoundingBox();geometry.computeBoundingSphere();
}
