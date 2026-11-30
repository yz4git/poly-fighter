import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { smoothSeraFaceNormals } from "../src/game/sera-face-normals";
import { installSeraReferenceSurface } from "../src/game/sera-reference-surface";

test("coincident head vertices gain coherent shading without moving geometry or changing body normals",()=>{
  const g=new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0, 0,0,0, 1,0,0, 0,-1,.5, 2,0,0, 3,0,0, 2,1,0],3));
  const n=new THREE.Vector3(0,.5,1).normalize();
  g.setAttribute("normal",new THREE.Float32BufferAttribute([0,0,1,0,0,1,0,0,1,n.x,n.y,n.z,n.x,n.y,n.z,n.x,n.y,n.z,0,0,1,0,0,1,0,0,1],3));
  g.setIndex([0,1,2,3,5,4,6,7,8]);
  const before=Array.from(g.attributes.position.array);
  const normals=Array.from(g.attributes.normal.array);
  const changed=smoothSeraFaceNormals(g,[1,1,1,1,1,1,0,0,0]);
  assert.ok(changed>0);
  assert.deepEqual(Array.from(g.attributes.position.array),before);
  assert.deepEqual(Array.from(g.attributes.normal.array).slice(18),normals.slice(18));
  const a=new THREE.Vector3().fromBufferAttribute(g.attributes.normal,0),b=new THREE.Vector3().fromBufferAttribute(g.attributes.normal,3);
  assert.ok(a.distanceTo(b)<.10);
  assert.ok(Math.abs(a.length()-1)<1e-6);
  g.dispose();
});
test("facial shader keeps geometric planes outside the face while using smooth facial normals",()=>{
  const m=new THREE.MeshStandardMaterial();
  installSeraReferenceSurface(m,new THREE.Color(0xe2ac86));
  const shader={uniforms:{},vertexShader:"#include <common>\n#include <begin_vertex>",fragmentShader:"#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_begin>"} as Parameters<typeof m.onBeforeCompile>[0];
  m.onBeforeCompile(shader,{} as THREE.WebGLRenderer);
  assert.match(shader.fragmentShader,/seraPlane=normalize\(cross\(dFdx\(vViewPosition\)/);
  assert.match(shader.fragmentShader,/mix\(seraPlane,normal,0.88\*seraFaceSmooth\)/);
  assert.match(shader.fragmentShader,/nonPerturbedNormal=normal/);
  assert.match(shader.fragmentShader,/#include <normal_fragment_begin>/);
  m.dispose();
});
