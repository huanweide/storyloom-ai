import type {Group,Mesh,MeshStandardMaterial,Object3D,SkinnedMesh,Texture} from "three";
import type {GLTFLoader} from "three/examples/jsm/loaders/GLTFLoader.js";
import {pinkLayersFromAttire,type DollAttireLike} from "@/core/game/pink-layers";
import {rigUrls,type Cast3D} from "@/core/game/yunxi";
import {bindBoxers,maleWardrobeLayers,styleRig} from "./yunxi-rig";
import {releaseSleepTree} from "./sleep-bed";
import {bindSurface} from "./doll-surface";

type Three=typeof import("three");
export type Performer={name:string;cast:Cast3D;attire?:DollAttireLike};

function innerTop(T:Three,body:SkinnedMesh,tint:string){
  const material=new T.MeshStandardMaterial({color:tint,side:T.DoubleSide});
  material.onBeforeCompile=shader=>{
    const varying="varying vec3 lining;\n";
    shader.vertexShader=varying+shader.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\nlining=position; transformed+=normal*.004;");
    shader.fragmentShader=varying+shader.fragmentShader.replace("#include <color_fragment>",
      "#include <color_fragment>\nif(abs(lining.x)>.151 || lining.y<1.101 || lining.y>1.229) discard;");
  };
  const top=new T.SkinnedMesh(body.geometry,material);
  top.name="贴身里衣";
  top.bind(body.skeleton,body.bindMatrix);
  top.position.copy(body.position);
  top.quaternion.copy(body.quaternion);
  top.scale.copy(body.scale);
  top.frustumCulled=false;
  body.parent?.add(top);
}

export function stageWear(T:Three,root:Group,actor:Performer,skin:Texture){
  const female=actor.cast.gender==="female";
  const layers=pinkLayersFromAttire(actor.attire);
  const body=root.getObjectByName(female?"Body_(merged)":"dollbody") as SkinnedMesh;
  if(!body?.isSkinnedMesh)throw Error("未找到角色身体");
  skin.flipY=false;
  skin.colorSpace=T.SRGBColorSpace;
  const material=body.material as MeshStandardMaterial;
  material.map?.dispose();
  material.map=skin;
  material.needsUpdate=true;
  const active:Record<string,boolean>={};
  if(female){
    Object.assign(active,{
      Puffer:layers.puffer,Cardigan:layers.topOn??layers.cardigan,Skirt:layers.bottomOn??layers.skirt,
      Choker:layers.accessory,ClawClip:layers.accessory,JadeFeet:true,
      JadeSilk:false,JadeSheer:false,JadeWool:false,JadeTights:false,
      BellAnklet_L:!!layers.xianxia?.hosiery,BellAnklet_R:!!layers.xianxia?.hosiery,
    });
    const bra=layers.lingerie.bra;
    if(bra?.visible)innerTop(T,body,bra.tint||"#efe1d2");
  }else{
    const layer=maleWardrobeLayers(layers);
    const upper=layers.puffer||layers.cardigan,lower=layer==="trousers";
    const full=upper&&lower&&layers.shoes;
    Object.assign(active,{dollhead:full,dollbody:!full,outfithood:false,outfitboots:layers.shoes,
      outfitlegs:lower,outfitkneepads:lower&&layers.puffer,outfitbelt:lower&&layers.puffer,
      outfittorso:upper,outfitarms:upper,outfitbracers:layers.puffer,outfitpauldrons:layers.puffer});
    if(layer==="boxers"){
      const shorts=bindBoxers(T,body);
      if(shorts)shorts.visible=true;
    }
  }
  for(const [name,on] of Object.entries(active)){
    const node=root.getObjectByName(name);
    if(node)node.visible=on;
  }
  root.traverse(node=>{
    const mesh=node as Mesh;
    if(!mesh.isMesh)return;
    if(/Shoes/i.test((mesh.material as MeshStandardMaterial).name))mesh.visible=layers.shoes;
    const key=/^(Puffer|outfitpauldrons)/.test(node.name)?"puffer":
      /^(Cardigan|outfittorso|outfitarms)/.test(node.name)?"cardigan":
      /^(Skirt|outfitlegs)/.test(node.name)?"skirt":null;
    const tint=key&&layers.tints[key];
    if(tint&&!Array.isArray(mesh.material)){
      mesh.material=mesh.material.clone();
      (mesh.material as MeshStandardMaterial).color?.set(tint);
    }
  });
  const surface=bindSurface(T,root,female);
  surface.fit(female?layers:{...layers,skirt:active.outfitlegs});
  surface.sock.value=layers.hosieryStyle==="stockings"?1:layers.hosieryStyle==="socks"?2:0;
  styleRig(T,root,actor.cast);
  root.userData.costume=active;
  return body;
}

// 同源骨架直接逐骨复制。跨体型用逆绑定矩阵还原静息朝向，再叠加动作的世界旋转。
function motionLinks(T:Three,driver:Object3D,model:Group,same:boolean){
  const links:(()=>void)[]=[];
  if(same){
    model.traverse(target=>{
      const source=driver.getObjectByName(target.name);
      if(!source)return;
      if((source as import("three").Bone).isBone){
        links.push(()=>{
          target.position.copy(source.position);
          target.quaternion.copy(source.quaternion);
          target.scale.copy(source.scale);
        });
      }
      const a=(source as Mesh).morphTargetInfluences,b=(target as Mesh).morphTargetInfluences;
      if(a&&b){
        for(const [key,index] of Object.entries((source as Mesh).morphTargetDictionary??{})){
          const dest=(target as Mesh).morphTargetDictionary?.[key];
          if(dest!==undefined)links.push(()=>{b[dest]=a[index]});
        }
      }
    });
  }else{
    const rest=new Map<Object3D,import("three").Quaternion>();
    for(const root of [driver,model])root.traverse(node=>{
      const sk=(node as SkinnedMesh).skeleton;
      sk?.bones.forEach((bone,i)=>{
        if(!rest.has(bone))rest.set(bone,new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(sk.boneInverses[i])).invert());
      });
    });
    const bind=(f:string,m:string)=>{
      const female="J_Bip_"+f;
      const source=driver.getObjectByName(driver.name==="female"?female:m);
      const target=model.getObjectByName(driver.name==="female"?m:female);
      if(!source||!target?.parent||!rest.has(source)||!rest.has(target))return;
      const delta=rest.get(source)!.clone().invert().multiply(rest.get(target)!);
      const q=new T.Quaternion(),parent=new T.Quaternion();
      links.push(()=>{
        source.getWorldQuaternion(q).multiply(delta);
        target.parent!.getWorldQuaternion(parent);
        target.quaternion.copy(parent.invert().multiply(q));
      });
      if(m==="pelvis"){
        const hip=new T.Vector3();
        links.push(()=>target.position.copy(target.parent!.worldToLocal(source.getWorldPosition(hip))));
      }
    };
    for(const [f,m] of Object.entries({Hips:"pelvis",Spine:"spine_01",Chest:"spine_02",UpperChest:"spine_03",Neck:"neck_01",Head:"Head"}))bind("C_"+f,m);
    for(const side of ["L","R"]){
      for(const [f,m] of Object.entries({UpperArm:"upperarm",LowerArm:"lowerarm",Hand:"hand",UpperLeg:"thigh",LowerLeg:"calf",Foot:"foot",ToeBase:"ball"}))
        bind(side+"_"+f,m+"_"+side.toLowerCase());
    }
  }
  if(!links.length)throw Error("骨架不匹配");
  return ()=>{for(const update of links)update()};
}

export async function bindPerformers(T:Three,loader:GLTFLoader,stage:Object3D,actors:Performer[],signal:AbortSignal){
  const remaining=[...actors];
  const drivers=stage.children.filter(node=>node.name==="female"||node.name==="male");
  if(!drivers.length || remaining.length<drivers.length)throw Error("出场人物不足");
  const bodies:SkinnedMesh[]=[];
  const updates:(()=>void)[]=[];
  const cast=[];
  for(const driver of drivers){
    const match=remaining.findIndex(actor=>actor.cast.gender===driver.name);
    const [actor]=remaining.splice(Math.max(0,match),1);
    const gender=actor.cast.gender;
    const url=rigUrls[gender];
    const {scene:model}=await loader.loadAsync(url);
    // 异步切场后只释放这次晚到的资源。
    if(signal.aborted){
      releaseSleepTree(model);
      signal.throwIfAborted();
    }
    const update=motionLinks(T,driver,model,gender===driver.name);
    driver.traverse(n=>{if((n as Mesh).isMesh)n.visible=false});
    driver.add(model);
    const tex=await new T.TextureLoader().loadAsync(gender==="female"?"/dolls/yunxi/f-skin.png":"/dolls/doll-male-nude.png");
    if(signal.aborted){tex.dispose();signal.throwIfAborted()}
    const body=stageWear(T,model,actor,tex);
    const baked=driver.getObjectByName(body.name) as Mesh;
    if(gender===driver.name && baked!==body && baked?.geometry?.attributes.position.count===body.geometry.attributes.position.count){
      body.geometry.setAttribute("position",baked.geometry.attributes.position);
      body.geometry.setAttribute("normal",baked.geometry.attributes.normal);
    }
    bodies.push(body);
    updates.push(update);
    cast.push({name:actor.name,id:actor.cast.id,recipe:model.userData.recipe,hair:actor.cast.hair,url,layers:model.userData.costume});
  }
  return {cast,body:bodies.find(m=>m.name==="Body_(merged)"),update(){for(const update of updates)update()}};
}
