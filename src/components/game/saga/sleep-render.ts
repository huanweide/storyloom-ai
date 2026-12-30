import {styleRig} from "./yunxi-rig";
import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { sleepAppearance } from "@/core/game/sleep-appearance";
import type {SleepActorSlot} from "@/core/game/sleep-scene";
import {resolveSleepModelSpec,validSleepClip,type SleepModelManifest} from "@/core/game/sleep-model-registry";
import {stageWear} from "./stage-rig";
import {type Bed,type BedResponse,bedPlaces,closeSleepEyes,dressSleeper,poseSleeper,releaseSleepTree,trySleepModels} from "./sleep-bed";
import {createQuilt,supportHead} from "./sleep-quilt";
import {bindSleepPointer,sleepHit,type SleepPick} from "./sleep-picking";

export {releaseSleepTree};
export function mountSleepers(options:{
  actors:SleepActorSlot[];stage:T.Group; furniture:T.Group; guard:boolean;
  mats:{mattress:T.Material;pillow:T.Material;quilt:T.MeshStandardMaterial};
  signal:AbortSignal; canvas:HTMLCanvasElement; camera:T.Camera;
  rotate:(dx:number)=>void; pick:(p:SleepPick)=>void;
  action?:(name:string)=>BedResponse|undefined;
  ready:(name:string,custom:boolean)=>void;
}){
  const {actors,guard,stage,furniture,mats,signal,camera,canvas}=options;
  const mattress=furniture.children.find(o=>(o as T.Mesh).material===mats.mattress) as T.Mesh<T.BoxGeometry>|undefined;
  const dim=mattress?.geometry.parameters;
  const bed:Bed=mattress&&dim?{y:mattress.position.y+dim.height/2,z:mattress.position.z,
    width:dim.depth,length:dim.width}:{y:0,z:0,width:.64,length:.64};
  const places=bedPlaces(bed,actors);
  const asleep=actors.filter(a=>!a.awake);
  const single=actors.length>1&&asleep.length===1;
  const index=actors.findIndex(a=>!a.awake);
  const region=single?{...bed,width:places[index].lane,z:places[index].z}:bed;
  const quilt=guard||!asleep.length?undefined:createQuilt(furniture,region,mats.quilt);
  const ticks:((t:number,dt:number)=>void)[]=[];
  let motion="";
  const mixers:T.AnimationMixer[]=[];
  const ray=new T.Raycaster();
  const detach=bindSleepPointer(canvas,options.rotate,(x,y)=>{
    const rect=canvas.getBoundingClientRect();
    if(!rect.width||!rect.height||x<rect.left||y<rect.top||x>rect.right||y>rect.bottom)return;
    ray.setFromCamera(new T.Vector2((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2),camera);
    const visible:T.Object3D[]=[];
    stage.traverseVisible(o=>{if((o as T.Mesh).isMesh)visible.push(o);});
    const [first]=ray.intersectObjects(visible,false);
    const hit=first&&sleepHit(first);
    if(hit)options.pick(hit);
  });

  async function mount(actor:SleepActorSlot,i:number,manifest:SleepModelManifest|null){
    const place=places[i];
    const spec=resolveSleepModelSpec(actor.modelSlot,manifest);
    const female=actor.gender==="female";
    const custom=!actor.costume&&spec.isCustom&&!actor.awake&&(!guard||!female)&&/^\/dolls\/sleep\/[\w-]+\.glb$/.test(spec.url);
    const urls=[...(custom?[spec.url]:[]),sleepAppearance(actor).modelUrl,...(female?["/dolls/doll-female-v3.glb","/dolls/doll-female-opt.glb","/dolls/doll-female.glb"]:["/dolls/doll-male.glb"])];
    const loader=new GLTFLoader();
    let mixer:T.AnimationMixer|undefined;
    let tick:((t:number,action?:BedResponse)=>void)|undefined;
    let head:T.Vector3|undefined;
    const pose=actor.awake||guard?"chair":actors.length>1?(single||i===0?"side":"back"):actor.sleepDepth==="deep"?"side":"back";
    const root=await trySleepModels(urls,signal,async url=>{
      const response=await fetch(url,{signal});
      if(!response.ok)throw Error("GLB "+response.status);
      const bytes=await response.arrayBuffer();
      signal.throwIfAborted();
      const gltf=await loader.parseAsync(bytes,url.slice(0,url.lastIndexOf("/")+1));
      const model=gltf.scene;
      try{
        signal.throwIfAborted();
        model.userData.sleeper=actor;
        const cast=sleepAppearance(actor);
        if(url===cast.modelUrl&&actor.costume){
          const skin=await new T.TextureLoader().loadAsync(female?"/dolls/yunxi/f-skin.png":"/dolls/doll-male-nude.png");
          stageWear(T,model,{cast,name:actor.name,attire:actor.costume},skin);
        }else{
          dressSleeper(model,actor);
          if(url===cast.modelUrl)styleRig(T,model,cast);
        }
        if(custom&&url===spec.url){
          const clip=validSleepClip(model,gltf.animations,spec);
          const bone=model.getObjectByName(female?"J_Bip_C_Head":"Head");
          if(!clip||!bone)throw Error("睡姿资源不匹配");
          const [x,y,z]=spec.mount.position;
          model.position.set(x,y+bed.y,z+place.z);
          model.rotation.set(...spec.mount.rotation);
          model.scale.setScalar(spec.mount.scale);
          mixer=new T.AnimationMixer(model);
          mixer.clipAction(clip).play();
          mixer.update(0);
          closeSleepEyes(model);
          head=bone.getWorldPosition(new T.Vector3());
        }else{
          const result=poseSleeper(model,actor,pose,place,bed);
          tick=result.tick;
          head=result.head;
        }
        return model;
      }catch(error){
        mixer?.stopAllAction();mixer=undefined;
        releaseSleepTree(model);throw error;
      }
    });
    if(!root)return;
    if(signal.aborted){releaseSleepTree(root);return;}
    stage.add(root);
    if(mixer)mixers.push(mixer);
    if(tick)ticks.push(t=>{
      const action=actor.awake ? options.action?.(actor.name) : undefined;
      tick!(t+i*1.4,action);
      if(action)motion=action.kind;
    });
    if(!actor.awake&&head){
      supportHead(furniture,head,bed,place.lane,place.pillow, mats.pillow,guard);
      quilt?.add(root,!!mixer);
    }
    options.ready(actor.name,!!mixer);
  }
  void (async()=>{
    let manifest:SleepModelManifest|null=null;
    try{
      const res=await fetch("/dolls/sleep/manifest.json",{signal,cache:"no-store"});
      if(res.ok)manifest=await res.json();
    }catch{ /* 无清单时保留常规模型 */ }
    if(!signal.aborted)await Promise.allSettled(actors.map((actor,i)=>mount(actor,i,manifest)));
  })();
  return {
    tick(t:number,dt:number){
      mixers.forEach(m=>m.update(dt));
      motion="";
      ticks.forEach(step=>step(t,dt));
      if(motion!== (canvas.dataset.roomMotion||"")){
        if(motion)canvas.dataset.roomMotion=motion;
        else delete canvas.dataset.roomMotion;
      }
      quilt?.tick(t);
    },
    dispose(){
      detach();
      mixers.forEach(m=>{m.stopAllAction();m.uncacheRoot(m.getRoot());});
    }
  };
}
