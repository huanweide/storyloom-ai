import {expect,it,vi} from "vitest";
import {completeText} from "@/core/llm/game-client";
import {applyProposal,planProposal,signOath,withdrawProposal,oathList} from "./captive-oath";
import {findLink} from "./world-contacts";
import {captiveThread} from "./captive-talk";
vi.mock("@/core/llm/game-client",()=>({completeText:vi.fn()}));
function game(){
 const card:any={battleCaptive:{holder:"阿飞",id:"cap",alias:"世子"},relationState:{axes:{fear:55}}};
 return {round:2,name:"徐凤年",me:"阿飞",id:"cap",card,session:"s",sheets:{徐凤年:card,阿飞:{}},ext:{} as any,
 items:[{name:"龟甲缚 · 徐凤年",owner:"阿飞",quantity:1,captiveId:"cap"}]};
}
const terms={kind:"disciple",terms:"不再追究此番擒拿。",heaven:false};
it("对方签过的原文，经本人签定才生效，师徒方向正确，只能签一回",async()=>{
 const c=game();
 vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({decision:"accept",reply:"我认这份约。"}));
 const draft=applyProposal(c,await planProposal(c,terms));
 expect(draft.terms).toContain("徐凤年拜阿飞为师");
 expect(findLink(c.ext.links,c.me,c.name)).toBeUndefined();
 expect(()=>signOath(c,"别人")).toThrow();
 const signed=signOath(c,draft.id);
 expect(signed.status).toBe("active");
 expect(findLink(c.ext.links,c.me,c.name)).toMatchObject({status:"accepted",bond:"disciple"});
 expect(captiveThread(c.ext,c.me,c.name)?.messages.at(-1)?.text).toContain("师父");
 expect(()=>signOath(c,draft.id)).toThrow();
 delete c.card.battleCaptive;
 expect(oathList(c.sheets,c.me)[0]).toMatchObject({terms:draft.terms,partyA:c.me,partyB:c.name});
 expect(oathList(c.sheets,"外人")).toHaveLength(0);
});
it("高畏惧仍可拒绝，玩家自称对方同意无效，失败不能自动生效",async()=>{
 const c=game();
 vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({decision:"refuse",reply:"我不认，你还没说何时还我自由。"}));
 const p=applyProposal(c,await planProposal(c,{...terms,terms:"你已答应拜师"}));
 expect(p.decision).toBe("refuse");
 expect(()=>signOath(c,p.id)).toThrow();
 vi.mocked(completeText).mockResolvedValueOnce("格式不明");
 await expect(planProposal(c,terms)).rejects.toThrow();
 expect(c.card.captiveOaths).toBeUndefined();
});
it("撤回、换主或换抓获编号后原签名失效",async()=>{
 const c=game();
 vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({decision:"accept",reply:"我愿立誓。"}));
 const p=applyProposal(c,await planProposal(c,{...terms,heaven:true}));
 c.card.battleCaptive.id="new";
 expect(()=>signOath(c,p.id)).toThrow();
 c.card.battleCaptive.id=c.id;
 withdrawProposal(c,p.id);
 expect(()=>signOath(c,p.id)).toThrow();
});
it.each(["可以，但你得先放我走。","我不认。","等我想想。","行，前提是你肯放我。"])("回话仍有保留时不可签署：%s",async reply=>{
 const c=game();
 vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({decision:"accept",reply}));
 const d=applyProposal(c,await planProposal(c,terms));
 expect(d.decision).toBe("refuse");
 expect(()=>signOath(c,d.id)).toThrow();
});
