import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import type { Book } from "./field-district";
import type { Context } from "./field-story";
import type { CraftContext } from "./workshop";
import { ensureLives } from "./field-life";
import { barterIntent, previewBarter } from "./caravan-trade";

type Tx = Prisma.TransactionClient;
type Prior = {id: string; items: unknown};
async function fieldRecord(db: Pick<Tx, "$queryRaw">, sessionId: string) {
  const table=await db.$queryRaw<{name:string}[]>`SELECT name FROM sqlite_master WHERE type='table' AND name='FieldStory'`;
  if (!table.length) return;
  const [row]=await db.$queryRaw<{content:string}[]>`SELECT content FROM FieldStory WHERE sessionId=${sessionId}`;
  return row?.content;
}

// 只有明确尝试交易才查游历档。访客和本地人一起选，场景底本不进模型提示。
export async function prepareBarter(sessionId:string, state:Prior|undefined, c:CraftContext, words:string, target?:string) {
  if (!state || !barterIntent(words)) return;
  const before=await fieldRecord(prisma,sessionId);
  const book:Book=before?JSON.parse(before):{rev:0,areas:[]};
  ensureLives(book,{...c} as Context);
  const turn=previewBarter(c,words,target,book,true);
  if (!turn) return;
  return {...turn, sessionId, stateId:state.id, items:JSON.stringify(state.items), book, before};
}

type Turn = NonNullable<Awaited<ReturnType<typeof prepareBarter>>>;
export async function saveBarterTurn(turn:Turn, writes:(tx:Tx)=>PromiseLike<unknown>[]) {
  await prisma.$transaction(async tx=>{
    const state=await tx.gameState.findFirst({where:{id:turn.stateId,sessionId:turn.sessionId},select:{items:true}});
    if (!state || JSON.stringify(state.items)!==turn.items) throw Error("原件已经变动，报价已过期。");
    // 货物、来客钱袋、场景位置与正文共同提交。旧报价不能覆盖模型回复期间的移动。
    if (turn.fieldWrite) {
      const {book, before, sessionId}=turn;
      if (!before || !Number.isSafeInteger(book.rev) || book.rev>=Number.MAX_SAFE_INTEGER) throw Error("此地已有变化，报价已过期。");
      const content=JSON.stringify({...book,rev:book.rev+1});
      const n=await tx.$executeRaw`UPDATE FieldStory SET content=${content} WHERE sessionId=${sessionId} AND content=${before}`;
      if (n!==1) throw Error("现场有变，原报价已过期。");
    } else if (await fieldRecord(tx,turn.sessionId)!==turn.before) throw Error("来客有变，原报价已过期。");
    for(const write of writes(tx))await write;
  });
}
