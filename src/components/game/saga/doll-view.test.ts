import {it,expect} from "vitest";
import * as T from "three";
import {bindDollView} from "./doll-view";
import {createExpressionDriver} from "./doll-expressions";

function setup(stroke?:()=>boolean){
  let hits=0,armed=true;
  const cam=new T.PerspectiveCamera(26,1,.1,20);cam.position.set(0,.84,4.78);
  const dom=Object.assign(new EventTarget(),{clientHeight:500,style:{},getBoundingClientRect:()=>({left:0,top:0,width:500,height:500})});
  const mount={dataset:{orbit:"",dollZoom:""}};
  const view=bindDollView(T,cam,dom as unknown as HTMLCanvasElement,mount as unknown as HTMLElement,true,false,()=>armed,()=>hits++,undefined,stroke);
  const send=(type:string,x=250,y=250,button=0,extra={})=>dom.dispatchEvent(Object.assign(new Event(type),{clientX:x,clientY:y,button,pointerId:1,...extra}));
  return {send,view,cam,mount,hits:()=>hits,off:()=>armed=false};
}
it("互动不复位，拖动、右键和取消不触发点击，卸载后移除监听",()=>{
  const {send,view,cam,mount,hits,off}=setup();
  const start=mount.dataset.orbit;
  send("pointerdown");send("pointermove",450,110);send("pointerup",450,110);
  send("pointerdown",240,220,2);send("pointermove",250,270,2);send("pointerup",250,270,2);
  send("pointerdown");send("pointercancel");expect(hits()).toBe(0);
  const moved=mount.dataset.orbit;
  expect(moved).not.toBe(start);
  send("pointerdown");send("pointerup");send("dblclick");expect(hits()).toBe(1);
  expect(mount.dataset.orbit).toBe(moved);
  send("wheel",310,270,0,{deltaY:-4000,deltaMode:0});expect(mount.dataset.dollZoom).toBe("11.00");
  expect(cam.position.toArray().every(Number.isFinite)).toBe(true);
  off();send("dblclick");expect(mount.dataset.orbit).toBe(start);
  view.dispose();send("pointerdown");send("pointermove",400,330);expect(mount.dataset.orbit).toBe(start);
});
it("视线分别驱动双眼并在离开后回中",()=>{
  const {view,send}=setup(),face=new T.Mesh();
  face.morphTargetDictionary={Fcl_EYE_Close:0,eyeLookOutLeft:1,eyeLookInRight:2,eyeLookUpLeft:3};
  const weights=face.morphTargetInfluences=[0,0,0,0];
  const driver=createExpressionDriver(face);
  send("pointermove",485,50);driver.update(.12,0,"calm",view.gaze(.45,true));
  expect(weights[1]).toBeGreaterThan(.6);expect(weights[1]).toEqual(weights[2]);expect(weights[3]).toBeGreaterThan(.4);
  send("pointerleave");expect(view.gaze(1,true).length()).toBeLessThan(.002);
  view.dispose();
});

it("连点两次轻触也不复位镜头，主动复位仍生效",()=>{
  let count=0;
  const {view,send,mount,off}=setup(()=>{count++;return true});
  off();
  const start=mount.dataset.orbit;
  send("pointerdown");send("pointermove",388,212);send("pointerup",388,212);
  const moved=mount.dataset.orbit;
  for(let i=0;i<2;i++){send("pointerdown");send("pointerup")}
  send("dblclick");
  expect(count).toBe(2);
  expect(mount.dataset.orbit).toBe(moved);
  view.resetView();
  expect(mount.dataset.orbit).toBe(start);
  view.dispose();
});
