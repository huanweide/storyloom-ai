import {expect,it} from "vitest";
import {createAttention} from "./doll-attention";

it("经过只短看，静止不续追，关闭时回到自然姿态",()=>{
 const a=createAttention(),p={x:.9,y:-.9};
 const step=(n:number,enabled=true)=>Array.from({length:n},()=>({...a.frame(.025,p,enabled,1)}));
 const glance=step(55);
 expect(Math.max(...glance.map(x=>x.x))).toBeGreaterThan(.24);
 expect(glance.every(x=>x.shy===0&&Math.abs(x.turn)<4)).toBe(true);
 expect(step(180).at(-1)?.x).toBeCloseTo(0,3);
 a.touch(.94);step(14);const last=step(40,false).at(-1)!;
 expect(last.nod).toBeCloseTo(0,2);
 expect(last.shy).toBeCloseTo(0,2);
});
it("抚摸低头、抬眼、眨眼再避开，连续接触不重播开头",()=>{
 const a=createAttention();a.touch(1);
 const s=Array.from({length:150},(_,i)=>{if(i<56)a.touch(1);return {...a.frame(.025,{x:.7,y:-.8},true,2)}});
 const phases=[...new Set(s.map(x=>x.phase))];
 expect(phases.slice(0,5)).toEqual(["lower","peek","blink","avert","rest"]);
 expect(Math.max(...s.map(x=>x.blink))).toBeGreaterThan(.85);
 expect(Math.max(...s.map(x=>x.y))).toBeGreaterThan(.3);
 expect(Math.min(...s.map(x=>x.y))).toBeLessThan(-.25);
 expect(Math.max(...s.map(x=>x.nod))).toBeGreaterThan(6);
 expect(s.every(x=>Math.abs(x.turn)<=6&&Math.abs(x.nod)<=10&&Math.abs(x.x)<.65)).toBe(true);
});
