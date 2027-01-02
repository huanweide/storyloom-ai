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
it.each(["别动刀了，我签！我拜你为师，但你说话得算数！","行，我认栽，放我一条生路行不行？"])("活人咬牙服软带转折或反问时不再误杀：%s",async reply=>{
 const c=game();
 vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({decision:"accept",reply}));
 const d=applyProposal(c,await planProposal(c,terms));
 expect(d.decision).toBe("accept");
});
it("放宽每方条款至一百六十字，一百二十字条款可正常拟定",async()=>{
 const c=game();
 vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({decision:"accept",reply:"行，我认栽签了。"}));
 const longTerms="我答应拜你为师，出去以后不找你麻烦也不派北凉的人寻你晦气，往后见了面也给你几分薄面，绝不因为今天的事跟你翻旧账。".repeat(2);
 expect(longTerms.length).toBeGreaterThan(72);
 expect(longTerms.length).toBeLessThanOrEqual(160);
 const d=applyProposal(c,await planProposal(c,{kind:"disciple",terms:longTerms,mine:"放我走，不伤我性命。",heaven:true}));
 expect(d.decision).toBe("accept");
});
it("普通约书显式与天道誓言强区分，严禁复读天道誓言",async()=>{
 const c=game();
 vi.mocked(completeText).mockResolvedValueOnce(JSON.stringify({decision:"accept",reply:"好，既然只是普通约书，本世子认了！"}));
 const d=await planProposal(c,{kind:"disciple",terms:"拜我为师",mine:"不伤害你，放你走",heaven:false});
 expect(d.decision).toBe("accept");
 const [sys,usr]=vi.mocked(completeText).mock.lastCall||[];
 expect(String(sys)).toContain("严禁再提『天道誓言不是儿戏』");
 expect(String(usr)).toContain("普通约书（不是天道誓言");
});
