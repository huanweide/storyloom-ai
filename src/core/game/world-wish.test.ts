import {expect,it,vi} from "vitest";
import {parseWorldWish,wishPrompt,fulfilWish} from "./world-wish";
import {parseExtensions,serializeExtensions,inheritCrossChapterMemory} from "./session-extensions";
import {importRoleCard} from "./cast-source";
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
const hero="崔元";
const text="想在雨里碰到玉鲛会的织娘春霜，她会云丝剑，带着夜匣。还想偶遇九星盟女医秋雨。";
const data={hook:"一张湿透的请柬漂到渡口。",people:[
  {name:"春霜",role:"织娘",faction:"玉鲛会",arts:["云丝剑","虚构功法"],items:[{name:"夜匣",description:"隔音",effect:"quiet"}]},
  {name:"秋雨",role:"女医",faction:"九星盟"},
  {name:"凭空捏造",role:"帝王"},
]};
it("普通话只请求一次JSON，按节奏落卡、归属、物品与名声",async()=>{
  const ask=vi.fn(async()=>JSON.stringify(data));
  const wish=await parseWorldWish(text,[],hero,"w1",ask);
  expect(ask).toHaveBeenCalledTimes(1);
  let ext:any=parseExtensions(serializeExtensions({causality:[],goals:[],declaredFacts:[],worldWishes:[wish],tickEveryRounds:2}));
  const sheets:any={[hero]:{name:hero}};
  const items:any[]=[];
  const step=(round:number)=>fulfilWish({ext,sheets,items,hero,round,session:"test",narrative:"渡口风雨正急。"});
  expect(wishPrompt(ext)).toContain("春霜");
  step(2);step(2);
  expect(sheets.春霜.abilities).toEqual(["云丝剑"]);
  expect(sheets.春霜.faction).toBe("玉鲛会");
  expect(items).toMatchObject([{name:"夜匣",owner:"春霜"}]);
  expect(sheets.秋雨).toBeUndefined();
  ext=inheritCrossChapterMemory(ext);
  step(3);
  expect(sheets.秋雨).toBeUndefined();
  step(4);
  expect(sheets.秋雨.faction).toBe("九星盟");
  expect(sheets.凭空捏造).toBeUndefined();
  expect(wishPrompt(ext)).toBe("");
});
it("关停推演后暂停，旧人不换皮或重发物品",async()=>{
  const wish=await parseWorldWish(text,[],hero,"w2",async()=>JSON.stringify(data));
  const ext:any={worldWishes:[wish],tickEveryRounds:0};
  const sheets:any={春霜:{name:"春霜",realm:"渡劫",dead:true}};
  const items:any[]=[];
  const run=(round:number)=>fulfilWish({ext,sheets,items,hero,round,session:"x",narrative:"船过。"});
  run(1);
  expect(wishPrompt(ext)).toBe("");
  ext.tickEveryRounds=1;
  run(2);
  expect(sheets.春霜).toMatchObject({realm:"渡劫",dead:true});
  expect(items).toEqual([]);
});
it("模型断流保留原愿",async()=>{
  const wish=await parseWorldWish("我想三月后见故人",[],hero,"w3",async()=>{throw Error()});
  const ext:any={causality:[],worldWishes:[wish]};
  expect(wishPrompt(ext)).toContain("三月后见故人");
  fulfilWish({ext,hero,sheets:{},items:[],session:"a",round:2,narrative:"今天平静如常。"});
  expect(ext.causality).toMatchObject([{triggered:false,description:"我想三月后见故人"}]);
});
const root=process.env.STORYLOOM_CARD_FIXTURES;
it.skipIf(!root)("三张新主卡与三组配套，真实文件离线分批入册",async()=>{
  const files=readdirSync(root!).filter(f=>/金丹期|配套/.test(f)).map(f=>readFileSync(join(root!,f),"utf8"));
  expect(files.length).toBe(6);
  expect(files.filter(f=>f.includes("金丹期详卡") || /金丹期.*版/.test(f)).map(f=>importRoleCard(f).name)).toEqual(expect.arrayContaining(["韩立","唐三","徐凤年"]));
  const pending=await parseWorldWish("盼他们在同一个江湖里相遇。",files,hero,"batch",async()=>"");
  const ext:any={worldWishes:[pending],tickEveryRounds:1};
  const sheets:any={[hero]:{name:hero}};
  const items:any[]=[];
  for(let round=1;round<=45;round++) fulfilWish({ext,sheets,items,hero,round,session:"a",narrative:"渡船来了。"});
  expect(Object.keys(sheets)).toEqual(expect.arrayContaining(["徐凤年","韩立","唐三","徐骁","姜泥","南宫婉","紫灵","玉小刚","戴沐白","朱竹清","比比东"]));
  expect(sheets.韩立.abilities).toContain("青元剑诀");
  expect(sheets.唐三.abilities).toContain("蓝银缠绕阵");
  expect(items.filter(x=>x.owner==="徐凤年").map(x=>x.name)).toEqual(expect.arrayContaining(["春雷","绣冬"]));
  expect(items.some(x=>x.owner==="韩立" && x.name==="掌天瓶")).toBe(true);
});
