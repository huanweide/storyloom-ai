"use client";
// 仅在展开小像时建立三维场景。发饰、衣襟、扇面和长裙均为几何体。
import {useEffect,useRef,useState} from "react";
import type {UniformKind} from "@/core/game/palace-uniform";
import * as T from "three";
const robes=[
  [0xb88438,0x692229],[0x2f4b65,0xb39661],[0x42594e,0xe5d5ae],[0xd78075,0xfeebce],
  [0x9b2f2d,0xe1b95d],[0xd47b84,0xffe5cc],[0x288177,0xead6a2],
  [0x4d6492,0xdce4ed],[0x8a5c85,0xf7c2af],[0x657e55,0xeee1a6],
];
export default function RoyalFigure({index,name,portrait,uniform,maid}:{index:number;name:string;portrait:string;uniform?:UniformKind;maid?:boolean}){
  const ref=useRef<HTMLCanvasElement>(null);
  const [fallback,fail]=useState(false);
  useEffect(()=>{
    const canvas=ref.current;
    if(!canvas)return;
    fail(false);
    let gl:T.WebGLRenderer;
    try{
      const context=canvas.getContext("webgl2",{alpha:true,antialias:true});
      if(!context){fail(true);return}
      gl=new T.WebGLRenderer({canvas,context,alpha:true,antialias:true});
    }
    catch{fail(true);return}
    const scene=new T.Scene(),camera=new T.OrthographicCamera(-2,2,3,-3,.1,50);
    camera.position.set(0,2.85,10);camera.lookAt(0,2.36,0);
    const root=new T.Group();scene.add(root);
    const guard=uniform==="guard",attendant=uniform==="eunuch";
    const [robe,trim]=guard?[0x233a53,0x91372a]:attendant?[0x8a2532,0x422e39]:maid?[0x76998a,0xfcdbb2]:robes[index]||robes[4];
    const hair=index===7?0x342434:0x201b27,skin=0xffdbbb,gold=index===5?0xe0eaf2:0xefbe61,ink=0x241720;
    const lady=!uniform&&(!!maid||index>=3);
    const materials=new Map<number,T.MeshStandardMaterial>();
    function mesh(shape:T.BufferGeometry,color:number,x:number,y:number,z:number){
      if(!materials.has(color))materials.set(color,new T.MeshStandardMaterial({color,roughness:color===gold?.32:.74,metalness:color===gold?.5:0}));
      const o=new T.Mesh(shape,materials.get(color));o.position.set(x,y,z);root.add(o);return o;
    }
    const sphere=new T.SphereGeometry(1,32,24);
    function oval(color:number,x:number,y:number,z:number,w:number,h=w,d=w){
      const o=mesh(sphere,color,x,y,z);o.scale.set(w,h,d);return o;
    }
    function curve(color:number,r:number,points:number[][]){
      const path=new T.CatmullRomCurve3(points.map(([x,y,z])=>new T.Vector3(x,y,z)));
      return mesh(new T.TubeGeometry(path,25,r,9,false),color,0,0,0);
    }
    function silk(color:number,profile:number[][],pleat=0){
      const g=new T.LatheGeometry(profile.map(([r,h])=>new T.Vector2(r,h)),100);
      const a=g.getAttribute("position");
      for(let i=0;i<a.count;i++){
        const k=1+pleat*Math.cos(16*Math.atan2(a.getX(i),a.getZ(i)));
        a.setXYZ(i,a.getX(i)*k,a.getY(i),a.getZ(i)*k*.8);
      }
      g.computeVertexNormals();return mesh(g,color,0,0,0);
    }
    mesh(new T.CylinderGeometry(1.02,1.06,.14,80),0x311f25,0,.05,0);
    mesh(new T.CylinderGeometry(1.03,1.03,.035,80),gold,0,.105,0);
    if(uniform){
      for(const side of [-1,1]){
        oval(0x1c2837,.28*side,.57,0,.231,.45,.22);
        oval(ink,.28*side,.225,.07,.224,.146,.31);
        oval(gold,.28*side,.362,0,.22,.026,.215);
      }
      silk(robe,[[.78,.48],[.76,.62],[.63,1.14],[.37,1.98],[.44,2.43],[.27,2.57],[.17,2.62]],.025);
      silk(trim,[[.799,.48],[.78,.58]]);
    }else{
    silk(robe,[[.87,.13],[.84,.26],[.62,1.1],[.37,1.98],[.44,2.43],[.27,2.57],[.17,2.62]],.027);
    silk(trim,[[.877,.14],[.86,.23]],.028);
    }
    silk(trim,[[.405,1.91],[.402,2.14]],.02);
    oval(skin,0,2.64,0,.205,.31,.18);
    for(const s of [-1,1]){
      const sleeve=oval(robe,s*.491,1.98,0,.325,.68,.36);sleeve.rotation.z=s*.23;
      oval(trim,s*.56,1.55,0,.306,.31,.303);
      curve(0xffedcf,.055,[[s*.22,2.56,.1],[s*.17,2.42,.31],[-s*.12,2.13,.317]]);
      curve(trim,.022,[[s*.35,1.81,.19],[s*.43,1.08,.399],[s*.5,uniform?.61:.24,uniform?.492:.57]]);
      oval(skin,s*.66,3.16,0,.123,.164,.086);
    }
    oval(gold,0,2.03,.34,.095);
    curve(gold,.016,[[0,2,.34],[.08,1.67,.45],[.08,1.39,.5]]);
    oval(0x77beb0,.08,1.38,.5,.061,.11,.053);
    oval(hair,0,3.38,-.136,.79,.849,.69);
    if(lady)oval(hair,0,2.67,-.45,.704,1.03,.31);
    oval(skin,0,3.27,.06,.704,.709,.645);
    for(const s of [-1,1]){
      const x=.275*s,side=oval(hair,.355*s,3.79,.355,.455,.235,.27);side.rotation.z=-s*.53;
      const lock=oval(hair,.68*s,3.31,.239,.092,lady?.52:.312,.133);lock.rotation.z=.08*s;
      curve(ink,.017,[[x-.135,3.39,.578+.05*s],[x,3.43,.637],[x+.135,3.39,.578-.05*s]]);
      oval(ink,x,3.22,.652,.089,.123,.045).rotation.y=.36*s;
      oval(0xfff9e7,x-.023,3.268,.692,.023,.027,.013);
      if(lady){
        oval(gold,s*.73,3.05,.16,.049);
        curve(gold,.012,[[s*.73,3.05,.16],[s*.74,2.9,.17],[s*.74,2.8,.17]]);
        oval(trim,s*.74,2.8,.17,.051,.09,.051);
        if(index%2===0)oval(hair,s*.48,3.98,-.09,.294,.325,.3);
      }
    }
    curve(0xa13b3e,.016,[[-.103,2.983,.637],[0,2.965,.645],[.103,2.983,.637]]);
    oval(hair,0,4.08,-.104,.37,.328,.318);
    if(guard){
      const steel=0x4d6571;
      oval(steel,0,3.89,-.07,.84,.57,.745);
      silk(0xba9152,[[.847,3.72],[.847,3.82]]);
      curve(gold,.035,[[0,3.73,.697],[0,4.12,.606],[0,4.45,.05]]);
      oval(gold,0,4.425,.003,.1,.089,.11);
      for(let i=-2;i<=2;i++)curve(0xab3024,.04,[[0,4.477,0],[-.23,4.657,i*.047],[-.54+i*.034,4.507,i*.05]]);
      for(const s of [-1,1]){
        oval(steel,s*.59,2.393,0,.354,.205,.369);
        curve(gold,.027,[[s*.3,2.4,.202],[s*.62,2.283,.305],[s*.9,2.35,.111]]);
        oval(0x392b29,s*.588,1.69,.206,.178,.148,.182);
      }
      for(let j=0;j<6;j++)for(let i=-3;i<=3;i++){
        const x=i*.102;
        oval((j+i)%2===0?0x587582:steel,x,2.41-j*.086,.327-.86*x*x,.067,.092,.043);
      }
      silk(gold,[[.432,1.947],[.44,1.975]]);
      curve(0x202f41,.071,[[.46,1.96,.468],[.735,1.46,.458],[.955,.7,.22]]);
      curve(gold,.034,[[.429,1.732,.49],[.711,1.912,.45]]);
      curve(0x812c22,.048,[[.548,1.85,.47],[.374,2.193,.475]]);
      oval(gold,.38,2.197,.477,.058);
    }else if(attendant){
      silk(0x171a27,[[.81,3.71],[.78,3.87],[.68,4.28],[.57,4.376],[.01,4.376]]);
      silk(0x4e3632,[[.819,3.7],[.812,3.82]]);
      silk(0xdaa560,[[.817,3.811],[.814,3.835]]);
      for(const side of [-1,1]){
        const wing=mesh(new T.BoxGeometry(.57,.12,.09),0x161922,side*.8,3.91,-.219);wing.rotation.z=side*.38;
        oval(gold,side*1.036,4.01,-.22,.045);
        for(let j=0;j<3;j++){
          const y=1.63-j*.368;
          const x=side*(.203+j*.075);
          for(let i=0;i<6;i++)oval(0xc99551,x+Math.cos(i*1.047)*.07,y+Math.sin(i*1.047)*.07,.347+j*.057,.029,.047,.025);
        }
      }
      oval(gold,0,3.754,.663,.085,.099,.038);
      oval(0x8cb3a1,0,3.761,.702,.046,.06,.017);
      const roll=mesh(new T.CylinderGeometry(.069,.069,.66,18),0xf0d5a0,-.07,1.82,.578);roll.rotation.z=1.24;
      for(const s of [-1,1])oval(skin,s*.344,1.82-s*.093,.501,.121,.115,.123);
    }else if(lady){
      const petals=maid?3:5+index%3;
      for(let j=0;j<petals;j++){
        const a=j/(petals-1)*2.1-1.05;
        const petal=oval(index===5?0xfff9e7:j%2?gold:trim,Math.sin(a)*.59,3.75+Math.cos(a)*.39,.4,.084,.182,.046);
        petal.rotation.z=-a;
      }
      oval(gold,0,3.97,.52,.114);oval(index===5?0xfff6e7:0xa43336,0,3.97,.612,.063);
      curve(gold,.029,[[-.82,3.96,.04],[0,4,.11],[.86,4.04,.04]]);
      for(let i=0;i<4;i++)oval(i===3?trim:gold,.847,4.02-i*.097,.05,.04,.056,.04);
      const s=index%2?1:-1;
      curve(gold,.031,[[s*.39,1.84,.42],[s*.52,2.2,.5],[s*.605,2.48,.55]]);
      oval(0xffedc9,s*.59,2.46,.525,.294,.315,.039);
      for(let i=0;i<5;i++)oval(robe,s*.59+.084*Math.cos(i*1.257),2.46+.084*Math.sin(i*1.257),.565,.05,.05,.012);
      oval(gold,s*.59,2.46,.574,.045);
      oval(skin,s*.434,1.96,.48,.116,.12,.086);
    }else{
      mesh(new T.CylinderGeometry(.22,.33,.37,24),trim,0,4.19,0);
      curve(gold,.023,[[-.46,4.16,.06],[.46,4.16,.06]]);
    }
    scene.add(new T.HemisphereLight(0xfff7ec,0xe0c4c7,1.85));
    const key=new T.DirectionalLight(0xffedcf,2.1),rim=new T.DirectionalLight(0xffd594,2.7);
    key.position.set(-3,5,4);rim.position.set(2,3,-4);scene.add(key,rim);
    root.rotation.y=-.15;
    const draw=()=>gl.render(scene,camera);
    const resize=()=>{
      const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
      const y=Math.max(2.54,1.32*h/w);camera.left=-y*w/h;camera.right=y*w/h;
      camera.top=y;camera.bottom=-y;camera.updateProjectionMatrix();
      gl.setPixelRatio(Math.min(devicePixelRatio,2));gl.setSize(w,h,false);draw();
    };
    const lost=(e:Event)=>{e.preventDefault();fail(true)};
    canvas.addEventListener("webglcontextlost",lost);
    const observer=new ResizeObserver(resize);observer.observe(canvas);resize();
    const down=(e:PointerEvent)=>canvas.setPointerCapture(e.pointerId);
    const move=(e:PointerEvent)=>{if(canvas.hasPointerCapture(e.pointerId)){root.rotation.y+=e.movementX*.016;draw()}};
    const keydown=(e:KeyboardEvent)=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();root.rotation.y+=e.key==="ArrowRight"?.22:-.22;draw()}};
    canvas.addEventListener("pointerdown",down);canvas.addEventListener("pointermove",move);canvas.addEventListener("keydown",keydown);
    return ()=>{
      canvas.removeEventListener("webglcontextlost",lost);observer.disconnect();canvas.removeEventListener("pointerdown",down);canvas.removeEventListener("pointermove",move);canvas.removeEventListener("keydown",keydown);
      const shapes=new Set<T.BufferGeometry>();root.traverse(o=>{if(o instanceof T.Mesh)shapes.add(o.geometry)});
      shapes.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());gl.dispose();
    };
  },[index,uniform,maid]);
  return fallback?<img src={portrait} alt={name+"小像"}/>:<canvas ref={ref} tabIndex={0} aria-label={name+"的宫装小像，拖动或按左右键旋转"}/>;
}
