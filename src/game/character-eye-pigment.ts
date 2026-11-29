import * as THREE from "three";

/** The supplied CC0 UBC eyeballs are two untextured skinned spheres. Paint a
 * continuous iris and pupil in their existing rest-space geometry, without
 * adding detached eye meshes, textures or draw calls. */
export function eyePigment(radius:number, front:number, iris:THREE.Color, out=new THREE.Color()):THREE.Color {
  const sclera=new THREE.Color(0xe5deda);
  const rim=new THREE.Color(0x242024);
  const pupil=new THREE.Color(0x08090c);
  const mix=THREE.MathUtils.smoothstep;
  out.copy(iris).lerp(rim,mix(radius,.76,.98));
  out.lerp(pupil,1-mix(radius,.42,.57));
  out.lerp(sclera,mix(radius,.96,1.20));
  return out.lerp(sclera,1-mix(front,.65,.92));
}

export function createEyeColors(position:THREE.BufferAttribute|THREE.InterleavedBufferAttribute,iris:THREE.Color):Float32Array|null{
  // UBC rest-space face looks toward +Z; eye pair is symmetric about X=0.
  const halves=[new THREE.Box3(),new THREE.Box3()];
  const p=new THREE.Vector3();
  for(let i=0;i<position.count;i++){
    p.fromBufferAttribute(position,i);halves[p.x<0?0:1].expandByPoint(p);
  }
  if(halves.some(b=>b.isEmpty())) return null;
  const centers=halves.map(b=>b.getCenter(new THREE.Vector3()));
  const sizes=halves.map(b=>b.getSize(new THREE.Vector3()));
  if(sizes.some(s=>Math.min(s.x,s.y,s.z)<1e-6)) return null;
  const colors=new Float32Array(position.count*3), color=new THREE.Color();
  for(let i=0;i<position.count;i++){
    p.fromBufferAttribute(position,i);
    const side=p.x<0?0:1, c=centers[side], s=sizes[side];
    // The measured corneal poles lie near the two sphere centers.
    // Slightly larger than the innermost radial ring for readable eyes.
    const dx=(p.x-c.x)/(s.x*.235),dy=(p.y-c.y)/(s.y*.235);
    const r=Math.hypot(dx,dy);
    const front=(p.z-halves[side].min.z)/s.z;
    eyePigment(r,front,iris,color).toArray(colors,i*3);
  }
  return colors;
}
