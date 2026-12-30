import { expect,it,vi } from "vitest";
import { GET } from "./route";

const mock=vi.hoisted(()=>({get:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{gameSession:{findUnique:mock.get}}}));

it("地牢 GET 保留年龄与少龄标记冲突的拒绝结果，主角与对方均检查",async()=>{
 const one={age:26,gender:"male",consent:true};
 const two={age:25,gender:"female",consent:true,relationState:{imprisoned:true,consent:true,axes:{fear:0,trust:38,affection:40,desire:0},pressure:0}};
 const query=async(a:object,b:object)=>{
   mock.get.mockResolvedValueOnce({id:"test-stage",currentRound:2,extensions:{},saga:{id:"stub",playAsName:"松柏",characterSheets:{松柏:{...one,...a},青禾:{...two,...b}}}});
   const res=await GET(new Request("http://localhost/api/game/world/dungeon?sessionId=test-stage"));
   expect(res.status).toBe(200);
   const j=await res.json();
   expect(j.prisoners.map((p:{name:string})=>p.name)).toContain("青禾");
   return [j.self.canStage,j.prisoners[0].canStage];
 };
 for(const mark of [{minor:true},{isMinor:true},{unavailable:true},{consent:false},{away:true},{canParticipate:false}]){
   expect(await query(mark,{})).toEqual([false,true]);
   expect(await query({},mark)).toEqual([true,false]);
 }
 expect(await query({},{})).toEqual([true,true]);
});
