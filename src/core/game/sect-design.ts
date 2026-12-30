import { intentOf } from "./sect-intent";
import { traitNames, type TraitName } from "./combat-traits";
import type { Order } from "./orders";
import { petition } from "./sect-petition";
import { roomScene } from "./sect-scene";
import { atHome, plain, type Petition, type SectWorld } from "./sect-state";

type Writer = (
  system: string,
  prompt: string,
  opts: { json: boolean; maxTokens: number; temperature: number },
) => Promise<string>;
export type Design = { kind: Petition["kind"]; name: string; brief: string; traits: TraitName[] };

export async function draftDesign(
  kind: Petition["kind"],
  title: string,
  raw: string,
  writer?: Writer,
): Promise<Design> {
  const brief = plain(raw, "", 320);
  if (!brief) throw Error("请说说想做的东西");
  const { allowed, matches } = intentOf(brief);
  let name = title.trim();
  let suggested: TraitName[] = [];
  if (writer) {
    try {
      const rawAnswer = await writer(
        "为游戏内的手艺委托拟一个二至十二字中文题名，提取原文明确要求的效果。只输出 JSON {name,traits:[{kind,quote}]}。quote 必须逐字摘自原文。未知效果留空，禁止添加能力、数值或宣称成功。",
        JSON.stringify({ 门类: kind, 原话: brief, 候选: traitNames }),
        { temperature: 0.3, maxTokens: 230, json: true },
      );
      const answer = JSON.parse(rawAnswer.replace(/^`{3}(json)?|`{3}$/gi, ""));
      if (!name && typeof answer.name === "string" && /^[\p{Script=Han}]{2,12}$/u.test(answer.name))
        name = answer.name;
      if (Array.isArray(answer.traits))
        suggested = answer.traits
          .filter(
            (t: any) =>
              traitNames.includes(t?.kind) &&
              typeof t.quote === "string" &&
              t.quote.length >= 2 &&
              allowed.includes(t.quote),
          )
          .map((t: any) => t.kind);
    } catch {
      /* 没有回音时按原话里可辨认的用途立帖。 */
    }
  }
  if (!name) {
    const words = brief.match(
      /软剑|重剑|长剑|短刀|飞刀|护腕|护甲|内甲|长衫|披风|玉佩|心法|掌法|拳法|身法|步法/,
    )?.[0];
    name =
      words ||
      brief
        .replace(/^(我想要|想要|我想|请|我要|帮我|做|造|打|一把|一件|一个|一只)+/, "")
        .replace(/[^\p{Script=Han}a-zA-Z0-9]/gu, "")
        .slice(0, 12);
    if (name.length < 2) name = "无名" + kind;
  }
  return { kind, brief, name, traits: [...new Set([...matches, ...suggested])].slice(0, 4) };
}

export function commissionDesign(
  w: SectWorld,
  o: Order,
  room: string,
  maker: string,
  d: Design,
  snapshot?: unknown,
) {
  const scene = roomScene(w, o, room, snapshot);
  const kind = d.kind === "衣甲" ? "tailor" : d.kind === "功法" ? "library" : "forge";
  if (
    scene.kind !== kind ||
    scene.state !== "营业" ||
    !scene.actors.some((a) => a.name === maker) ||
    !atHome(w, o).includes(maker)
  )
    throw Error("请与在场的师傅面谈");
  const message = petition(w, o, d.kind, d.name);
  const order = o.society!.petitions!.at(-1)!;
  order.madeBy = maker;
  order.design = { brief: d.brief, traits: d.traits };
  return message;
}
