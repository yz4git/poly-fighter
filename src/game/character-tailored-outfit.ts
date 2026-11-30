import * as THREE from "three";
import type { FighterDefinition } from "./types";
import type { FighterVisualIdentity } from "./character-visual-identity";

type Archetype=FighterDefinition["archetype"];
export const TAILORED_OUTFIT_VERSION="TAILORED_OUTFIT_V1";
const smooth=THREE.MathUtils.smoothstep;
export interface GarmentBounds {
  centerX:number; halfWidth:number; minY:number; maxY:number;
  centerZ:number; halfDepth:number; height:number;
}

/** Rest-space pattern coordinates, derived from the actual skinned torso. */
export function garmentCoordinate(p:THREE.Vector3,b:GarmentBounds,target=new THREE.Vector3()):THREE.Vector3{
  return target.set((p.x-b.centerX)/Math.max(.001,b.halfWidth),
    (p.y-b.minY)/Math.max(.001,b.maxY-b.minY),
    (p.z-b.centerZ)/Math.max(.001,b.halfDepth));
}

export function garmentMask(torsoWeight:number,skinWeight:number):number{
  return smooth(torsoWeight,.35,.87)*(1-smooth(skinWeight,.08,.36));
}

/** Small radial fit correction on the single skinned body mesh. No rigid
 * overlays or normal-dependent displacement at duplicated UV seams. */
export function tailoredGarmentPosition(p:THREE.Vector3,c:THREE.Vector3,b:GarmentBounds,mask:number,a:Archetype,out=new THREE.Vector3()):THREE.Vector3{
  if(mask<=0||!Number.isFinite(b.height)||b.height<=0)return out.copy(p);
  const y=c.y;
  const body=smooth(y,.03,.19)*(1-smooth(y,.82,.99));
  const hem=smooth(y,.025,.085)*(1-smooth(y,.13,.24));
  const waist=smooth(y,.18,.34)*(1-smooth(y,.49,.72));
  const outward=b.height*mask*body*(.0018+.0024*hem+waist*(a==="POWER"?.003:.0022));
  const dx=c.x,dz=c.z;
  const length=Math.max(1e-5,Math.hypot(dx,dz));
  return out.set(p.x+outward*dx/length,p.y,p.z+outward*dz/length);
}

/** Small shader extension to standard PBR. Rest-space pattern follows skinning. */
export function installTailoredGarmentMaterial(material:THREE.MeshStandardMaterial,archetype:Archetype,identity?:FighterVisualIdentity):void{
  if(material.userData.tailoredOutfit===TAILORED_OUTFIT_VERSION)return;
  const width=(identity?.seamWidth??.38).toFixed(3);
  const slope=(identity?.seamSlope??.10).toFixed(3);
  const trim=(identity?.trimStrength??(archetype==="POWER"?.62:.82)).toFixed(3);
  const roughness=(identity?.fabricRoughness??.86).toFixed(3);
  const oldCompile=material.onBeforeCompile;
  const oldKey=material.customProgramCacheKey();
  material.onBeforeCompile=(shader,renderer)=>{
    oldCompile.call(material,shader,renderer);
    shader.vertexShader=shader.vertexShader.replace("#include <common>",`
      #include <common>
      attribute vec3 pfOutfitCoord;
      attribute vec2 pfOutfitMask;
      varying vec3 vPfOutfit;
      varying vec2 vPfMask;
    `).replace("#include <begin_vertex>",`
      #include <begin_vertex>
      vPfOutfit=pfOutfitCoord;
      vPfMask=pfOutfitMask;
    `);
    shader.fragmentShader=shader.fragmentShader.replace("#include <common>",`
      #include <common>
      varying vec3 vPfOutfit;
      varying vec2 vPfMask;
      float pfLine(float distanceToLine,float width){
        float aa=max(fwidth(distanceToLine),0.001);
        return 1.0-smoothstep(width,width+aa,abs(distanceToLine));
      }
    `).replace("#include <color_fragment>",`
      #include <color_fragment>
      float pfTorso=clamp(vPfMask.x,0.0,1.0);
      float pfFabric=clamp(vPfMask.y,0.0,1.0);
      float pfX=abs(vPfOutfit.x);
      float pfY=vPfOutfit.y;
      float pfFront=smoothstep(0.18,0.62,abs(vPfOutfit.z));
      float pfPanel=pfLine(pfX-(${width}+${slope}*pfY),0.014)*pfFront;
      float pfHem=pfLine(pfY-0.12,0.018);
      float pfShoulder=pfLine(pfY-(0.82-0.12*pfX),0.016)*pfFront;
      float pfSeam=max(pfPanel,max(pfHem,pfShoulder))*pfTorso;
      float pfPiping=pfLine(pfX-(${width}+0.04+${slope}*pfY),0.010)*pfFront*pfTorso;
      diffuseColor.rgb*=1.0-0.32*pfSeam;
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*1.18+vec3(0.025),pfPiping*${trim});
      // Subtle crossed weave, attenuated at a distance to prevent shimmer.
      vec2 pfWeave=vPfOutfit.xy*vec2(72.0,96.0);
      float pfFrequency=max(fwidth(pfWeave.x),fwidth(pfWeave.y));
      float pfThread=sin(pfWeave.x*6.2831853)*sin(pfWeave.y*6.2831853);
      diffuseColor.rgb*=1.0+0.035*pfThread*pfFabric*(1.0-smoothstep(0.15,0.55,pfFrequency));
    `).replace("#include <roughnessmap_fragment>",`
      #include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,${roughness},clamp(vPfMask.y,0.0,1.0));
      roughnessFactor=mix(roughnessFactor,0.54,pfSeam*0.45);
    `);
  };
  material.customProgramCacheKey=()=>oldKey+":"+TAILORED_OUTFIT_VERSION+":"+archetype+":"+(identity?.id??"DEFAULT");
  material.userData.tailoredOutfit=TAILORED_OUTFIT_VERSION;
  material.needsUpdate=true;
}
