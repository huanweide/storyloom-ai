import {it,expect} from "vitest";
import {foldMemory,type Note} from "./ledger";
import {sourceKey} from "./source-key";
import {matchNotes,memoryBundle} from "./shared";
import {adaptBook} from "./adapt";
const rows=[
 {title:"第一回",content:"鲁达离城",index:1,wordCount:4},
 {title:"第二回",content:"鲁智深圆寂",index:2,wordCount:5},
 {title:"第三回",content:"梦见智深",index:3,wordCount:4}
];
const notes:Note[]=rows.map((row,i)=>({...row,sourceKey:sourceKey(row.title+row.content),summary:row.content,
 memory:{people:[[i?"鲁智深":"鲁达","鲁达、先生、军师",["离城","六和寺圆寂","梦中相见"][i]],["店小二","","伙计"]],links:[],world:[],clues:[]}}));
it("正文一致可忽略空行，换序、同名改文不能复用",()=>{
 expect(matchNotes([{...rows[0],content:"鲁达\n离城"}],notes)).toHaveLength(1);
 expect(matchNotes([...rows].reverse(),notes)).toBeNull();
 expect(matchNotes([{...rows[0],content:"鲁达归城"}],notes)).toBeNull();
});
it("从已选正文重建，不读未选回目",()=>{
 const picked=matchNotes([rows[0],rows[2]],notes)!;
 expect(picked.map(n=>n.index)).toEqual([1,2]);
 expect(JSON.stringify(picked)).not.toContain("圆寂");
});
it("去泛称，身后梦境不复活",()=>{
 const g=foldMemory(notes);
 expect(g.people).toHaveLength(1);
 expect(g.people[0].aliases).toEqual(["鲁智深"]);
 expect(g.people[0].bio).toContain("圆寂");
 const book={book:"测试",notes,titles:rows.map(r=>r.title),tail:"梦见智深",fallback:false};
 expect(adaptBook(book,"续写").hero).toBe("");
 expect(memoryBundle(book).characters[0].background).toContain("已故");
});
it("同名异序的囚禁线索合并，保留回收事件和不同人物",()=>{
 const clues=[["石秀卢俊义被困北京城","埋下"],["卢俊义石秀被囚","推进"],["卢俊义石秀被囚","回收"],["李四石秀被囚","埋下"]];
 const timeline:Note[]=clues.map(([k,p],i)=>({index:i+1,title:k,memory:{people:[["石秀","",""],["卢俊义","",""],["李四","",""]],world:[],links:[],clues:[[k,p,k]]}}));
 const t=foldMemory(timeline).threads;
 expect(t).toHaveLength(2);expect(t[0].history).toHaveLength(3);expect(t[0].phase).toBe("回收");
});

it("地点、势力和关系在两条入口分类一致",()=>{
 const book={book:"山",notes:[{title:"初见",index:1,memory:{people:[],clues:[],world:[["六和寺","寺院"],["禁军","军队"]],links:[["甲方","隶属","禁军"]]}}],titles:["初见"],tail:"",fallback:false} satisfies import("./adapt").SourceBook;
 const expected=["geography","faction","character_relationship"];
 expect(adaptBook(book,"同人").lore.map(c=>c.category)).toEqual(expected);
 expect(memoryBundle(book).loreEntries.map(c=>c.category)).toEqual(expected);
});

it("非同一人的共用别号不串卡",()=>{
 const graph=foldMemory([{index:1,title:"山寨",memory:{people:[["石勇","石将军","甲"],["陶宗旺","石将军","乙"]],world:[],links:[],clues:[]}}]);
 expect(graph.people.map(p=>p.name)).toEqual(["石勇","陶宗旺"]);
 expect(graph.people.flatMap(p=>p.aliases)).not.toContain("石将军");
});
