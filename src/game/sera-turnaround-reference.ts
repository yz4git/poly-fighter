import * as THREE from "three";
const smooth=THREE.MathUtils.smoothstep;
export const SERA_REFERENCE_VERSION="SERA_TURNAROUND_V3";
const BLUE=new THREE.Color(0x193cb7), STEEL=new THREE.Color(0xc6cbd7);

export interface ReferenceRegion {skin:number;blue:number;dark:number;}

/** Calibrated to the supplied female UBC GLB rest-space coordinates:
 * crown 1.767, waist 1.05–1.16, chest 1.25–1.48, upper thighs .73–.87.
 * Face and neck are still handled by the existing facial pipeline. */
export function seraReferenceRegion(x:number,y:number,z:number,head:number,arm:number,thigh:number,torso:number,calf=0,foot=0):ReferenceRegion{
  const ax=Math.abs(x);
  const body=(1-smooth(ax,.15,.205))*smooth(torso,.18,.60);
  const midriff=body*smooth(y,1.065,1.095)*(1-smooth(y,1.195,1.225));
  const shoulder=smooth(arm,.22,.70)*(1-smooth(ax,.245,.29))*smooth(ax,.145,.18);
  const leg=smooth(thigh,.45,.85)*smooth(y,.70,.755)*(1-smooth(y,.84,.90));
  const fingertips=smooth(arm,.5,.9)*smooth(ax,.705,.739);
  const skin=Math.max(midriff,shoulder,leg,fingertips)* (1-smooth(head,.20,.50));
  const top=body*smooth(y,1.215,1.25)*(1-smooth(y,1.48,1.51));
  const side=smooth(ax,.060,.105);
  const back=1-smooth(z,-.045,.035);
  const waist=body*smooth(y,1.00,1.025)*(1-smooth(y,1.075,1.095));
  const shin=smooth(calf,.22,.75)*smooth(z,-.060,-.018)*smooth(y,.08,.22)*(1-smooth(Math.abs(ax-.115),.018,.045));
  const toe=smooth(foot,.25,.8)*smooth(z,-.025,.055);
  const blue=Math.max(top*Math.max(side,back),waist,shin,toe);
  const dark=Math.max(top*(1-Math.max(side,back)),smooth(arm,.3,.8)*smooth(ax,.27,.34),smooth(thigh,.2,.7)*(1-leg),smooth(calf+foot,.25,.75));
  return {skin,blue:blue*(1-skin),dark:dark*(1-skin)};
}

/** Modest correction to the original chest silhouette. Do not change the
 * bone positions, head, neck, abdomen, or arm geometry. */
export function seraReferenceChestZ(x:number,y:number,z:number,torso:number):number{
  const influence=smooth(torso,.45,.90)*(1-smooth(Math.abs(x),.11,.155))*
    smooth(y,1.20,1.26)*(1-smooth(y,1.36,1.43))*smooth(z,.055,.105);
  return z-.018*influence;
}

/** Reference's tapered chin and defined cheek silhouette. Protect the
 * midline, eyelid band and neck transition. This is a bounded deformation
 * of the existing face, not a replacement of its facial topology. */
export function seraReferenceJawX(x:number,center:number,half:number,h:number,weight:number):number{
  if(!(half>1e-5))return x;
  const lateral=smooth(Math.abs(x-center)/half,.26,.75);
  const jaw=smooth(h,.08,.19)*(1-smooth(h,.37,.49));
  const influence=smooth(weight,.65,.95);
  return x-(x-center)*lateral*jaw*influence*.16;
}

type P=readonly [number,number,number];
type W=readonly [string,number,string?,number?];
/** Real garment geometry in the female GLB's bind space. The apron is split
 * into front/back left/right panels with a center gap; each hem follows its
 * corresponding thigh and blends to pelvis at the waistband. */
export function buildSeraReferenceGarment(boneNames:readonly string[]):THREE.BufferGeometry|null{
  const ids=new Map(boneNames.map((n,i)=>[n.toLowerCase(),i]));
  for(const n of ["pelvis","spine_03","neck_01","thigh_l","thigh_r","lowerarm_l","lowerarm_r","calf_l","calf_r"])if(!ids.has(n))return null;
  const pos:number[]=[], colors:number[]=[], joints:number[]=[], weights:number[]=[], ix:number[]=[];
  function vertex(p:P,c:THREE.Color,w:W){
    const i=pos.length/3;
    pos.push(...p);colors.push(c.r,c.g,c.b);
    joints.push(ids.get(w[0])!,w[2]?ids.get(w[2])!:0,0,0);weights.push(w[1],w[3]??0,0,0);
    return i;
  }
  // Two-sided, deliberately faceted folded fabric with no rigid pelvis block.
  for(const sign of [-1,1]){
    const thigh=sign>0?"thigh_l":"thigh_r";
    for(const back of [false,true]){
      const rows=[
        // Front/back depths calibrated to measured x/y bands of the actual GLB.
        // Curved outer edges keep the apron close instead of forming a box.
        {y:1.065,inner:.006,outer:.137,front:[.105,.101,.075],rear:[-.148,-.147,-.125],w:0},
        {y:1.015,inner:.009,outer:.154,front:[.104,.100,.084],rear:[-.172,-.176,-.146],w:.35},
        {y:.920,inner:.013,outer:.150,front:[.098,.108,.098],rear:[-.179,-.178,-.150],w:.94},
        {y:.810,inner:.017,outer:.143,front:[.087,.108,.102],rear:[-.116,-.130,-.130],w:1},
        {y:.680,inner:.022,outer:.138,front:[.067,.080,.079],rear:[-.110,-.128,-.128],w:1},
      ];
      const start=pos.length/3;
      for(let j=0;j<rows.length;j++){
        const r=rows[j];
        for(let k=0;k<3;k++){
          const t=k/2,x=sign*THREE.MathUtils.lerp(r.inner,r.outer,t);
          const z=(back?r.rear:r.front)[k];
          const y=r.y+(j===rows.length-1?(k===2?.055:0):0);
          const color=BLUE.clone().multiplyScalar(k===1?1.07:k===2?.74:.93);
          vertex([x,y,z],color,["pelvis",1-r.w,thigh,r.w]);
        }
      }
      for(let j=0;j<rows.length-1;j++)for(let k=0;k<2;k++){
        const a=start+j*3+k,b=a+1,c=a+3,d=c+1;
        if((sign>0)!==back)ix.push(a,c,b,b,c,d);else ix.push(a,b,c,b,d,c);
      }
    }
  }
  // Fitted blue waistband with a faceted outer ring.
  const beltStart=pos.length/3, beltSegments=12;
  for(let row=0;row<2;row++)for(let i=0;i<beltSegments;i++){
    const angle=i*Math.PI*2/beltSegments;
    vertex([Math.sin(angle)*(row?.143:.165),row?1.065:1.017,-.033+Math.cos(angle)*(row?.120:.140)],
      BLUE.clone().multiplyScalar(row?1.08:.88),["pelvis",1]);
  }
  for(let i=0;i<beltSegments;i++){
    const a=beltStart+i,b=beltStart+(i+1)%beltSegments,c=a+beltSegments,d=b+beltSegments;
    ix.push(a,c,b,b,c,d);
  }
  // Open-front standing collar: keep the jaw/face unobstructed.
  const start=pos.length/3, segments=12;
  for(let row=0;row<2;row++)for(let i=0;i<=segments;i++){
    const angle=(.25+1.5*i/segments)*Math.PI;
    const x=Math.sin(angle)*(row?.073:.090);
    const z=-.043+Math.cos(angle)*(row?.066:.087);
    const y=row?1.548-.025*Math.max(0,Math.cos(angle)):1.469;
    vertex([x,y,z],BLUE.clone().multiplyScalar(i%3===0?.82:1.04),["spine_03",row?.18:.86,"neck_01",row?.82:.14]);
  }
  for(let i=0;i<segments;i++){
    const a=start+i,b=a+1,c=a+segments+1,d=c+1;ix.push(a,c,b,b,c,d);
  }
  // Silver tapered forearm armor, aligned to the measured T-pose arm.
  for(const sign of [-1,1]){
    const bone=sign>0?"lowerarm_l":"lowerarm_r";
    const start=pos.length/3;
    const points:P[]=[[sign*.414,1.417,.007],[sign*.468,1.465,.009],[sign*.603,1.451,.010],[sign*.629,1.419,.009],[sign*.556,1.384,.006],[sign*.515,1.423,.032]];
    for(let i=0;i<points.length;i++)vertex(points[i],STEEL.clone().multiplyScalar(i===5?1.12:i%2?.78:.93),[bone,1]);
    for(let i=0;i<5;i++)ix.push(start+i,start+(i+1)%5,start+5);
  }
  // Low-profile blue shin guards, sampled from the measured female calf
  // front envelope at each height. No rigid foot caps or floating boxes.
  for(const sign of [-1,1]){
    const bone=sign>0?"calf_l":"calf_r", start=pos.length/3;
    const rows=[
      {y:.13,x:.123,w:.016,z:-.030},
      {y:.23,x:.123,w:.019,z:-.034},
      {y:.35,x:.116,w:.024,z:-.016},
      {y:.45,x:.110,w:.030,z:.008},
      {y:.485,x:.105,w:.020,z:.020},
    ];
    for(const r of rows)for(let k=-1;k<=1;k++){
      vertex([sign*(r.x+k*r.w),r.y,r.z+(k===0?.012:0)],BLUE.clone().multiplyScalar(k===0?1.08:.77),[bone,1]);
    }
    for(let j=0;j<rows.length-1;j++)for(let k=0;k<2;k++){
      const a=start+j*3+k,b=a+1,c=a+3,d=c+1;
      if(sign>0)ix.push(a,b,c,b,d,c);else ix.push(a,c,b,b,c,d);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
  g.setAttribute("skinIndex",new THREE.Uint16BufferAttribute(joints,4));
  g.setAttribute("skinWeight",new THREE.Float32BufferAttribute(weights,4));
  g.setIndex(ix);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
  g.userData.reference=SERA_REFERENCE_VERSION;
  return g;
}

export function attachSeraReferenceGarment(body:THREE.SkinnedMesh):THREE.SkinnedMesh|null{
  if(body.userData.seraReferenceGarment||!body.parent)return null;
  const g=buildSeraReferenceGarment(body.skeleton.bones.map(b=>b.name));
  if(!g)return null;
  const material=new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:.68,metalness:.06,side:THREE.DoubleSide});
  const garment=new THREE.SkinnedMesh(g,material);
  garment.name="sera-reference-skinned-collar-apron-guards";
  garment.position.copy(body.position);garment.quaternion.copy(body.quaternion);garment.scale.copy(body.scale);
  garment.bindMode=body.bindMode;
  garment.bind(body.skeleton,body.bindMatrix);
  garment.frustumCulled=false;
  garment.userData.seraReferenceLayer=true;
  body.parent.add(garment);
  body.userData.seraReferenceGarment=true;
  return garment;
}
