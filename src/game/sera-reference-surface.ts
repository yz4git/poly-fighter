import * as THREE from "three";

export const SERA_SURFACE_VERSION="SERA_REFERENCE_SURFACE_V2";

/** Evaluate the outfit in original (unposed) mesh coordinates at each pixel,
 * rather than interpolating mixed skin/garment colors across long triangles.
 * The head retains the existing authored scalp and facial pigment. */
export function installSeraReferenceSurface(material:THREE.MeshStandardMaterial,skin:THREE.Color):void{
  if(material.userData.seraSurface===SERA_SURFACE_VERSION)return;
  const baseCompile=material.onBeforeCompile;
  const key=material.customProgramCacheKey();
  const skinColor=skin.clone();
  material.onBeforeCompile=(shader,renderer)=>{
    baseCompile.call(material,shader,renderer);
    shader.uniforms.pfSeraSkin={value:skinColor};
    shader.uniforms.pfSeraBlue={value:new THREE.Color(0x193cb7)};
    shader.uniforms.pfSeraBlack={value:new THREE.Color(0x202127)};
    shader.vertexShader=shader.vertexShader.replace("#include <common>",`
      #include <common>
      attribute vec3 pfSeraRest;
      attribute vec4 pfSeraRegion;
      varying vec3 vSeraRest;
      varying vec4 vSeraRegion;
    `).replace("#include <begin_vertex>",`
      #include <begin_vertex>
      vSeraRest=pfSeraRest;
      vSeraRegion=pfSeraRegion;
    `);
    shader.fragmentShader=shader.fragmentShader.replace("#include <common>",`
      #include <common>
      uniform vec3 pfSeraSkin;
      uniform vec3 pfSeraBlue;
      uniform vec3 pfSeraBlack;
      varying vec3 vSeraRest;
      varying vec4 vSeraRegion;
      float seraEdge(float distance){
        float aa=clamp(fwidth(distance),0.0008,0.008);
        return smoothstep(-aa,aa,distance);
      }
    `).replace("#include <color_fragment>",`
      #include <color_fragment>
      float sx=abs(vSeraRest.x), sy=vSeraRest.y, sz=vSeraRest.z;
      float arm=seraEdge(vSeraRegion.y-0.42);
      float torso=seraEdge(vSeraRegion.z-0.30)*(1.0-arm);
      float leg=seraEdge(vSeraRegion.w-0.45);
      float belly=torso*seraEdge(sy-1.070)*seraEdge(1.225-sy);
      float shoulder=arm*seraEdge(0.283-sx);
      float fingers=arm*seraEdge(sx-0.705);
      float thigh=leg*seraEdge(sy-0.744)*seraEdge(0.860-sy);
      float exposed=max(max(belly,shoulder),max(fingers,thigh));
      float top=torso*seraEdge(sy-1.225)*seraEdge(1.495-sy);
      float frontInsert=seraEdge(0.073+0.14*(1.48-sy)-sx)*seraEdge(sz+0.008);
      float belt=torso*seraEdge(sy-1.018)*seraEdge(1.070-sy);
      float shin=seraEdge(sy-0.10)*seraEdge(0.50-sy)*seraEdge(sz+0.048)*seraEdge(0.022-abs(sx-0.115));
      float toe=seraEdge(0.105-sy)*seraEdge(sz-0.012);
      float blue=max(max(top*(1.0-frontInsert),belt),max(shin,toe));
      vec3 garment=mix(pfSeraBlack,pfSeraBlue,blue);
      garment=mix(garment,pfSeraSkin,exposed);
      float head=seraEdge(vSeraRegion.x-0.52);
      diffuseColor.rgb=mix(garment,diffuseColor.rgb,head);
    `).replace("#include <normal_fragment_begin>",`
      #include <normal_fragment_begin>
      // Keep the large faceted costume planes but soften the facial tessellation.
      vec3 seraPlane=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
      float seraFaceSmooth=smoothstep(0.45,0.85,vSeraRegion.x)*(1.0-smoothstep(1.680,1.735,vSeraRest.y))*smoothstep(-0.01,0.045,vSeraRest.z);
      normal=normalize(mix(seraPlane,normal,0.88*seraFaceSmooth));
      nonPerturbedNormal=normal;
    `).replace("#include <roughnessmap_fragment>",`
      #include <roughnessmap_fragment>
      roughnessFactor=mix(mix(0.73,0.60,exposed),roughnessFactor,head);
    `);
  };
  material.customProgramCacheKey=()=>key+":"+SERA_SURFACE_VERSION;
  material.userData.seraSurface=SERA_SURFACE_VERSION;
  material.needsUpdate=true;
}
