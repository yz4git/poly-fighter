import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { installSeraReferenceSurface,SERA_SURFACE_VERSION } from "../src/game/sera-reference-surface";

test("reference shader preserves existing PBR chunks and uses private rest-space attributes",()=>{
  const m=new THREE.MeshStandardMaterial();
  const base=m.customProgramCacheKey();
  installSeraReferenceSurface(m,new THREE.Color(0xe2ac86));
  const key=m.customProgramCacheKey();
  assert.notEqual(key,base);
  assert.equal(m.userData.seraSurface,SERA_SURFACE_VERSION);
  installSeraReferenceSurface(m,new THREE.Color(0xe2ac86));
  assert.equal(m.customProgramCacheKey(),key);
  const shader={
    uniforms:{},
    vertexShader:"#include <common>\n#include <begin_vertex>",
    fragmentShader:"#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>",
  } as Parameters<typeof m.onBeforeCompile>[0];
  m.onBeforeCompile(shader,{} as THREE.WebGLRenderer);
  assert.match(shader.vertexShader,/vSeraRest=pfSeraRest/);
  assert.match(shader.vertexShader,/vSeraRegion=pfSeraRegion/);
  assert.match(shader.fragmentShader,/fwidth\(distance\)/);
  assert.match(shader.fragmentShader,/diffuseColor.rgb=mix\(garment,diffuseColor.rgb,head\)/);
  assert.match(shader.fragmentShader,/#include <roughnessmap_fragment>/);
  assert.ok(shader.uniforms.pfSeraSkin.value instanceof THREE.Color);
  m.dispose();
});
