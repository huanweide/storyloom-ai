import { mutualInvitation } from "./rain-test-seat";
import { expect,it } from "vitest";
import { brothelSheetsSeed,emptyBrothelState } from "./brothel";
import { visitState } from "./town-visit";
import { rainView,rainStep,type RainState } from "./rain-house";

it("私席保留原有记录，演出另查双方当前是否已离席或撤回同意",()=>{
 const s:RainState={session:"舞台检查",me:"阿青",round:2,
  sheets:{...brothelSheetsSeed(),阿青:{name:"阿青",gender:"女",age:27,status:{stamina:80}}},
  ext:{brothel:{...emptyBrothelState(),entered:true},townVisit:visitState({venue:"brothel",room:"hall"}),
       clock:{day:1,period:2},economy:{wallet:{amount:500,currency:"灵石"}}}};
 rainStep(s,{op:"book",name:"柳眠"});
 mutualInvitation(s);
 expect(rainView(s).seat?.agreed).toBe(true);
 for(const name of ["阿青","柳眠"]){
  const initial=s.sheets[name];
  for(const change of [{consent:false},{relationState:{...initial.relationState,consent:false}},{away:true},
       {unavailable:true},{canParticipate:false},{trainingState:{fainted:true}},{minor:true},{isMinor:true}]){
    s.sheets[name]={...initial,...change};
    expect(rainView(s).seat?.canStage).toBe(false);
  }
  s.sheets[name]=initial;
 }
 expect(rainView(s).seat?.canStage).toBe(true);
});
