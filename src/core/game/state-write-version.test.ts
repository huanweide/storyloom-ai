import { beforeEach, expect, it, vi } from "vitest";
import { stateWriter } from "./state-write";

const db = vi.hoisted(() => ({
  session: { updatedAt: new Date(1), extensions: {}, currentRound: 2, states: [] },
  saga: { updatedAt: new Date(2), characterSheets: { 云: { money: 7 } }, causality: { day: 3 } },
  reads: 0, legacy: false,
}));

// 在两次读取之间插入另一个窗口的保存。模拟事务先检查全部版本，整笔提交或整笔退回。
vi.mock("@/lib/prisma", () => {
  type Write = { where: { updatedAt?: Date }; data: object };
  const update = (key: "session" | "saga") => (op: Write) => {
    if (!op.where.updatedAt) Object.assign(db[key],op.data);
    return { ...op, key };
  };
  const prisma = {
    gameSession: { findUnique: async () => structuredClone({...db.session,saga:{updatedAt:db.saga.updatedAt}}), update: update("session") },
    gameSaga: {
      findUnique: async () => {
        db.reads++;
        return structuredClone(db.saga);
      },
      update: update("saga"),
    },
    $transaction: async (ops: (Write & {key:"session"|"saga"})[] | ((tx:unknown)=>Promise<void>)):Promise<void> => {
      if (typeof ops==="function") return ops(prisma);
      for (const {key,where} of ops) {
        if (where.updatedAt && (db.legacy || +where.updatedAt !== +db[key].updatedAt)) throw { code: "P2025" };
      }
      for (const {key,data} of ops) Object.assign(db[key],data);
    },
  };
  return {prisma};
});

beforeEach(() => {
  db.session = { updatedAt: new Date(1), extensions: {}, currentRound: 2, states: [] };
  db.saga = { updatedAt: new Date(2), characterSheets: { 云: { money: 7 } }, causality: { day: 3 } };
  db.reads = 0;
  db.legacy = false;
});

function settle(between:()=>void) {
  return stateWriter.updateSession("局", () => ({
    withSheets: {
      sagaId: "本",
      updateLedger:raw=>({...(raw as object),after:true}),
      settle(sheets) {
        sheets.云.money++;
        between();
        return {
          saveSheets:true,patch:{partyMembers:["云"]},
        };
      },
    },
  }));
}

it("角色卡和家事须来自同一次读取，不能用新版本号提交旧角色", async()=>{
  await expect(settle(()=>{
    db.saga.characterSheets.云.money=90;
    db.saga.causality.day=5;
    db.saga.updatedAt=new Date(9);
  })).rejects.toMatchObject({status:409});
  expect(db.saga.characterSheets.云.money).toBe(90);
  expect(db.saga.causality).toEqual({day:5});
  expect(db.session.extensions).toEqual({});
});

it("会话先换回合，整笔撤销，保留新回合的同伴", async()=>{
  await expect(settle(()=>{
    db.session.extensions={partyMembers:["风"]};
    db.session.updatedAt=new Date(10);
  })).rejects.toMatchObject({status:409});
  expect(db.session.extensions).toEqual({partyMembers:["风"]});
  expect(db.saga.characterSheets.云.money).toBe(7);
  expect(db.saga.causality).toEqual({day:3});
});

it("同一版本只取一次角色和家事，三处一起提交", async()=>{
  await settle(()=>{});
  expect(db.reads).toBe(1);
  expect(db.saga.characterSheets.云.money).toBe(8);
  expect(db.session.extensions).toMatchObject({partyMembers:["云"]});
  expect(db.saga.causality).toEqual({day:3,after:true});
});
it("旧存档的 SQLite 时间文本格式不同，同一时刻允许提交",async()=>{
  db.legacy=true;
  await settle(()=>{});
  expect(db.saga.characterSheets.云.money).toBe(8);
  expect(db.saga.causality).toEqual({day:3,after:true});
  expect(db.session.extensions).toMatchObject({partyMembers:["云"]});
});

it("单独写会话也校验版本，不能冲掉队列外的新回合",async()=>{
  await expect(stateWriter.updateSession("s",()=>{
    db.session.extensions={partyMembers:["雪"]};
    db.session.updatedAt=new Date(42);
    return {patch:{partyMembers:["月"]}};
  })).rejects.toMatchObject({status:409});
  expect(db.session.extensions).toEqual({partyMembers:["雪"]});
});
