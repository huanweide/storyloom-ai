import type { GameEntity } from "./types";

/**
 * 模型没给可解析选项时的兜底（2026-12-06 QA）。
 * 旧实现固定“继续探索/观察/交谈”，在灰狼与纸鹤搜山的场景里非常出戏。
 * 这里只使用已经落库的地点/人物/物品名，不编造新角色或新任务。
 */
export function buildFallbackOptions(input: {
  narrative?: string;
  entities?: Array<Pick<GameEntity, "name" | "type"> | { name: string; type: string }>;
  place?: string;
}): Array<{ index: number; text: string }> {
  const narrative = String(input.narrative || "");
  const entities = Array.isArray(input.entities) ? input.entities : [];
  const people = entities
    .filter((e) => e.type === "character" && e.name && narrative.includes(e.name))
    .map((e) => e.name)
    .slice(0, 2);
  const place = String(input.place || "").trim();
  const items = entities
    .filter((e) => e.type === "item" && e.name && narrative.includes(e.name))
    .map((e) => e.name)
    .slice(0, 1);

  // 2026-12-19 v3.27.0：兜底选项不再清一色「潜行 / 离场」——先读这一轮正文的调性。
  // 亲近戏给关系向的动作，对峙给并肩/问清来由的动作，纯对话给「把话挑明」的动作，
  // 免得模型漏了格式时，角色在卧房里突然「找隐蔽处观察动静」。
  const intimate = /吻|唇|怀里|后腰|膝上|喉结|贴着|搂|喘息|脸红|耳根|衣衫|宽衣|抚摸|靠得更近/.test(narrative);
  const conflict = /剑|刀|杀|血|魔尊|压境|对峙|结界|震|怒|冷声|掌风|一掌|敌|握紧/.test(narrative);
  const talking = /[「“"][^」”"]{4,}[」”"]/.test(narrative) || /问|答|说|道：|开口|应声|低声道|冷声道/.test(narrative);

  const options: string[] = [];
  if (intimate) {
    if (people[0]) options.push(`迎着${people[0]}的目光，把心里的话说完，不躲开`);
    options.push("顺着这口气靠得更近些，看对方如何回应");
    options.push("垂下眼，先退开半步，轻声问对方在想什么");
  }
  if (people[0] && options.length < 4) {
    options.push(
      conflict
        ? `与${people[0]}并肩站定，问清这一场冲突的来由`
        : talking
          ? `与${people[0]}把话挑明，问清对方到底想要什么`
          : `看向${people[0]}，先弄清对方打算做什么`
    );
  }
  if (people[1] && options.length < 4) options.push(`转向${people[1]}，低声问对方怎么看`);
  if (talking && options.length < 4) options.push("把方才听到的话在心里掂量一遍，再决定怎么接");
  if (place && options.length < 4) options.push(`环顾${place}四周，把这处地方看个仔细`);
  if (items[0] && options.length < 4) options.push(`把${items[0]}收好，再决定下一步`);
  if (options.length < 2) options.push("静下心来，先看清眼前的局势");
  if (options.length < 3) options.push(intimate ? "把脸埋得更低些，把没说出口的话先咽回去" : "先不急着动，看看对方接下来怎么说");
  if (options.length < 4) options.push("顺着此刻的心意，做一件眼下最想做的事");
  if (options.length < 4) options.push("在心里把眼下的处境理一理，再决定下一步");

  return options.slice(0, 4).map((text, i) => ({ index: i + 1, text }));
}

/**
 * 2026-12-19 v3.27.0：模型只给了 1 个有效选项时，别把它整个丢掉换成兜底。
 * 保留模型已给的选项（在前），再用兜底补齐，按文本去重后重排 index。
 */
export function fillFallbackOptions<T extends { index: number; text: string }>(
  existing: T[],
  fallback: Array<{ index?: number; text: string }>,
  max = 4
): T[] {
  const out: T[] = [...existing];
  const seen = new Set(out.map((o) => String(o.text || "").trim()));
  for (const f of fallback) {
    if (out.length >= max) break;
    const text = String(f?.text || "").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push({ index: out.length + 1, text } as T);
  }
  return out.map((o, i) => ({ ...o, index: i + 1 }));
}

/**
 * 战斗收束后的选项。开战前的攻击/闪避选项此时已经作废，
 * 这里按“左方占优 / 右方占优 / 未分胜负”给四条处理后事的行动。
 */
export function buildPostBattleOptions(input: {
  left: string[];
  right: string[];
  outcome: "left" | "right" | "draw";
}): Array<{ index: number; text: string }> {
  const right = input.right[0] || "对手";
  const options = input.outcome === "left"
    ? [
        `查看${right}的伤势与反应，问清这场冲突的来由`,
        "取回被夺走的物品，清点现场与此行收获",
        "与同行者会合，立刻离开这片是非之地",
        "先找安全处处理伤口，防备余下的追兵",
      ]
    : input.outcome === "right"
      ? [
          `按住伤势，观察${right}接下来想做什么`,
          "护住随身物品，寻找脱身或求援的机会",
          "向同行者示意，准备一起撤离",
          "暂不逞强，先记住对方的招式与破绽",
        ]
      : [
          `与${right}把话说明，避免再次动手`,
          "收拾散落的物品，处理各自的伤势",
          "与同行者商量去向，尽快离开这里",
          "戒备四周，防止有人趁乱插手",
        ];
  return options.map((text, i) => ({ index: i + 1, text }));
}
