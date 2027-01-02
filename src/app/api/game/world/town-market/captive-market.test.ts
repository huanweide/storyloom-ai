import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

const db = vi.hoisted(() => ({ session: {} as any, commits: 0 }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  gameSession: { findUnique: async () => structuredClone(db.session) },
  gameSaga: { findUnique: async () => structuredClone(db.session.saga) },
} }));
vi.mock("@/core/game/state-write", async importOriginal => {
  const mod = await importOriginal<typeof import("@/core/game/state-write")>();
  const stateWriter = mod.createStateWriter({
    async readSession() {
      const s = structuredClone(db.session);
      return { raw: s.extensions, player: s.saga.playAsName, status: s.status, updatedAt: new Date(),
        round: s.currentRound, stateId: s.states[0].id, stateItems: s.states[0].items };
    },
    async readSheets() { return { sheets: structuredClone(db.session.saga.characterSheets), updatedAt: new Date() }; },
    async commitSession(_, ext, writes, sheet) {
      if (!sheet || !writes?.length) throw Error("货款、凭据、人物未一起交割");
      db.commits++;
      db.session.extensions = ext;
      db.session.saga.characterSheets = sheet.sheets;
      db.session.states[0].items = writes[0].items;
    },
    async commitSheets() { throw Error("禁止只写角色卡"); },
  });
  return { ...mod, stateWriter };
});

const market = async () => (await GET(new Request("http://local/?sessionId=s"))).json();
const sell = (price: number, id = "a1") => POST(new Request("http://local/", {
  method: "POST", body: JSON.stringify({sessionId:"s", op:"captive_sell", id, price, buyer:"陆九爷"}),
}));
describe("黑市亲自交割战俘", () => {
  beforeEach(() => {
    db.commits = 0;
    db.session = {
      id: "s", sagaId: "g", status: "active", currentRound: 4,
      extensions: { clock:{day:2, period:2, clockVersion:2}, townVisit:{venue:"blackmarket",room:"slave"},
        economy:{wallet:{amount:35,currency:"银两"}} },
      saga: {id:"g", playAsName:"阿飞", characterSheets: {
        阿飞:{}, 陆九爷:{}, 徐凤年:{ role:"北凉世子", realm:"金丹中期", battleCaptive:{id:"a1",holder:"阿飞",alias:"徐凤年",pursuedBy:["徐骁"]},
          captiveHistory:[{round:1,line:"先前受辱"}] },
      }},
      states:[{ id:"st", items:[{name:"龟甲缚 · 徐凤年",owner:"阿飞",bound:"阿飞",quantity:1,captiveId:"a1",category:"quest"}] }],
    };
  });
  function quoted(){
    db.session.saga.characterSheets.徐凤年.battleCaptive.quote={venue:"blackmarket",sessionId:"s",round:4,buyer:"陆九爷",price:1660};
  }
  it("旧货架未问价、换章、过期或跨店时不能获知报价或交人",async()=>{
    for(const patch of [null,{sessionId:"s2"},{round:3},{venue:"rain"}]){
      quoted();
      const cap=db.session.saga.characterSheets.徐凤年.battleCaptive;
      cap.quote=patch?{...cap.quote,...patch}:null;
      expect((await market()).captiveOffers).toEqual([]);
      expect((await sell(1660)).ok).toBe(false);
    }
    expect(db.commits).toBe(0);
  });
  it("真卡、持有凭据与财物只交割一次，商贩知情，旧记忆不丢", async () => {
    quoted();
    const data = await market();
    expect(data.captiveOffers).toMatchObject([{id:"a1",name:"徐凤年",buyer:"陆九爷"}]);
    const price = data.captiveOffers[0].price;
    expect(price).toBeGreaterThan(0);
    const results = await Promise.all([sell(price), sell(price)]);
    expect(results.map(r=>r.ok)).toEqual([true,false]);
    expect(db.commits).toBe(1);
    const s = db.session;
    expect(s.states[0].items.find((i:any)=>i.captiveId)).toMatchObject({owner:"陆九爷",bound:"陆九爷"});
    const card = s.saga.characterSheets.徐凤年;
    expect(card.battleCaptive.holder).toBe("陆九爷");
    expect(card.battleCaptive.pursuedBy).toBeUndefined();
    expect(card.captiveHistory[0].line).toBe("先前受辱");
    expect(card.captiveHistory.at(-1).line).toContain("陆九爷");
    expect(s.extensions.npcEvents.at(-1).knownBy).toEqual(["阿飞","徐凤年","陆九爷"]);
    expect(s.extensions.economy.wallet.amount).toBe(35 + price);
    expect(s.states[0].items.find((i:any)=>i.category==="currency").quantity).toBe(35 + price);
    expect((await market()).captiveOffers).toEqual([]);
  });
  it("不接受外地、在途、打烊、改价、冒领和过期凭据", async () => {
    const s = db.session;
    quoted();
    const price = (await market()).captiveOffers[0].price;
    const ext = structuredClone(s.extensions);
    for (const patch of [{townVisit:{venue:"market",room:"slave"}},{journey:{to:"外地",remainingLegs:1}},
        {clock:{day:2,period:0,clockVersion:2}},{townVisit:{venue:"blackmarket",room:"lane"}}]) {
      s.extensions = {...ext,...patch};
      expect((await sell(price)).ok,JSON.stringify(patch)).toBe(false);
    }
    s.extensions=ext;
    expect((await sell(price+1)).ok).toBe(false);
    expect((await sell(price,"过期")).ok).toBe(false);
    s.states[0].items[0].owner="旁人";
    expect((await sell(price)).ok).toBe(false);
    expect(db.commits).toBe(0);
  });
});
