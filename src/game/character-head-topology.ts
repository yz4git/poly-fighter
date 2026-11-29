import * as THREE from "three";

type Attr=THREE.BufferAttribute|THREE.InterleavedBufferAttribute;
function component(a:Attr,i:number,j:number):number {
  if(j===0)return a.getX(i);
  if(j===1)return a.getY(i);
  if(j===2)return a.getZ(i);
  return a.getW(i);
}

/** Refine the existing rigidly Head-weighted surface, not its rig.
 * A midpoint is shared across adjacent indexed triangles. Geometrically
 * coincident edges at UV seams are always split together; normals and UVs
 * remain separately authored on each side of the seam. Mixed neck weights
 * are left intact. No morph targets or partial draw ranges are supported. */
export function refineRigidHeadGeometry(source:THREE.BufferGeometry,rigidHead:(vertex:number)=>boolean):THREE.BufferGeometry|null {
  const position=source.getAttribute("position"), index=source.index;
  if(!position||!index||index.count%3!==0||Object.keys(source.morphAttributes).length
    ||source.drawRange.start!==0||source.drawRange.count!==Infinity)return null;
  const attributes=Object.entries(source.attributes);
  if(attributes.some(([,a])=>a.count!==position.count||a.itemSize>4))return null;
  const selected=Array.from({length:position.count},(_,i)=>rigidHead(i));
  if(!selected.some(Boolean))return null;
  const keys=Array.from({length:position.count},(_,i)=>[position.getX(i),position.getY(i),position.getZ(i)].map(x=>Math.round(x*1e6)).join(","));
  const key=(a:number,b:number)=>keys[a]<keys[b]?keys[a]+"|"+keys[b]:keys[b]+"|"+keys[a];
  const eligible=new Map<string,boolean>();
  for(let i=0;i<index.count;i+=3){
    const t=[index.getX(i),index.getX(i+1),index.getX(i+2)];
    for(let j=0;j<3;j++){
      const a=t[j],b=t[(j+1)%3],k=key(a,b);
      eligible.set(k,(eligible.get(k)??true)&&selected[a]&&selected[b]&&keys[a]!==keys[b]);
    }
  }
  if(![...eligible.values()].some(Boolean))return null;
  const data=new Map(attributes.map(([name,a])=>[name,Array.from({length:a.count*a.itemSize},(_,i)=>component(a,Math.floor(i/a.itemSize),i%a.itemSize))]));
  const mids=new Map<string,number>();
  let count=position.count;
  function midpoint(a:number,b:number):number {
    if(!eligible.get(key(a,b)))return -1;
    const k=a<b?a+":"+b:b+":"+a;
    const existing=mids.get(k);
    if(existing!==undefined)return existing;
    const next=count++;
    mids.set(k,next);
    for(const [name,attr] of attributes){
      const values=data.get(name)!;
      const v=Array.from({length:attr.itemSize},(_,j)=>{
        const va=component(attr,a,j);
        return name==="skinIndex"||name==="skinWeight"?va:(va+component(attr,b,j))*.5;
      });
      if(name==="normal"||name==="tangent"){
        const length=Math.hypot(v[0],v[1],v[2]);
        if(length>1e-8)for(let j=0;j<3;j++)v[j]/=length;
        else for(let j=0;j<3;j++)v[j]=component(attr,a,j);
        if(name==="tangent"&&v.length===4)v[3]=component(attr,a,3);
      }
      values.push(...v);
    }
    return next;
  }
  const result=new THREE.BufferGeometry(), triangles:number[]=[];
  const groups=source.groups.length?source.groups:[{start:0,count:index.count,materialIndex:0}];
  // Require ordinary contiguous GLTF primitive groups to avoid losing faces.
  let end=0;
  for(const g of groups){if(g.start!==end||g.count%3!==0)return null;end+=g.count;}
  if(end!==index.count)return null;
  for(const g of groups){
    const start=triangles.length;
    for(let i=g.start;i<g.start+g.count;i+=3){
      let a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2);
      let ab=midpoint(a,b),bc=midpoint(b,c),ca=midpoint(c,a);
      const n=Number(ab>=0)+Number(bc>=0)+Number(ca>=0);
      if(n===0){triangles.push(a,b,c);continue;}
      if(n===3){triangles.push(a,ab,ca,ab,b,bc,ca,bc,c,ab,bc,ca);continue;}
      // Rotate triangle labels, never reverse their winding.
      if(n===1){
        if(ab<0){if(bc>=0){[a,b,c]=[b,c,a];ab=bc;}else{[a,b,c]=[c,a,b];ab=ca;}}
        triangles.push(a,ab,c,ab,b,c);continue;
      }
      if(ab<0){[a,b,c]=[b,c,a];[ab,bc,ca]=[bc,ca,ab];}
      else if(bc<0){[a,b,c]=[c,a,b];[ab,bc,ca]=[ca,ab,bc];}
      triangles.push(ab,b,bc,a,ab,c,ab,bc,c);
    }
    if(source.groups.length)result.addGroup(start,triangles.length-start,g.materialIndex);
  }
  for(const [name,attr] of attributes){
    const values=data.get(name)!;
    result.setAttribute(name,name==="skinIndex"?new THREE.Uint16BufferAttribute(values,attr.itemSize):new THREE.Float32BufferAttribute(values,attr.itemSize));
  }
  result.setIndex(triangles);
  result.name=source.name;
  result.userData={...source.userData,headRefinement:{addedVertices:count-position.count,addedTriangles:(triangles.length-index.count)/3}};
  result.computeBoundingBox();result.computeBoundingSphere();
  return result;
}
