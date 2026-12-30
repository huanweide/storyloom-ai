import {rigUrls,type Cast3D,type Sex3D} from "@/core/game/yunxi";
import type {Group} from "three";
import type {GLTFLoader} from "three/examples/jsm/loaders/GLTFLoader.js";
import {femaleDollOrder,loadFemaleDoll,readFemaleDollPref} from "./doll-assets";
import {identity} from "./yunxi/identity";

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
  profile.update({custom:{light:0,warmth:0,...cast.look},set:{},states:{}},0);
  root.userData.recipe=cast.recipeId;
}
