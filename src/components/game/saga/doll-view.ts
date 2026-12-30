import type {PerspectiveCamera} from "three";

type Three=typeof import("three");
const clamp=(v:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,v));

// 轨道相机独立于人物骨骼，切换姿势和命中部位都不修改相机。
export function bindDollView(T:Three,camera:PerspectiveCamera,dom:HTMLCanvasElement,mount:HTMLElement,
  female:boolean,back:boolean,action:()=>boolean,tap:(x:number,y:number)=>void,feet?:()=>import("three").Vector3[],
  stroke?:(x:number,y:number)=>boolean){
  const base=new T.Vector3(0,female?.8:.93,0),focus=base.clone();
  const initial=new T.Spherical().setFromVector3(camera.position.clone().sub(base));
  const orbit=initial.clone(),gaze=new T.Vector2();
  const pointer=new T.Vector2(),active=new Map<number,{x:number;y:number}>();
  let zoom=1,moved=0,pan=false,hover=false,pinch=0;
  function apply(){
    focus.clampScalar(-2,2);
    orbit.radius=initial.radius/zoom;
    camera.position.setFromSpherical(orbit).add(focus);
    camera.lookAt(focus);camera.updateMatrixWorld();
    mount.dataset.dollZoom=zoom.toFixed(2);
    mount.dataset.orbit=[orbit.theta,orbit.phi,focus.x,focus.y,focus.z].map(n=>n.toFixed(4)).join(",");
  }
  const setYaw=(yaw:number)=>{orbit.theta=yaw;apply()};
  const resetView=()=>{zoom=1;orbit.copy(initial);focus.copy(base);apply()};
  const zoomFoot=()=>{
    const points=feet?.()??[];
    if(points.length===2){
      focus.copy(points[0]).lerp(points[1],.5);
      focus.y-=.018;
      const width=points[0].distanceTo(points[1])+.29;
      zoom=clamp(2*initial.radius*Math.tan(camera.fov*Math.PI/360)*Math.min(1,camera.aspect)/width,.7,6.2);
    }else{zoom=5.2;focus.set(0,.105,.045)}
    apply();
  };
  const shift=(dx:number,dy:number)=>{
    const scale=2*orbit.radius*Math.tan(camera.fov*Math.PI/360)/Math.max(1,dom.clientHeight);
    focus.add(new T.Vector3(-dx,dy,0).applyQuaternion(camera.quaternion).multiplyScalar(scale));
  };
  function magnify(factor:number,x:number,y:number){
    const r=dom.getBoundingClientRect(),next=clamp(zoom*factor,.45,11);
    shift((x-r.left-r.width*.5)*(zoom/next-1),(y-r.top-r.height*.5)*(zoom/next-1));
    zoom=next;apply();
  }
  const page=dom.ownerDocument?.defaultView;
  let px=0,py=0,revision=0,brushing=false,lastStroke=-Infinity;
  let hold:ReturnType<typeof setTimeout>|undefined;
  const clearHold=()=>{if(hold!==undefined)clearTimeout(hold);hold=undefined};
  const cancel=()=>{clearHold();active.clear();hover=false;brushing=false;dom.style.cursor=action()?"crosshair":"grab"};
  function look(e:PointerEvent){
    if(!active.size&&e.type==="pointermove"&&(px!==e.clientX||py!==e.clientY))revision++;
    px=e.clientX;py=e.clientY;
    if(page){hover=true;return}
    const r=dom.getBoundingClientRect();
    pointer.set(2*(e.clientX-r.left)/Math.max(r.width,1)-1,1-2*(e.clientY-r.top)/Math.max(r.height,1));
    hover=Math.abs(pointer.x)<=1&&Math.abs(pointer.y)<=1;
  }
  function down(e:PointerEvent){
    if(active.size>=2)return;
    look(e);active.set(e.pointerId,{x:e.clientX,y:e.clientY});
    clearHold();brushing=false;
    if(active.size===1&&stroke&&!action()&&!e.shiftKey&&e.button===0){
      hold=setTimeout(()=>{
        if(active.size===1&&!action()&&moved<5&&stroke(e.clientX,e.clientY)){
          brushing=true;lastStroke=performance.now();dom.style.cursor="pointer";
        }
      },270);
    }
    pan=e.shiftKey||e.button!==0;moved=pan||active.size>1?10:0;
    if(active.size===2){const [a,b]=[...active.values()];pinch=Math.hypot(a.x-b.x,a.y-b.y)}
    dom.style.cursor=pan?"move":"grabbing";
    try{dom.setPointerCapture(e.pointerId)}catch{}
  }
  function move(e:PointerEvent){
    look(e);
    const last=active.get(e.pointerId);
    if(!last){dom.style.cursor=action()?"crosshair":"grab";return}
    if(brushing){
      if(performance.now()-lastStroke>115){lastStroke=performance.now();stroke?.(e.clientX,e.clientY)}
      return;
    }
    const dx=e.clientX-last.x,dy=e.clientY-last.y;
    moved+=Math.hypot(dx,dy);
    if(moved<5){moved=0;return}
    clearHold();
    last.x=e.clientX;last.y=e.clientY;
    if(active.size===2){
      const [a,b]=[...active.values()],d=Math.hypot(a.x-b.x,a.y-b.y);
      shift(dx*.5,dy*.5);magnify(pinch>1&&d>1?d/pinch:1,(a.x+b.x)*.5,(a.y+b.y)*.5);pinch=d;return;
    }
    if(pan)shift(dx,dy);
    else{orbit.theta-=dx*.010;orbit.phi=clamp(orbit.phi-dy*.009,.025,Math.PI-.025)}
    apply();
  }
  function up(e:PointerEvent){
    const last=active.get(e.pointerId);
    if(!last)return;
    clearHold();active.delete(e.pointerId);
    if(brushing){brushing=false;dom.style.cursor="grab";return}
    if(e.type==="pointerup"&&!active.size&&moved<5&&!action()&&Math.hypot(last.x-e.clientX,last.y-e.clientY)<5)
      stroke?.(e.clientX,e.clientY);
    if(e.type==="pointerup"&&!active.size&&moved<5&&Math.hypot(last.x-e.clientX,last.y-e.clientY)<5&&action())tap(e.clientX,e.clientY);
    if(e.pointerType==="touch")hover=false;
    dom.style.cursor=action()?"crosshair":"grab";
  }
  const listeners=new AbortController(),opts={signal:listeners.signal};
  dom.style.cursor="grab";dom.style.touchAction="none";
  dom.addEventListener("pointerdown",down,opts);dom.addEventListener("pointermove",move,opts);
  for(const ev of ["pointerup","pointercancel","lostpointercapture"] as const)dom.addEventListener(ev,up,opts);
  // 画布上方有按钮和遮罩，视线监听整个窗口；镜头仍只接收画布拖动。
  if(page){
    page.addEventListener("pointermove",e=>{
      if(e.target===dom)return;
      if(!e.isTrusted||active.size)return;
      const r=dom.getBoundingClientRect();
      if(e.clientX<r.left-60||e.clientX>r.right+60||e.clientY<r.top-60||e.clientY>r.bottom+60){hover=false;return}
      look(e);
    },{...opts,capture:true});
    page.addEventListener("blur",cancel,opts);
    page.document.documentElement.addEventListener("pointerleave",()=>{hover=false},opts);
  }else dom.addEventListener("pointerleave",()=>{hover=false},opts);
  dom.addEventListener("contextmenu",e=>e.preventDefault(),opts);
  dom.addEventListener("dblclick",e=>{e.preventDefault();if(!stroke&&!action())resetView()},opts);
  dom.addEventListener("wheel",e=>{
    e.preventDefault();e.stopPropagation();
    magnify(Math.exp(-e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?400:1)*.0014),e.clientX,e.clientY);
  },{...opts,passive:false});
  setYaw(back?Math.PI:0);
  const portrait=(point:import("three").Vector3,height=.45,elevation=0)=>{
    focus.copy(point);
    orbit.phi=Math.PI/2-elevation;
    zoom=clamp(2*initial.radius*Math.tan(camera.fov*Math.PI/360)/height,.7,8);
    apply();
  };
  return {setYaw,resetView,zoomFoot,portrait,dispose:()=>{clearHold();listeners.abort()},
    get revision(){return revision},
    get looking(){return hover&&(!active.size||brushing)},
    gaze(dt:number,enabled:boolean,eyes?:import("three").Vector3){
      if(page&&hover&&enabled){
        const r=dom.getBoundingClientRect();
        const u=eyes?.project(camera);
        const dx=px-r.left-r.width*(1+(u?.x??0))*.5;
        const dy=r.top+r.height*(1-(u?.y??0))*.5-py;
        const radius=clamp(Math.min(r.width,r.height)*.165,48,128);
        pointer.set(Math.tanh(dx/radius),Math.tanh(dy/radius));
      }
      const follow=enabled&&hover;
      const a=1-Math.exp(-dt*17);
      gaze.x+=((follow?pointer.x:0)-gaze.x)*a;
      gaze.y+=((follow?pointer.y:0)-gaze.y)*a;
      return gaze;
    }};
}
