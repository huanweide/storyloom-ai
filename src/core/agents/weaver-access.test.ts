import { describe,it,expect } from "vitest";
import { readFileSync } from "node:fs";
import { canQuery, queryTools } from "./weaver-access";
const read = (path:string) => readFileSync("src/"+path,"utf8");
describe("织梦人权限",()=>{
  it("27 项注册工具全部明确归类，只读拒绝写入及未知工具",()=>{
    const names = Array.from(read("core/agents/tool-registry.ts").matchAll(/    name: "([a-z_]+)"/g),m=>m[1]);
    const writes = ["character_create","character_update","character_delete","lore_create","lore_update","lore_delete","outline_create","outline_update","outline_delete","foreshadowing_create","foreshadowing_update","chapter_generate","relation_sync"];
    expect(names.sort()).toEqual([...queryTools,...writes].sort());
    expect(queryTools.length).toBe(14);
    for(const name of [...writes,"unknown"]) expect(canQuery(name)).toBe(false);
    for(const name of queryTools) expect(canQuery(name)).toBe(true);
  });
  it("十项游戏提案在生成、展示与执行端一致",()=>{
    const root="app/api/game/saga/[sagaId]/assistant/";
    const ops = read(root+"route.ts").split("const OP_TYPES = [")[1].split("] as const")[0].match(/[a-z_]+/g)!;
    const labels = read("components/game/saga/GameAssistantPanel.tsx").split("const OP_LABEL:")[1].split("};")[0];
    const apply = read(root+"apply/route.ts");
    expect(ops.length).toBe(10);
    for(const op of ops) { expect(labels).toContain(op+":"); expect(apply).toContain('type === "'+op+'"'); }
  });
});
