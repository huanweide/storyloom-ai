import {describe,it,expect} from "vitest";
import {bodyState,bodyActionBlock,bodyPrompt} from "./body-state";
const card={battleCaptive:{id:"x",holder:"阿飞",alias:"世子"},attire:{restraints:["rope"]}};
describe("随身在押",()=>{
 it("旧档不靠 imprisoned 标志也禁止反击、自行解缚和逃走，保留对话",()=>{
   expect(bodyState(card)).toMatchObject({captive:true,hands:false,mobility:"fixed",strenuous:false,speech:"clear"});
   for(const actionText of ["拔剑","奋力反击","我挣脱绳索","暗中解开绳结","逃离"]) expect(bodyActionBlock(card,{actionText,actionType:"custom"}),actionText).toBeTruthy();
   expect(bodyActionBlock(card,{actionText:"传音回应",actionType:"custom"})).toBeNull();
   expect(bodyPrompt(card,"徐凤年")).toContain("不能反抗");
 });
});
