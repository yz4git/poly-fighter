import * as THREE from "three";

type Knot=readonly [number,number,number];
/** x/y in the measured female GLB bind space; width is half-width.
 * These ribbons descend diagonally from the crown to the brow, unlike
 * detached cylindrical temple locks. */
const LOCKS:readonly (readonly Knot[])[]=[
  [[.025,1.753,.015],[.005,1.735,.022],[-.019,1.714,.022],[-.037,1.692,.014],[-.052,1.674,.0015]],
  [[.040,1.743,.012],[.026,1.726,.018],[.007,1.705,.021],[-.012,1.686,.013],[-.027,1.675,.0015]],
  [[.052,1.726,.010],[.055,1.708,.014],[.054,1.689,.012],[.063,1.675,.008],[.067,1.663,.0015]],
];

/** Sample the actual sculpted head mesh with a front ray in rest space.
 * All new vertices are on the face surface plus a small hair thickness. */
export function buildSeraFittedFringe(source:THREE.BufferGeometry,headIndex:number):THREE.BufferGeometry|null{
  if(headIndex<0)return null;
  const probeMaterial=new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const probe=new THREE.Mesh(source,probeMaterial);
  probe.updateMatrixWorld(true);
  const ray=new THREE.Raycaster(),origin=new THREE.Vector3(),direction=new THREE.Vector3(0,0,-1);
  const pos:number[]=[],col:number[]=[],indices:number[]=[],joints:number[]=[],weights:number[]=[];
  const base=new THREE.Color(0x292320);
  try{
    for(const lock of LOCKS){
      const start=pos.length/3;
      for(let row=0;row<lock.length;row++){
        const [x,y,w]=lock[row];
        for(let k=-1;k<=1;k++){
          const px=x+k*w;
          origin.set(px,y,.30);ray.set(origin,direction);
          const hit=ray.intersectObject(probe,false)[0];
          // Abort instead of displaying a detached lock if the source changed.
          if(!hit)return null;
          const lift=k===0?.010:.004;
          pos.push(px,y,hit.point.z+lift);
          const c=base.clone().multiplyScalar(k===0?1.22:k===-1?.91:1.02);
          col.push(c.r,c.g,c.b);joints.push(headIndex,0,0,0);weights.push(1,0,0,0);
        }
      }
      for(let row=0;row<lock.length-1;row++)for(let k=0;k<2;k++){
        const a=start+row*3+k,b=a+1,c=a+3,d=c+1;
        indices.push(a,c,b,b,c,d);
      }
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
