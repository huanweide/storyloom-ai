import {buildOpeningOutline} from "@/lib/fanfic/create-novel";
import {it,expect} from "vitest";
import {sceneTail,adaptBook,type SourceBook} from "./adapt";
import {readMemory,foldMemory} from "./ledger";
const b:SourceBook={book:"山门",titles:["山下","寺中"],fallback:false,tail:"夜色渐深",notes:[
 {index:1,title:"山下",summary:"鲁达进山",memory:{people:[["鲁达","鲁提辖","军官"]],world:[["山门","鲁达驻足，日落关门"]],links:[["鲁提辖","任职","经略府"]],clues:[["鲁达之约","埋下","留下字条"]]}},
 {index:2,title:"寺中",summary:"智深出家",memory:{people:[["智深","鲁达","僧人"]],links:[],world:[],clues:[["智深之约","回收","履约"],["字条","推进","拆开"]]}}
]};
it("身份归并保留新状态、首见章节和关系",()=>{
 const g=foldMemory(b.notes);expect(g.people).toHaveLength(1);
 expect(g.people[0]).toMatchObject({name:"鲁达",bio:"僧人",at:1});
 expect(g.links[0].from).toBe("鲁达");expect(g.threads[0].phase).toBe("回收");
 expect(g.threads[0].history).toHaveLength(2);
});
it("共用称谓不会把两人合并",()=>{
 const m=readMemory({people:[["周一","掌柜",""],["周二","掌柜",""],["虚构","掌柜",""]]},"周一周二掌柜");
 expect(foldMemory([{index:1,title:"",memory:m}]).people).toHaveLength(2);
});
it("只借规则，排除人物和前情",()=>{
 const pack=adaptBook(b,"世界观");expect(pack.lore[0].content).toBe("日落关门");
 expect(JSON.stringify(pack)).not.toMatch(/鲁达|智深|字条|夜色/);
});
it("分岔前的线索仍未回收",()=>{
 const p=adaptBook({...b,notes:b.notes.slice(0,1),tail:"山下"},"同人");
 expect(p.threads[0].phase).toBe("埋下");expect(JSON.stringify(p)).not.toMatch(/智深|履约|寺中/);
});
it("人工合并以章序更新，保留原始数据",()=>{
 const p=adaptBook(b,"续写",{字条:"鲁达之约"});
 expect(p.threads[0].history).toHaveLength(3);expect(p.opening).toContain("夜色渐深");expect(adaptBook(b,"同人").threads).toHaveLength(2);
});

it("剔除回末预告和评点",()=>expect(sceneTail("听到铃声，寻寺去。”不是他投那个去处，有分教：火起。\n毕竟如何，且听下回分解。\n李和尚曰：评点")).toBe("听到铃声，寻寺去。”"));

it("写作指令不作章名",()=>expect(buildOpeningOutline(adaptBook(b,"续写").opening)).toMatch(/^第一章：余波。\n从末尾/));
