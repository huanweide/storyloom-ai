import { describe, expect, it } from "vitest";
import { groupDestinations, searchDestinations } from "./destination-groups";

const d = (name:string,source:string,region?:string)=>({ name,source,region });
describe("游历去处",()=>{
  it("当前位置可进入，不和地名混排，空组消失，来源不会改变地名",()=>{
    const g=groupDestinations([d("青石广场","此地","落石镇"),d("坊市","到过"),d("布庄","舆图"),d("山门","探得"),d("回春堂","市集")]);
    expect(g.here?.name).toBe("青石广场");
    expect(g.groups.map(x=>[x.label,x.rows.map(r=>r.name)])).toEqual([["到过",["坊市"]],["探得",["山门"]],["舆图",["布庄","回春堂"]]]);
  });
  it("地点只列一次，事件优先，旧档地点保留，游历现场排除脚下与本地地点",()=>{
    const g=groupDestinations([d("青石广场","此地"),d("古桥","舆图"),d("古桥","到过"),d("红桥","探得"),
      d("古渡","舆图"),{...d("古渡","秘境"),eventId:"e"},d("茶棚","听闻"),d("城墙下","到过")],new Set(["青石广场","红桥"]));
    expect(g.here).toBeUndefined();
    expect(g.groups.find(x=>x.label==="事件")?.rows).toEqual([{name:"古渡",source:"秘境",eventId:"e"}]);
    expect(g.groups.flatMap(x=>x.rows.map(r=>r.name)).sort()).toEqual(["古渡","古桥","茶棚","城墙下"].sort());
    expect(g.groups.find(x=>x.label==="到过")?.rows.map(r=>r.name)).toContain("古桥");
  });
  it("去掉无效占位，不造新地方，按地名和已知区域跨组查找",()=>{
    const g=groupDestinations([d("","舆图"),d("  ","到过"),d("未知","到过"),d("未命名地点","探得"),d("null","游历"),
      d("渡口甲","到过","海塘"),d("南渡口","约定","海塘"),d("南渡口","舆图")]);
    expect(g.groups.flatMap(x=>x.rows)).toHaveLength(2);
    expect(searchDestinations(g.groups," 海塘 ")).toHaveLength(2);
    expect(searchDestinations(g.groups,"南渡").map(x=>x.name)).toEqual(["南渡口"]);
    expect(searchDestinations(g.groups,"不存在")).toEqual([]);
  });
});
