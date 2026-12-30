import {it,expect} from "vitest";
import {palaceCast} from "./palace";
import {emptyJusticeState,openCase} from "./justice";
import {visitAction,visitView} from "./town-visit";
const me="景安",sheets={...palaceCast({},me),[me]:{age:24,gender:"男"}};
const step=(ext:any,b:any)=>visitAction(ext,me,sheets,b,3,.9,[]).patch as any;
const enter={op:"enter",venue:"palace"};
it("通缉到城门就被捕，指向真实案件",()=>{
 const law=openCase(emptyJusticeState(),{crime:"theft",round:1}).state;
 const out=step({justice:law},enter);
 expect(out.townVisit.venue).toBe("justice");
 expect(out.justice.cases[0].status).toBe("custody");
 expect(out.justice.litigation.trials[0].caseRef).toBe(law.cases[0].id);
});
it("不可直接买或白领内苑巡签",()=>{
 const ext={...step({},enter),economy:{wallet:{amount:500}}};
 expect(visitView(ext,me,sheets).palace?.allowed).toEqual(["court","archive","training"]);
 expect(()=>step(ext,{op:"palaceUniform",kind:"guard",action:"buy",amount:58})).toThrow(/禁|购买|不卖/);
 expect(()=>step(ext,{op:"palaceDuty"})).toThrow(/差遣|凭|资格/);
});