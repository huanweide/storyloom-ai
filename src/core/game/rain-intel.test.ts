import { describe, expect, it } from "vitest";
import { brothelSheetsSeed, emptyBrothelState } from "./brothel";
import { visitState } from "./town-visit";
import { worldStep, worldView } from "./rain-world";
import { parseExtensions, mergeExtensions } from "./session-extensions";
import type { RainState } from "./rain-house";

function start(): RainState {
  return {
    session: "tower0session", round: 2, me: "阿青",
    sheets: { ...brothelSheetsSeed(), 阿青: { age: 27, status: { stamina: 80 } } },
    ext: {
      clock: { day: 3, period: 2 },
      brothel: { ...emptyBrothelState(), entered: true },
      townVisit: visitState({ venue: "brothel", room: "hall" }),
    },
  };
}
const act = (s: RainState, action: string, id = "", text = "") =>
  worldStep(s, {op: "tower_" + action, id, text});
const view = (s: RainState) => worldView(s).tower!;
const desk = (s: RainState) => view(s).upper!.desk!;
function enter(s: RainState) {
  act(s, "stairs");
  act(s, "answer", "tune");
}
function up() {
  const s = start();
  act(s, "listen_in", "score");
  enter(s);
  return s;
}
const job = {
  id: "bid", offerId: "bounty:bandit", kind: "bounty", title:"悬赏 · 黑风岭上的药贼",
  giver:"周捕头",location:"巡守卫所",summary:"寻药贼",pay:120,currency:"灵石",stage:"accepted",acceptedRound:1,
};
function confirm(s: RainState) {
  const id = desk(s).rows[0].id;
  act(s,"check",id);
  act(s,"check",id);
  return id;
}
describe("听雨楼 · 情报阁", () => {
  it("情报半卷和补尾都从买家现钱划付，不能空手出价",()=>{
    const s=up();
    const id=confirm(s);
    Object.assign(s,{items:[]});
    s.sheets.钱算子.money=0;
    expect(desk(s).rows[0].bids.map(b=>b.key)).not.toContain("books");
    s.sheets.钱算子.money=80;
    const amount=desk(s).rows[0].bids.find(x=>x.key==="books")!.price;
    const old=worldView(s).balance;
    act(s,"half",id,"books");
    act(s,"sell",id,"books");
    expect(s.sheets.钱算子.money).toBe(80-amount);
    expect(worldView(s).balance).toBe(old+amount);
    expect((s as any).items.find((x:any)=>x.owner===s.me && x.category==="currency").quantity).toBe(old+amount);
  });
  it("内线只卖手中悬赏尚未知晓的底细，没作保不泄密也不扣款", () => {
    const s = up();
    s.ext.tasks = {active:[{...job}]};
    const offer = desk(s).offers[0];
    const initial = worldView(s).balance;
    expect(JSON.stringify(view(s))).not.toContain("疤脸三");
    expect(() => act(s,"buy",offer.id)).toThrow(/作保/);
    expect(worldView(s).balance).toBe(initial);
    act(s,"protect",confirm(s));
    act(s,"buy",offer.id);
    expect(desk(s).protection).toBe(false);
    expect(s.ext.tasks.active[0].details[0]).toContain("疤脸三");
    expect(worldView(s).balance).toBe(initial-18);
    expect(() => act(s,"buy",offer.id)).toThrow();
  });
  it("抵赏跟随本单，弃单不得结账，已付案卷只结一次", () => {
    const s = up();
    s.ext.tasks = {active:[job]};
    const initial = worldView(s).balance;
    act(s,"credit",confirm(s),job.id);
    expect(worldView(s).balance).toBe(initial);
    s.ext.tasks = {history:[{...job,stage:"done",outcome:"abandoned"}]};
    expect(() => act(s,"report",job.id,"回报")).toThrow();
    s.ext.tasks.history[0].outcome = "paid";
    act(s,"report",job.id,"回报");
    expect(worldView(s).balance).toBe(initial+36);
    expect(() => act(s,"report",job.id,"回报")).toThrow();
  });
  it("抵赎银实减契价，消息核销，真赎身只扣余款", () => {
    const s = start();
    worldStep(s,{op:"join"});
    act(s,"listen_in","score");
    enter(s);
    const initial = worldView(s).balance;
    const price = worldView(s).redeem;
    const id = confirm(s);
    act(s,"redeem",id);
    expect(worldView(s).redeem).toBe(price-36);
    expect(() => act(s,"redeem",id)).toThrow();
    act(s,"back");
    worldStep(s,{op:"redeem"});
    expect(worldView(s).member).toBe(false);
    expect(worldView(s).balance).toBe(initial-price+36);
  });
  it("离城的账房与失踪的护院不接单", () => {
    const s = up();
    s.sheets.钱算子.status.location = "白云城";
    s.sheets.铁牛.missing = true;
    expect(desk(s).rows[0].bids).toEqual([]);
  });
  it("曲谱取自当班，先查再对人，过时不能凭空确证", () => {
    const s = start();
    expect(view(s).access).toBe(false);
    act(s, "listen_in", "score");
    expect(() => act(s, "listen_in", "score")).toThrow();
    const id = worldView(s).book[0].id;
    expect(() => act(s, "check", id)).toThrow();
    enter(s);
    expect(desk(s).rows[0].stage).toBe("传闻");
    act(s, "check", id);
    s.ext = parseExtensions(mergeExtensions({},s.ext));
    expect(desk(s).rows[0].stage).toBe("待证");
    act(s, "check", id);
    expect(desk(s).rows[0].stage).toBe("确证");
    expect(() => act(s, "check", id)).toThrow();
    const other = up();
    const row = desk(other).rows[0];
    act(other, "check", row.id);
    other.sheets[worldView(other).live.stage].away = true;
    expect(() => act(other, "check", row.id)).toThrow();
  });
  it("半售只收一次定金，补尾、转卖折价，旧簿不能重卖", () => {
    const s = up();
    const {id,bids} = desk(s).rows[0];
    const before = worldView(s).balance;
    expect(bids[0].price).not.toBe(bids[1].price);
    act(s,"half",id,bids[0].key);
    expect(worldView(s).balance).toBe(before + Math.floor(bids[0].price/2));
    const seen = s.ext.npcEvents.at(-1);
    expect(seen.knownBy).toEqual([s.me,"钱算子"]);
    expect(seen.line).toContain("…");
    expect(seen.line).not.toContain(desk(s).rows[0].claim);
    expect(() => act(s,"half",id,bids[0].key)).toThrow();
    expect(() => worldStep(s,{op:"sell",id})).toThrow();
    act(s,"sell",id,bids[0].key);
    expect(worldView(s).balance).toBe(before + bids[0].price);
    expect(() => act(s,"sell",id,bids[0].key)).toThrow();
    const next = desk(s).rows[0].bids[0];
    expect(next.price).toBeLessThan(bids[1].price);
    act(s,"sell",id,next.key);
    expect(desk(s).ledger).toHaveLength(3);
    expect(desk(s).rows[0].bids).toHaveLength(0);
  });
  it("假卖须留底，买家拒绝再买，重登仍记仇", () => {
    const s = up();
    const {id,bids} = desk(s).rows[0];
    act(s,"forge",id,bids[0].key);
    act(s,"back");
    enter(s);
    expect(desk(s).rows[0].bids.some(b => b.key === bids[0].key)).toBe(false);
    expect(desk(s).ledger[0].note).toContain("假");
  });
  it("敬酒只认实际回礼者，账册与密信各验原件", () => {
    const s = start();
    worldStep(s,{op:"hall_wine"});
    worldStep(s,{op:"hall_toast",name:"柳眠"});
    act(s,"listen_in","wine");
    expect(worldView(s).book[0].claim).toContain("柳眠");
    s.ext.brothel.shifts = [{members:[s.me],day:2,period:1,houseShare:33,selfShare:17}];
    s.sheets.阿青.rainCareer.letter = {to:"柳眠",status:"sent",text:"桥头见"};
    expect(() => act(s,"listen_in","letter")).toThrow();
    s.sheets.阿青.rainCareer.letter.status = "delivered";
    act(s,"listen_in","letter");
    act(s,"listen_in","books");
    expect(worldView(s).book.map(r=>r.source)).toEqual(["账房","密信","醉话"]);
  });
  it("硬闯留痕，原口信本时辰失效", () => {
    const s = start();
    act(s,"listen_in","score");
    act(s,"stairs");
    act(s,"force");
    expect(view(s).place).toBe("floor");
    expect(view(s).access).toBe(false);
    expect(() => act(s,"answer","tune")).toThrow();
    expect(s.ext.npcEvents.at(-1).line).toContain("硬闯");
  });
  it("柜上不收自述或现场交易编号，伪造买家与未核实的庇护均无效", () => {
    const s = up();
    const id = desk(s).rows[0].id;
    worldStep(s,{op:"note",text:"城外有一座金山"});
    s.ext.worldIntel.push({id:"private",thread:"w1",claim:"被遮住的原话"});
    expect(desk(s).rows.map(r=>r.id)).toEqual([id]);
    for(const op of ["sell","half","forge","protect","redeem","credit"])
      expect(() => act(s,op,id,"__proto__")).toThrow();
    expect(desk(s).ledger).toEqual([]);
  });
});
