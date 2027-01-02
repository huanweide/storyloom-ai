import { randomUUID } from "node:crypto";
import { begin, resolveExchange, view, type Context, type Exchange } from "@/core/game/battle-exchange";
import { createLLMClient, getEffectiveConfig } from "@/core/llm/game-client";

export const runtime = "nodejs";
type Command = Record<string, unknown>;
const personalities = {
  formal: "第一次下山参加比试的礼门弟子，守礼认真，极在意围观者和师门名声，不愿误会旁人的意图。",
  bold: "年轻气盛，好胜爱面子，愿意冒险抢先手。被人当众戏弄会恼，也可能反问。吃过亏就会改打法。",
  patient: "行走江湖多年的护院，惜身而好观察。重视敌人的落脚、出手节奏与反复套路，不轻信喊话。遇到异状会先辨明来意。",
};
type Trial = { c: Context; b: Exchange; busy: boolean; temperament: keyof typeof personalities };
const host = globalThis as typeof globalThis & { storyloomSparring?: Map<string, Trial> };
const duels = host.storyloomSparring ??= new Map<string, Trial>();

function start(temperament: Trial["temperament"]): Trial {
  const c: Context = {
    me: "沈青", sagaId: "demo-saga", sessionId: "demo-session", round: 1,
    items: [
      { name: "小裤裤", category: "衣物", owner: "主角", quantity: 1 },
      { name: "护心符", category: "符箓", owner: "主角", quantity: 2, usable: { kind: "shield" } },
      { name: "金疮药", category: "药", owner: "主角", quantity: 3 },
      { name: "霹雳子", category: "暗器", owner: "主角", quantity: 2, usable: { kind: "damage", power: 12 } },
    ],
    sheets: {
      沈青: { place: "渡口", speed: 20, abilities: ["穿云掌","凌波微步","断念拳"], ultimate: { line: "我有一剑，可斩天下人。", source: "llm" } },
      陆云: { place: "渡口", speed: 24, abilities: ["断念拳","穿云掌","踏雪无痕"], personality: personalities[temperament] },
    },
    ext: { places: { current: "渡口" }, partyMembers: [] },
  };
  const b = begin(c, { left: [c.me], right: ["陆云"], mode: "spar" });
  b.id = randomUUID();
  b.queue = ["p0","p1"];
  b.fighters[0].momentum = 3;
  return { c,b,temperament,busy:false };
}

function project(t: Trial) {
  const field = view(t.c,t.b);
  field.fighters[0].portrait = "/portraits/ancient/spare-cold-swordsman.webp";
  field.fighters[1].portrait = "/portraits/ancient/spare-red-heroine.webp";
  field.bag.sort((a,b)=>Number(a.worn)-Number(b.worn));
  return field;
}

const failure = (error: string, status: number) => Response.json({ error }, { status });
export async function POST(req: Request) {
  const origin = new URL(req.url);
  const from = req.headers.get("origin");
  if (process.env.NODE_ENV !== "development" || !["localhost","127.0.0.1","[::1]"].includes(origin.hostname)
      || req.headers.get("sec-fetch-site") === "cross-site"
      || (from && (!URL.canParse(from) || new URL(from).host !== req.headers.get("host"))))
    return failure("试招场仅在本机开放",404);
  const instance = req.headers.get("x-spar-instance");
  if (!instance || !/^[a-f0-9-]{36}$/i.test(instance)) return failure("请从试招场进入",400);
  const cmd = await req.json().catch(()=>null) as Command | null;
  if (!cmd || typeof cmd.kind !== "string") return failure("缺少动作",400);
  const current = duels.get(instance);
  if (cmd.kind === "close") {
    duels.delete(instance);
    return Response.json({ok:true});
  }
  if (cmd.kind === "read") {
    const t = current ?? start(cmd.temperament === "patient" ? "patient" : cmd.temperament === "formal" ? "formal" : "bold");
    duels.set(instance,t);
    return Response.json({ok:true,field:project(t),temperament:t.temperament});
  }
  if (!current || current.b.id !== cmd.battleId || current.b.revision !== cmd.revision)
    return failure("局面已经改变，请重新开局",409);
  if (current.busy) return failure("这一步正在推演",409);
  if (!["say","attack","respond","advance","defend","run","rename","stop","bag","agree","footwork"].includes(cmd.kind))
    return failure("此刻不能这样做",400);
  current.busy=true;
  const calls: {model:string;ms:number;tokens:number;action:string}[]=[];
  let issue = "";
  try {
    // 只有新命令才请求模型，失败不提交副本。战录与重绘均不重新跑旧命令。
    const {c,b} = structuredClone(current);
    const next = await resolveExchange(c,b,cmd,async (system,prompt,meta) => {
      const t = performance.now();
      try {
        const config = await getEffectiveConfig();
        const model = config.architectModel;
        if (!model) throw Error("model");
        const client = createLLMClient(config);
        const out = await client.chat({
          messages:[{role:"system",content:system},{role:"user",content:prompt}],
          model, role:"battle-spar", temperature:meta?.temperature ?? 0.62, json:true,
          maxTokens:1200, signal:req.signal,
        });
        const content = out.content.trim().replace(/^\x60{3}(?:json)?\s*/i,"").replace(/\s*\x60{3}$/,"");
        const parsed = JSON.parse(content);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw Error("json");
        meta?.onModelUsed?.(model);
        calls.push({model,ms:Math.round(performance.now()-t),tokens:out.usage.totalTokens,
          action:typeof parsed.action === "string" ? parsed.action.slice(0,20) : "interpret"});
        return content;
      } catch(e) {
        const msg = e instanceof Error ? e.message : "";
        issue = /未配置|^model$/.test(msg) ? "尚未配置游戏模型" :
          /429|限流|额度|余额/.test(msg) ? "模型额度或频率受限" :
          /401|403|认证|密钥/.test(msg) ? "游戏模型未通过认证" :
          /JSON|json/.test(msg) ? "模型没返回有效动作" : "游戏模型未能完成本拍";
        throw e;
      }
    }, {strict:true});
    if (duels.get(instance)!==current || req.signal.aborted) return failure("已收起",409);
    const field=project({...current,c,b:next});
    current.c=c;
    current.b=next;
    return Response.json({ok:true,field,calls,temperament:current.temperament});
  } catch(e) {
    if (issue || calls.length) return failure((issue || (e instanceof Error && e.message || "对手选择了不可用的动作"))+"，本拍未结算",502);
    return failure(e instanceof Error ? e.message.slice(0,72) : "请重新选择动作",409);
  } finally { current.busy=false; }
}
