import {expect,it} from "vitest";
import {personalAction, personalBlock} from "./personal-action";
import {adjustRepute} from "./reputation";
const input={
  name:"沈砚", player:"沈砚", gender:"male" as const, action:"self_masturbation" as const,
  place:"东街", publicPlace:true, round:4, present:["沈砚","苏云","苏云"],
  repute:adjustRepute(null,{name:"沈砚",fame:12}).book, id:"test-1",
};
it("同一回执不重复扣声望，只有目击者记得",()=>{
  const first=personalAction(input);
  expect(first.repute.chars.沈砚.fame).toBe(10);
  expect(first.events.at(-1)?.knownBy).toEqual(["沈砚","苏云"]);
  expect(personalAction({...input,...first}).duplicate).toBe(true);
});
it("独处、私室与日常行为不扣声望，累计称号按人分开",()=>{
  let state;
  for(const id of ["one","two","three"]){
    const next=personalAction({...input,present:[],id,state});
    expect(next.repute.chars.沈砚.fame).toBe(12);
    state=next.state;
  }
  expect(state?.title).toBe("撸管仙人");
  expect(personalAction({...input,publicPlace:false}).repute.chars.沈砚.fame).toBe(12);
  const other=personalAction({...input,name:"苏云",gender:"female",action:"brothel_qin"});
  expect(other.state.title).toBe("");
  expect(other.state.solo).toBe(0);
});
it("衣物未脱、无在场权限、失去意识时不可执行",()=>{
  const actor={age:24,gender:"male",attire:{worn:{underwear:{name:"平角裤"}}}};
  expect(personalBlock(actor,input.action,true,true)).toContain("平角裤");
  expect(personalBlock(actor,"brothel_qin",false,true)).toBeTruthy();
  expect(personalBlock(actor,"brothel_qin",true,false)).toBeTruthy();
  expect(personalBlock({...actor,fainted:true},"brothel_qin",true,true)).toBeTruthy();
  expect(personalBlock({...actor,age:17},input.action,true,true)).toBeTruthy();
});
