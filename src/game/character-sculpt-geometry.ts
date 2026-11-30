import * as THREE from "three";

/** Small, closed, faceted meshes in normalized fighter-root units. All extents
 * stay inside the original accessory envelope; no skeleton or hitbox changes. */
type Ring = { y: number; width: number; depth: number; x?: number; z?: number };
function loft(rings: Ring[], outline: readonly (readonly [number,number])[]): THREE.BufferGeometry {
  const positions: number[] = [], indices: number[] = [];
  const n = outline.length;
  for (const ring of rings) {
    for (const [x,z] of outline) positions.push((ring.x ?? 0) + x * ring.width / 2, ring.y, (ring.z ?? 0) + z * ring.depth / 2);
  }
  for (let j=0;j<rings.length-1;j++) for (let i=0;i<n;i++) {
    const a=j*n+i, b=j*n+(i+1)%n, c=a+n, d=b+n;
    indices.push(a,c,d,a,d,b);
  }
  const first=rings[0], last=rings[rings.length-1];
  const bottom=positions.length/3;
  positions.push(first.x??0,first.y,first.z??0);
  const top=positions.length/3;
  positions.push(last.x??0,last.y,last.z??0);
  for(let i=0;i<n;i++) {
    const next=(i+1)%n, off=(rings.length-1)*n;
    indices.push(bottom,i,next,top,off+next,off+i);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}

const OCTAGON = [[1,.72],[.72,1],[-.72,1],[-1,.72],[-1,-.72],[-.72,-1],[.72,-1],[1,-.72]] as const;
const HAIR = Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)] as const);

/** Curved tapered lock with a broad root, shaped midsection and narrow tip.
 * Use the original blade dimensions/offsets so existing outfits remain fitted. */
export function sculptedHairLock(width:number,height:number,depth:number,tipOffset=0):THREE.BufferGeometry {
  return loft([
    {y:-height/2,width:width*.88,depth:depth*.82},
    {y:-height*.24,width,depth,x:tipOffset*.12,z:depth*.05},
    {y:height*.10,width:width*.70,depth:depth*.91,x:tipOffset*.42,z:depth*.045},
    {y:height*.35,width:width*.33,depth:depth*.54,x:tipOffset*.78},
    {y:height/2,width:width*.045,depth:depth*.08,x:tipOffset},
  ],HAIR);
}

/** Chamfered outer edges and a recessed bevel ring produce actual geometry
 * highlights, rather than shading tricks or extra overlapping primitive boxes. */
export function sculptedPanel(width:number,height:number,depth:number,topScale=1,bottomScale=1):THREE.BufferGeometry {
  const bevel=Math.min(height*.12,depth*.45,width*.10);
  return loft([
    {y:-height/2,width:width*bottomScale*.88,depth:depth*.68},
    {y:-height/2+bevel,width:width*bottomScale,depth},
    {y:height/2-bevel,width:width*topScale,depth},
    {y:height/2,width:width*topScale*.88,depth:depth*.68},
  ],OCTAGON);
}


/** A low-poly scalp shell sculpted along swept or side-parted flow lines.
 * It replaces the old round cap, retaining the same radius and bone anchor. */
export function sculptedHairCap(radius:number, style:"SWEPT"|"PARTED"):THREE.BufferGeometry {
  const geometry=new THREE.IcosahedronGeometry(radius,2);
  const position=geometry.getAttribute("position");
  for(let i=0;i<position.count;i++){
    const x=position.getX(i)/radius,y=position.getY(i)/radius,z=position.getZ(i)/radius;
    const crown=Math.max(0,y);
    const flow=style==="SWEPT" ? Math.sin((x+z*.65)*12) : Math.cos((x-z*.32)*14);
    const ridge=1+crown*(.035+.026*flow);
    const sweep=style==="SWEPT" ? -.045 : .025;
    position.setXYZ(i,radius*(x*ridge+sweep*crown*crown),radius*y*ridge,radius*(z*ridge-.028*crown));
  }
  position.needsUpdate=true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  return geometry;
}


/** One continuous ponytail in canonical head-anchor units. The upper ring
 * starts inside the fitted rear scalp; the centerline sweeps backward
 * and then falls, with a taper rather than overlapping disconnected locks.
 * Ascending ring order keeps the closed loft's outward winding. */
export function sculptedPonytail():THREE.BufferGeometry {
  return loft([
    {y:-.112,width:.003,depth:.003,x:-.009,z:-.176},
    {y:-.092,width:.012,depth:.011,x:-.006,z:-.172},
    {y:-.063,width:.020,depth:.018,x:-.002,z:-.159},
    {y:-.033,width:.026,depth:.024,x:.003,z:-.142},
    {y:.001,width:.031,depth:.028,x:.005,z:-.119},
    {y:.033,width:.034,depth:.029,x:.004,z:-.092},
    {y:.062,width:.031,depth:.026,x:.003,z:-.067},
    {y:.083,width:.023,depth:.021,x:.002,z:-.051},
    {y:.094,width:.014,depth:.016,x:.001,z:-.043},
  ],HAIR);
}


/** High tied ponytail inspired by the front/side/back turnaround.
 * A raised bend at the tie, wider midsection, and descending tapered tail. */
export function sculptedReferencePonytail():THREE.BufferGeometry {
  return loft([
    {y:-.168,width:.004,depth:.005,x:.007,z:-.112},
    {y:-.137,width:.022,depth:.021,x:.005,z:-.117},
    {y:-.101,width:.034,depth:.033,x:.001,z:-.114},
    {y:-.057,width:.043,depth:.041,x:-.001,z:-.105},
    {y:-.010,width:.049,depth:.046,x:-.001,z:-.091},
    {y:.035,width:.050,depth:.044,x:0,z:-.080},
    {y:.073,width:.048,depth:.038,x:.001,z:-.070},
    {y:.108,width:.040,depth:.033,x:.001,z:-.055},
    {y:.127,width:.029,depth:.025,x:0,z:-.038},
  ],HAIR);
}
