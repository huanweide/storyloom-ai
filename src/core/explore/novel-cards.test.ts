import { expect, it } from "vitest";
import { novelCards } from "./novel-cards";
import type { AdoptedItem } from "./types";
const a: AdoptedItem = {id:"a",title:"沈绫",step:"protagonist",role:"protagonist",kind:"character",content:"修补师",timestamp:1,injectMode:"direct"};
it("改选主角时旧人选保留为配角",()=>{
 const [first,next]=novelCards([a,{...a,id:"b",title:"林舟"}],"林舟");
 expect(first.role).toBe("supporting");
 expect(next.role).toBe("protagonist");
 expect(a.role).toBe("protagonist");
});
it("自建人物走角色入册并保留人设",()=>{
 expect(novelCards([a],"沈绫")[0]).toMatchObject({name:"沈绫",content:"修补师",injectMode:undefined});
});
it("直注规则不改动",()=>{
 const rule:AdoptedItem={...a,step:"worldview",kind:"world",depth:0};
 expect(novelCards([rule],"沈绫")[0]).toBe(rule);
});
