import {bindStageContact} from "./action-targets";
import type {ActionPhase,actionProjection} from "@/core/game/action-model-registry";
import type {LightingPresetOption,FabricPaletteOption} from "@/core/game/room-skin-kit";
import type {StageCameraAngle} from "./ActionStage3D";
import type {Mesh,Object3D,Texture} from "three";

export interface Projection {
  change:(phase:ActionPhase, angle:StageCameraAngle, paused:boolean)=>void;
  dispose:()=>void;
}

function free(root:Object3D){
  const textures=new Set<Texture>();
  root.traverse(node=>{
    const mesh=node as Mesh;
    if(!mesh.isMesh)return;
    mesh.geometry.dispose();
    for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
      for(const value of Object.values(material))if(value?.isTexture)textures.add(value);
      material.dispose();
    }
    if("skeleton" in mesh)(mesh as import("three").SkinnedMesh).skeleton.dispose();
  });
  for(const texture of textures)texture.dispose();
}

// 机位和节拍只改已载入的演出。切场先解绑，迟到的旧模型不会覆盖新场。
export function mountPerformance(host:HTMLElement,spec:ReturnType<typeof actionProjection>,light:LightingPresetOption,fabric:FabricPaletteOption,
  ready:()=>void,failed:()=>void):Projection {
  let active=true;
  let phase:ActionPhase="slow",angle:StageCameraAngle="front",paused=false;
  let refresh=()=>{},release=()=>{};
  const controller=new AbortController();
  async function setup(){
    const [T,{GLTFLoader},{OrbitControls},response]=await Promise.all([
      import("three"),import("three/examples/jsm/loaders/GLTFLoader.js"),
      import("three/examples/jsm/controls/OrbitControls.js"),fetch(spec.url,{signal:controller.signal}),
    ]);
    if(!response.ok)throw Error("动作载入失败");
    const bytes=await response.arrayBuffer();
    if(!active)return;
    const gltf=await new GLTFLoader().parseAsync(bytes,new URL(".",response.url).href);
    const root=gltf.scene;
    if(!active){free(root);return}
    release=()=>free(root);
    const tracks=Object.values(spec.clips).map(name=>T.AnimationClip.findByName(gltf.animations,name));
    if(tracks.some(clip=>!clip?.tracks.length))throw Error("缺少动作分段");
    const stage=root.getObjectByName("Pose");
    const updateContact=bindStageContact(T,stage);
    const framing=stage?.userData.camera??[0,.82,0,0,.45,3.12];
    const scene=new T.Scene(),camera=new T.PerspectiveCamera(34,1,.026,40);
    const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:"high-performance"});
    const canvas=renderer.domElement;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
    host.replaceChildren(canvas);
    const controls=new OrbitControls(camera,canvas);
    controls.minDistance=.34;
    controls.maxDistance=7;
    controls.maxPolarAngle=Math.PI*.68;
    const ambient=new T.HemisphereLight(light.hemiSky,light.hemiGround,Math.max(1.72,light.hemiIntensity));
    const key=new T.DirectionalLight(light.keyColor,Math.max(2,light.keyIntensity));
    key.position.set(-2,4,3);
    const back=new T.DirectionalLight(0xdaf2ff,1.33);
    back.position.set(2,2,-3);
    scene.add(root,ambient,key,back);
    const height=spec.originAnchor==="bed_y0"?.44:0;
    root.position.y+=height;
    root.traverse(o=>{if((o as Mesh).isMesh)o.frustumCulled=false});
    if(height){
      const {RoundedBoxGeometry}=await import("three/examples/jsm/geometries/RoundedBoxGeometry.js");
      if(!active){controls.dispose();renderer.dispose();free(root);canvas.remove();return}
      const cushion=(w:number,h:number,d:number,x:number,y:number,z:number,color:number)=>{
        const mesh=new T.Mesh(new RoundedBoxGeometry(w,h,d,3,Math.min(.06,h*.4)),new T.MeshStandardMaterial({color,roughness:.9}));
        mesh.position.set(x,height+y,z);
        scene.add(mesh);
      };
      cushion(2.36,.105,1.59,0,-.173,0,0x46231c);
      cushion(2.29,.123,1.55,0,-.065,0,fabric.mattress);
      for(const s of [-1,1]){
        cushion(.38,.079,.51,-.9,.019,s*.35,fabric.pillow);
        cushion(2.25,.012,.019,0,.001,s*.69,0xb48c58);
      }
      cushion(.31,.065,1.52,.975,.012,0,fabric.quilt);
    }
    const mixer=new T.AnimationMixer(root);
    const clock=new T.Timer();
    let current="",view="",frame=0,paint=true;
    const resize=()=>{
      const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight);
      renderer.setSize(w,h);
      camera.aspect=w/h;
      camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.tan(17*Math.PI/180)*Math.min(1.85,Math.max(1,1.25/camera.aspect))));
      camera.updateProjectionMatrix();
      paint=true;
    };
    const observer=new ResizeObserver(resize);
    observer.observe(host);
    controls.addEventListener("change",()=>{paint=true});
    release=()=>{
      cancelAnimationFrame(frame);
      observer.disconnect();
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      controls.dispose();
      clock.dispose();
      free(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
    refresh=()=>{
      const clip=spec.clips[phase];
      if(current!==clip){
        mixer.stopAllAction();
        mixer.clipAction(T.AnimationClip.findByName(gltf.animations,clip)!).reset().play();
        mixer.update(0);
        current=clip;
        canvas.dataset.clip=clip;
      }
      if(view!==angle){
        const [x,y,z,dx,dy,dz]=framing;
        const offset=new T.Vector3(dx,dy,dz);
        if(angle==="side")offset.applyAxisAngle(T.Object3D.DEFAULT_UP,Math.PI/2);
        if(angle==="back")offset.applyAxisAngle(T.Object3D.DEFAULT_UP,Math.PI);
        if(angle==="closeup")offset.multiplyScalar(.56);
        const centerY=height&&['doggy_rear','cowgirl'].includes(spec.def.slot)?y-.44:y;
        controls.target.set(x,centerY+height,z);
        camera.position.copy(controls.target).add(offset);
        controls.update();
        view=angle;
      }
      paint=true;
    };
    function draw(){
      clock.update();
      if(!paused&&!document.hidden){
        mixer.update(Math.min(.16,clock.getDelta()));
        paint=true;
      }
      if(paint){
        updateContact?.();
        renderer.render(scene,camera);
        canvas.dataset.time=mixer.time.toFixed(3);
        paint=false;
      }
      frame=requestAnimationFrame(draw);
    }
    resize();refresh();draw();
    ready();
  }
  setup().catch(error=>{
    if(!active)return;
    console.warn("舞台载入失败",spec.def.slot,error);
    release();release=()=>{};failed();
  });
  return {change(p,a,stop){phase=p;angle=a;paused=stop;refresh()},dispose(){active=false;controller.abort();release()}};
}
