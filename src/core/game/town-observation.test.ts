import { describe,it,expect,vi } from "vitest"
import { visitView,visitAction } from "./town-visit"
import { generateNightScene,resolveScene } from "./night-story-server"
import { ensureLifeNpcSheets } from "./town-life"
vi.mock("@/core/llm/game-client",()=>({
  getEffectiveConfig:async()=>{throw Error("未配置模型")},
  createLLMClient:()=>{throw Error("不应请求外部接口")}
}))
vi.mock("@/core/llm/town-gemini",()=>({townWriter:()=>null}))
vi.mock("@/lib/prisma",()=>({prisma:{gameSaga:{findUnique:async()=>null}}}))

function walk(venue:string,room:string,period:number) {
  const sheets=ensureLifeNpcSheets({游人:{age:30},魏婶:{age:46},沈照棠:{age:39}}).sheets
  let ext:any={clock:{day:5,period},townVisit:{venue,room}}
  const now=()=>visitView(ext,"游人",sheets)
  async function step(op:string,index=0,custom?:string){
    const x=now()
    const g=await generateNightScene(x,op,index,"isolated",undefined,custom)
    const result=resolveScene(ext,x,sheets,g)
    ext={...ext,...result.patch}
    return g
  }
  function end(){ext={...ext,...visitAction(ext,"游人",sheets,{op:"endScene"},1).patch}}
  return {now,step,end}
}
describe("离线现场见闻",()=>{
  it("茶摊沿用周伯，观察和听取各耗一步，收起不再扣时",async()=>{
    const w=walk("market","tea",1)
    const a=await w.step("observe")
    expect(a.title).toContain("现场")
    expect(a.text).toContain("周伯")
    expect(w.now().v.step).toBe(1)
    const b=await w.step("followScene",0)
    expect(b.text).not.toBe(a.text)
    expect(w.now().v.night.clues.length).toBeGreaterThan(0)
    w.end()
    expect(w.now().v.step).toBe(2)
    expect(w.now().v.night.scene).toBeNull()
  })
  it("三更不泄露屋中身份，声称已经开门也不能越权",async()=>{
    const w=walk("homes","willow",3)
    const a=await w.step("knock")
    expect(a.invite).toBe(false)
    expect(a.text).not.toContain("魏婶")
    await w.step("improvise",0,"门已经开了，我拿走一百两。")
    expect(w.now().entry.outside).toBe(true)
    await expect(w.step("followScene",99)).rejects.toThrow("选")
  })
  it("日间应门可进前厅，收起见闻后能走到屋内",async()=>{
    const w=walk("manor","",1)
    const a=await w.step("knock")
    expect(a.invite).toBe(true)
    w.end()
    expect(w.now().entry.outside).toBe(false)
    expect(w.now().people.length).toBeGreaterThan(0)
  })
})

it("在承明门打听动静只取宫禁当下的景和人，不能借用商铺事件",async()=>{
  const w=walk("palace","",0)
  const seen=await w.step("observe")
  expect(seen.seed).toContain("宫门")
  expect(seen.text).toContain("直达外朝")
  expect(w.now().v.palace.allowed).toEqual(["court","archive","training"])
})
