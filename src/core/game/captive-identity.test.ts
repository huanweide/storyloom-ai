import {packVerb,resolvePackOperation} from "./pack-operation";
import {it,expect} from "vitest";
import {findCaptive,releaseCaptive,captiveRecall,shownInPerson} from "./captive";
const holder="阿飞", id="cap";
const proof={name:"龟甲缚 · 徐凤年",quantity:1,captiveId:id,owner:holder,bound:holder,category:"quest",source:"战后擒获",acquiredRound:1};
it("抓获凭据不能当道具用",()=>{
 expect(packVerb(proof)).toBe("传音");
 expect(()=>resolvePackOperation([proof],holder,{kind:"use",item:proof.name})).toThrow("在押");
});
const make=()=>({徐凤年:{battleCaptive:{id,holder,alias:"世子"},attire:{restraints:["rope","wrist"]}}});
it("以真人而非别名、持有人和唯一凭据核验，重名、重复、错主不授予权限",()=>{
 const s=make();
 expect(findCaptive(s,[proof],holder,id)?.name).toBe("徐凤年");
 for(const list of [[proof,proof],[{...proof,captiveId:undefined}],[{...proof,owner:"乙"}],[{...proof,quantity:2}]])expect(findCaptive(s,list,holder,id)).toBeUndefined();
 expect(findCaptive({...s,乙:s.徐凤年},[proof],holder,id)).toBeUndefined();
});
it("出示回执排除抓获前与非本人出示的证言",()=>{
 const show={kind:"witness",who:["阿飞","徐骁"],line:"阿飞向徐骁出示「龟甲缚 · 徐凤年」，徐骁看过后把它还给了你。"};
 const caught={kind:"deed",line:"阿飞以龟甲缚擒住徐凤年，带在身边。"};
 const card={battleCaptive:{id,holder,alias:"徐凤年"}};
 expect(shownInPerson(card,[show,caught])).toEqual([]);
 expect(shownInPerson(card,[caught,show,{kind:"witness",who:["徐骁","路人"],line:"转述"}])).toEqual(["徐骁"]);
});
it("放人同时消凭据并记忆，不能再放一次",()=>{
 const s=make(),items=[proof];
 releaseCaptive(s,items,holder,id,2,"获救");
 expect(s.徐凤年).toMatchObject({attire:{restraints:["wrist"]},captiveHistory:[{line:expect.stringContaining("获救")}]});
 expect(captiveRecall(s.徐凤年)).toContain("受缚之辱");
 expect(items).toHaveLength(0);
 expect(()=>releaseCaptive(s,items,holder,id,2,"获救")).toThrow();
});
