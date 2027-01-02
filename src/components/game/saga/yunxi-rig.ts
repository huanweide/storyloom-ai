import {rigUrls,type Cast3D,type Sex3D} from "@/core/game/yunxi";
import type {Group, Object3D, SkinnedMesh} from "three";
import type {PinkShowcaseLayers} from "@/core/game/pink-layers";
import type {GLTFLoader} from "three/examples/jsm/loaders/GLTFLoader.js";
import {femaleDollOrder,loadFemaleDoll,readFemaleDollPref} from "./doll-assets";
import {identity} from "./yunxi/identity";

export function maleWardrobeLayers(layers: PinkShowcaseLayers) {
  if (layers.lowerOpen) return "bare";
  return layers.bottomOn || !layers.skirt ? "trousers" : "boxers";
}

// V4.7 平角裤沿用身体蒙皮，在绑定姿态裁腰口和裤脚，弯腰后仍贴随骨盆。
export function bindBoxers(three:typeof import("three"), node?:Object3D) {
  const body=node as SkinnedMesh | undefined;
  if(!body?.isSkinnedMesh || !body.parent) return;
  const cloth=new three.MeshStandardMaterial({color:0x354663, side:three.DoubleSide, roughness:.91});
  cloth.onBeforeCompile=shader=>{
    const varying="varying vec3 boxBind;\n";
    shader.vertexShader=varying+shader.vertexShader.replace("#include <begin_vertex>",`#include <begin_vertex>
      boxBind=position;
      transformed+=normal*.006;`);
    shader.fragmentShader=varying+shader.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
      float h=boxBind.y;
      if(abs(boxBind.x)>.29 || h>1.067 || h<.746) discard;
      if(h>1.026) diffuseColor.rgb=vec3(.025,.045,.080);
      if(abs(h-1.036)<.002 || abs(h-.763)<.002) diffuseColor.rgb=vec3(.53,.62,.66);`);
  };
  const shorts=new three.SkinnedMesh(body.geometry,cloth);
  shorts.name="V44_Boxers";
  shorts.frustumCulled=false;
  shorts.bind(body.skeleton,body.bindMatrix);
  shorts.position.copy(body.position);
  shorts.quaternion.copy(body.quaternion);
  shorts.scale.copy(body.scale);
  shorts.visible=false;
  body.parent.add(shorts);
  return shorts;
}

export async function loadRig(loader:GLTFLoader,textures:import("three").TextureLoader,gender:Sex3D){
  const pref=readFemaleDollPref();
  if(gender==="male"||!["v1","v2","v3"].includes(pref??"")){
    try{
      const url=rigUrls[gender];
      const gltf=await loader.loadAsync(url);
      const skin=gender==="female"?"/dolls/yunxi/f-skin.png":"/dolls/doll-male-nude.png";
      const nudeTex=await textures.loadAsync(skin).catch(()=>null);
      return {gltf,nudeTex,ver:"v3" as const,url};
    }catch(error){
      console.warn("云汐骨架加载失败，回退至旧版",error);
    }
  }
  if(gender==="female"){
    const old=await loadFemaleDoll(loader,textures,femaleDollOrder(pref));
    return {...old,url:"legacy-"+old.ver};
  }
  const url="/dolls/doll-male.glb";
  const gltf=await loader.loadAsync(url);
  const nudeTex=await textures.loadAsync("/dolls/doll-male-nude.png").catch(()=>null);
  return {gltf,nudeTex,ver:"v1" as const,url};
}

export function styleRig(three:typeof import("three"),root:Group,cast?:Cast3D){
  if(!cast)return;
  const female=cast.gender==="female";
  if(female&&!root.getObjectByName("Body_(merged)"))return;
  const profile=identity(three,root,female);
  const apply=(next:Cast3D)=>{
    profile.update({custom:{light:0,warmth:0,...next.look},set:{},states:{}},0);
    root.userData.recipe=next.recipeId;
  };
  apply(cast);
  return apply;
}
