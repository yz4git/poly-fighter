import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { facialProfileDeltaZ, scalpCoverage, profilePosition, profileNormal } from "../src/game/character-head-profile";
import { sculptHeadLateralX } from "../src/game/quaternius-outfit-skin";

test("measured face profile distinguishes nose and lips while protecting eye band", () => {
  for (const a of ["POWER","SPEED"] as const) {
    assert.equal(facialProfileDeltaZ(0,.52,1,1,a),0);
    assert.equal(facialProfileDeltaZ(0,.33,.3,1,a),0);
    assert.equal(facialProfileDeltaZ(0,.33,1,.3,a),0);
    assert.equal(facialProfileDeltaZ(.8,.33,1,1,a),0);
    assert.ok(facialProfileDeltaZ(0,.21,1,1,a)>0);
  }
  assert.ok(facialProfileDeltaZ(0,.34,1,1,"POWER")>0);
  assert.ok(facialProfileDeltaZ(0,.34,1,1,"SPEED")<0);
});

test("hairline follows the scalp and protects frontal eyes", () => {
  for (const a of ["POWER","SPEED"] as const) {
    assert.equal(scalpCoverage(0,.52,1,1,a),0);
    assert.equal(scalpCoverage(0,.52,0,1,a),1);
    assert.equal(scalpCoverage(0,.95,.5,1,a),1);
    assert.equal(scalpCoverage(0,.95,.5,.1,a),0);
    for(let h=0;h<=1;h+=.01){
      const c=scalpCoverage(.3,h,.8,1,a);
      assert.ok(c>=0&&c<=1);
      assert.ok(Math.abs(c-scalpCoverage(.3,h+.00001,.8,1,a))<.001);
    }
  }
});

test("profile deformation and normal transport stay finite and preserve unaffected surfaces",()=>{
  const b={minY:1.53809,maxY:1.76664,centerX:0,halfWidth:.089,minZ:-.113,maxZ:.112};
  const source=new THREE.Vector3(0,b.minY+.34*(b.maxY-b.minY),.112);
  const n=new THREE.Vector3(0,0,1);
  const next=profilePosition(source,b,1,"SPEED",sculptHeadLateralX);
  assert.ok(next.z<source.z&&source.z-next.z<.006);
  const normal=profileNormal(source,n,b,1,"SPEED",sculptHeadLateralX);
  assert.ok(Math.abs(normal.length()-1)<1e-6);
  assert.ok(normal.toArray().every(Number.isFinite));
  assert.deepEqual(profilePosition(source,b,.2,"SPEED",sculptHeadLateralX).toArray(),source.toArray());
  const eye=new THREE.Vector3(.02,b.minY+.54*(b.maxY-b.minY),.078);
  assert.deepEqual(profilePosition(eye,b,1,"SPEED",sculptHeadLateralX).toArray(),eye.toArray());
});
