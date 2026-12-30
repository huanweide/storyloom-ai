import { describe, it, expect } from "vitest";
import { DUET_SHOTS, canPlayDuet, describeDuet, previewWear, resolveDuetShotInfo, type DuetInput } from "./duet-stage";
const example:DuetInput={
  first:{name:"清芷",gender:"female",age:22},
  second:{name:"长风",gender:"male",age:23},
  agreed:true,
};
describe("V4.7 演出请求",()=>{
  it("十二个场次均可选，四个组合和三段节拍分别传入，禁止发送人物名",()=>{
    expect(DUET_SHOTS.map(x=>x.no)).toEqual(Array.from({length:12},(_,i)=>i+1));
    for(const one of ["female","male"] as const)for(const two of ["female","male"] as const){
      for(const cue of DUET_SHOTS)for(const phase of ["slow","fast","climax"] as const){
        const input = {...example,initial:cue.no,phase,first:{...example.first,gender:one},second:{...example.second,gender:two}};
        const req=describeDuet(input)!;
        const u=new URL(req.src,"http://localhost");
        expect(u.pathname).toBe("/dolls/actions/duet-v47.html");
        expect([u.searchParams.get("shot"),u.searchParams.get("cast"),u.searchParams.get("phase")]).toEqual([String(cue.no),one[0]+two[0],phase]);
        expect(JSON.stringify(req)).not.toMatch(/清芷|长风/);
      }
    }
  });
  it("同一游戏槽的两个细分选项互不串用",()=>{
    for(const [action,shot] of [["vaginal",2],["anal",2],["oral",6],["deepthroat",6]] as const){
      const req=describeDuet({...example,action})!;
      expect(req.shot).toBe(shot);
      expect(req.init.action).toBe(action);
      expect(req.src).toContain("action="+action);
    }
    expect(describeDuet({...example,slot:"cowgirl"})?.shot).toBe(4);
    expect(describeDuet({...example,slot:"wall_press",skinId:"palace_crimson"})?.src).toContain("room=3");
    expect(describeDuet({...example,action:"oral",initial:8})?.init.action).toBe("");
    expect(describeDuet({...example,action:"vaginal",first:{...example.first,gender:"male"}})?.init.action).toBe("anal");
  });
  it("默认收起，未填年龄视为成年；明确未成年、显式拒绝或不可参加才拦截",()=>{
    expect(canPlayDuet(example)).toBe(true);
    for(const first of [{age:null},{age:undefined}]){
      expect(describeDuet({...example,first:{...example.first,...first}})).toBeTruthy();
    }
    for(const first of [{age:NaN},{age:17},{age:Infinity},{age:"18a"},{minor:true},{isMinor:true},
     {canParticipate:false},{fainted:true},{gender:"unknown"},{name:""}]){
      for(const who of ["first","second"] as const){
        const input={...example,[who]:{...example[who],...first}} as DuetInput;
        expect(describeDuet(input)).toBeNull();
      }
    }
    expect(describeDuet({...example,agreed:false})).toBeNull();
    expect(describeDuet({...example,action:"rape"})).toBeNull();
    expect(describeDuet({...example,first:{...example.first,age:18}})).toBeTruthy();
  });
  it("衣柜与袜层只传当前名称和状态，空数据和人物道具不泄漏",()=>{
    const item={itemId:"private",name:"月白鞋",state:"worn"};
    const apparel={worn:{shoes:item,top:{name:"外衫",state:"half"},restraint:item},sockLayers:[item],marks:[{name:"trace"}],off:{other:"secret"}};
    const wear=previewWear(apparel);
    expect(wear).toEqual({worn:{shoes:{name:"月白鞋",state:"worn"},top:{name:"外衫",state:"half"}},sockLayers:[{name:"月白鞋",state:"worn"}]});
    expect(previewWear(null)).toBeUndefined();
    expect(previewWear({worn:{}})).toEqual({worn:{}});
    expect(JSON.stringify(wear)).not.toMatch(/itemId|trace|secret/);
    expect(item.itemId).toBe("private");
  });
});
it("上游已明确禁止的角色不因旧同意字段或正确年龄重新获得入口",()=>{
 for(const mark of [{minor:true},{isMinor:true},{canStage:false},{away:true},{unavailable:true},
   {consent:false},{relationState:{consent:false}},{trainingState:{fainted:true}},{canParticipate:false}]){
   expect(canPlayDuet({...example,second:{...example.second,...mark}})).toBe(false);
   expect(canPlayDuet({...example,first:{...example.first,...mark}})).toBe(false);
 }
});
it("resolveDuetShotInfo 正确映射新增槽位与动作并区分精确/近似镜头",()=>{
  expect(resolveDuetShotInfo({ action: "titjob" })).toMatchObject({ no: 5, title: "雪拥双峰", exact: true });
  expect(resolveDuetShotInfo({ action: "handjob", slot: "hand_foot_edge" })).toMatchObject({ no: 7, title: "枕畔耳语", exact: false });
  expect(resolveDuetShotInfo({ slot: "intercrural" })).toMatchObject({ no: 4, title: "回身反骑", exact: false });
  expect(resolveDuetShotInfo({ slot: "brothel_qin" })).toMatchObject({ no: 12, title: "奉茶辞履", exact: false });
  expect(resolveDuetShotInfo({ slot: "bound_struggle" })).toMatchObject({ no: 3, title: "掩唇轻颤", exact: false });
  expect(resolveDuetShotInfo({ slot: "embrace_kiss" })).toMatchObject({ no: 11, title: "相拥余温", exact: true });
});
