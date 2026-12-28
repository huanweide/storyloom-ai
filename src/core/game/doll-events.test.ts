import {describe,it,expect} from "vitest";
import {applyTrainingButton,normalizeTrainingState} from "./training-buttons";
import {pregnancyVisible} from "./training-physiology";

describe("双人事件与衣物以外的状态",()=>{
  const run=(round:number,man:number,woman:number,swap=false,back=false)=>{
    const male=normalizeTrainingState({climaxGauge:man,stamina:100,health:100});
    const female=normalizeTrainingState({climaxGauge:woman,stamina:100,health:100});
    return applyTrainingButton({state:swap?male:female,actorState:swap?female:male,
      actorGender:swap?"female":"male",targetGender:swap?"male":"female",
      buttonId:swap?"cowgirl":back?"anal":"vaginal",actor:"甲",target:"乙",round});
  };
  it("女方单独结算、非受孕部位都不写入",()=>{
    for(let i=1;i<=24;i++){
      expect(run(i,0,99).creampie).toBe(false);
      expect(run(i,99,99,false,true).creampie).toBe(false);
    }
  });
  it.each([false,true])("事件只进入女方卡，重载保留记录且延迟揭晓 %s",swap=>{
    const list=Array.from({length:96},(_,i)=>run(i+1,99,0,swap));
    const hits=list.filter(r=>r.creampie);
    expect(hits.length).toBeGreaterThan(0);
    let seen=false;
    for(const res of hits){
      const state=normalizeTrainingState(JSON.parse(JSON.stringify(swap?res.actorState:res.state)));
      expect(state.creampieCount).toBe(1);
      expect(state.creampieHistory?.[0]?.round).toBe(state.lastCreampieRound);
      expect((swap?res.state:res.actorState)?.creampieCount).toBe(0);
      if(state.pregnancy){
        seen=true;
        expect(pregnancyVisible(state,state.pregnancy.revealRound-1)).toBe(false);
        expect(pregnancyVisible(state,state.pregnancy.revealRound)).toBe(true);
      }
    }
    expect(seen).toBe(true);
  });
});
