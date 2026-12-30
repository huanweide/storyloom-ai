import { describe,expect,it } from "vitest"
import { visitView, visitAction, visitPrompt } from "./town-visit"
import { ensureLifeNpcSheets } from "./town-life"
import { parseExtensions, mergeExtensions } from "./session-extensions"

const me="行人"
const who="周伯"
function play(){
  const sheets=ensureLifeNpcSheets({[me]:{age:27}}).sheets
  let ext:any={clock:{day:8,period:1},townVisit:{venue:"market",room:"tea",zone:"stall"},townBag:{"新茶":1}}
  const view=()=>visitView(ext,me,sheets)
  const act=(op:string,target=who)=>{
    const result=visitAction(ext,me,sheets,{op,target},1)
    ext=parseExtensions(JSON.parse(JSON.stringify(mergeExtensions(ext,result.patch))))
    return result.msg
  }
  return {sheets,act,view,get ext(){return ext}}
}
describe("街坊回礼",()=>{
  it("旧档补齐三位行当人物，重复进城不重建",()=>{
    const first=ensureLifeNpcSheets({老赵:{isTownNpc:true,townVenue:"shop",bio:"旧事"}})
    expect(first.sheets.老赵).toMatchObject({age:47,bio:"旧事"})
    expect(first.sheets.锦娘.age).toBe(32)
    expect(first.sheets.老瘸.age).toBe(55)
    expect(ensureLifeNpcSheets(first.sheets).changed).toBe(false)
  })
  it("交茶后隔日才有回音，信任、行囊、推演随存档保留",()=>{
    const p=play()
    expect(p.act("helpNeighbor")).toContain(who)
    expect(p.ext.townBag?.新茶).toBeFalsy()
    expect(p.view().city.rows.find(r=>r.name===who)?.trust).toBeGreaterThan(0)
    expect(()=>p.act("receiveThanks")).toThrow()
    expect(visitPrompt(p.ext,me,p.sheets)).toContain("回礼")
    p.ext.clock.day++
    expect(p.act("receiveThanks")).toContain("接头暗号")
    expect(p.ext.townBag.接头暗号).toBe(1)
    expect(()=>p.act("receiveThanks")).toThrow()
    p.ext.townBag.新茶=1
    expect(()=>p.act("helpNeighbor")).toThrow()
  })
  it("场外、失物、冒名和故人不结算",()=>{
    const p=play()
    expect(()=>p.act("helpNeighbor","锦娘")).toThrow()
    p.ext.townBag={}
    expect(()=>p.act("helpNeighbor")).toThrow()
    p.ext.townBag.新茶=1
    p.act("helpNeighbor")
    p.ext.clock.day++
    p.sheets.周伯.dead=true
    expect(()=>p.act("receiveThanks")).toThrow()
    expect(p.ext.townBag?.接头暗号).toBeFalsy()
  })
})