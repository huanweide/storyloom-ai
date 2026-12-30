import {describe,it,expect} from "vitest";
import {castAt,stageSeats,watchAge} from "../../components/game/saga/TownStage";
import {ageMark} from "../../components/game/saga/role-age";
import {visitView} from "./town-visit";
type View=Parameters<typeof castAt>[0];
const scene=(names:string[])=>{
 const base=visitView({clock:{period:1,day:1}},"我",{我:{}});
 const night={...base.v.night,seen:[]};
 return {...base,v:{...base.v,night},entry:{...base.entry,n:night},manuscripts:{records:[]},people:names,sleeping:["乙"],residents:[],relics:[],opening:"",
   watch:{...base.watch,patrol:["丙"],ages:{丙:29}}} satisfies View;
};
const card=(name:string,role:string,age?:number)=>({name,role,age,bio:"",title:"",gender:"",avatarUrl:"",isSelf:false});
describe("城镇场景的在场与站位",()=>{
 it("空场不会从已离场角色中补人",()=>{
   expect(castAt(scene([]),[card("不在","掌柜")],[])).toEqual([]);
 });
 it("只按现场名单，重复名只占一席，保留睡眠和年龄",()=>{
   const x=scene(["乙","甲","乙","丙"]);
   const people=castAt(x,[card("甲","掌柜",46),card("乙","随从"),card("丁","掌事")],["乙"]);
   expect(people.map(p=>p.name)).toEqual(["甲","乙","丙"]);
   expect(people.map(p=>ageMark(p.age))).toEqual(["46岁","年岁不详","29岁"]);
   expect(people[1].sleeping).toBe(true);
   expect(watchAge(x,"无名")).toBeUndefined();
   expect(stageSeats(people,"counter",true)).toEqual([32,12,52]);
 });
 it("巡夜位置靠门，年龄以角色卡为先",()=>{
   const x=scene(["甲","乙","丙","戊","己"]);
   const people=castAt(x,[card("甲","掌柜",39),card("丙","护卫",41)],["乙"]);
   const places=stageSeats(people,"arena",false);
   expect(new Set(places).size).toBe(5);
   expect(people.at(-1)?.age).toBe(41);
   expect(places.at(-1)).toBe(Math.max(...places));
 });
 it("多人换页前后都能找到原人，巡夜不会盖住物件",()=>{
   const x=scene(["甲","乙","丙","丁","戊","己","庚"]);
   const all=castAt(x,[],["乙"]);
   expect(all).toHaveLength(7);
   for(let i=0;i<all.length;i+=3){
     const seats=stageSeats(all.slice(i,i+3),"street",true);
     expect(seats.every(left=>left<=52)).toBe(true);
     expect(new Set(seats).size).toBe(seats.length);
   }
 });
 it("档案年龄缺失和零岁不能混淆",()=>{
   expect([null,undefined,"?",NaN,-2].map(ageMark)).toEqual(Array(5).fill("年岁不详"));
   expect(ageMark(0)).toBe("0岁");
 });
});
