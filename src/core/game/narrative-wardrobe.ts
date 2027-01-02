import { ATTIRE_SLOT_IDS, type AttireSlot, type AttireState } from "./attire";
import { isWorkshopId } from "./wardrobe-physical";
import type { AttirePatch } from "./world-status";

// 只识别有动作、有主体的完成句。代词「他/她」、台词、假设、提议都不能改变穿戴。
const TAKE_OFF = /^(?:脱|褪|卸|摘|取|解)(?:下了?|了下来|掉了?|去了?|了)/;
const PUT_ON = /^(?:穿|披|套|戴|换)(?:上了?|回了?|好了?|了起来)/;
const BARE = /^(?:赤足|赤脚|光着脚丫?)(?:$|[站立蹲踩踏走跑跨迈落从在进出下上绕穿奔坐着])/;
const GROUNDED = /^(?:(?:双脚|双足)(?:终于|重新|稳稳)?(?:落地|着地|踏上地面)|(?:赤足|赤脚|光着脚)(?:立在|站在|踩着|踩在|踏上|走在|跑在))/;
const ORNAMENT = /^(?:又|还|已经|已|早已|终于|随手|重新|再|便|也|一把|利落地|慢慢地|然后|接着|转身|弯腰|低头|轻轻地?)+/;
const PREFIX = /^(?:自己(?:的)?|身上的|头上的|手上的|脚上的|那(?:件|双|条|枚)|一(?:件|双|条|枚))+/;
const aliases: Partial<Record<AttireSlot, string[]>> = {
  armor: ["护甲", "甲胄", "盔甲"], outer: ["外袍", "外衣", "斗篷", "披风", "大氅"],
  top: ["上衣", "上衫"], bottom: ["下裳", "下裙", "裙子"], intimate: ["里衣", "中衣"],
  underwear: ["内裤", "亵裤"], shoes: ["鞋", "鞋子", "靴子", "靴"], hosiery: ["袜", "袜子", "腿袜"],
  accessory: ["配饰"],
};

export function hasWardrobeCue(text: string): boolean {
  return /(?:脱|褪|卸|摘|取|解)(?:下|了|掉|去)|(?:穿|披|套|戴|换)(?:上|回|好|了起来)|赤足|赤脚|光着脚|双脚|双足/.test(text);
}

// 只从现有穿戴和刚脱下的实物找同一件。无法按编号核验的工坊物品不能由旁白装备。
function slotsFor(subject: string, a: AttireState): AttireSlot[] {
  if (subject === "鞋袜") return ["shoes", "hosiery"];
  const known = ATTIRE_SLOT_IDS.filter(s => (a.worn[s]?.name || a.off[s]) === subject);
  if (known.length) return known.length === 1 ? known : [];
  return ATTIRE_SLOT_IDS.filter(s => aliases[s]?.includes(subject));
}

function narrativeChanges(text: string, actor: string, a: AttireState) {
  const result = new Map<AttireSlot, boolean>();
  let grounded = false;
  if (!actor || !hasWardrobeCue(text)) return { result, grounded };
  const prose = text.replace(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|"[^"]*(?:"|$)|‘[^’]*(?:’|$)/g, "。");
  for (const sentence of prose.split(/[。！!；;\n]/)) {
    if (/[？?]|如果|假如|倘若|要是|若要|一旦|除非|不如|记得|回想|想起|忆起|梦见|想象|似乎|仿佛|的(?:念头|想法|打算|计划|时候|画面)/.test(sentence)) continue;
    let active = false;
    let last: AttireSlot[] = [];
    for (const part of sentence.split(/[，,]|(?<!然)(?:后|了)(?=又(?:重新)?[穿戴披套脱褪摘卸])/)) {
      let line = part.trim();
      const who = line.startsWith(actor) ? actor : line.startsWith("你") ? "你" : "";
      if (who) {
        active = true;
        last = [];
        line = line.slice(who.length);
        if (!line) continue;
      }
      if (!active) continue;
      line = line.replace(ORNAMENT, "");
      if (GROUNDED.test(line)) grounded = true;
      if (BARE.test(line)) {
        result.set("shoes", false);
        result.set("hosiery", false);
        last = [];
        continue;
      }
      // 把字句和动宾句共用同一套物件匹配。句首未出现衣装动作即停止继承上句主语。
      const fronted = line.match(/^(?:把|将)(.{1,36}?)((?:脱|褪|卸|摘|取|解|穿|披|戴|套|换).+)$/);
      if (fronted) line = fronted[2] + fronted[1];
      const takeOff = TAKE_OFF.exec(line);
      const verb = takeOff ?? PUT_ON.exec(line);
      if (!verb) {
        // 只跨过明确的放置动作，不把随后出现的另一人当成原主体。
        active = last.length > 0 && /^(?:搁|放|摆|扔)(?:在|到|于)(?:地上|一旁|桌上|桌边|床边|椅背上)$/.test(line);
        continue;
      }
      const item = line.slice(verb[0].length).replace(PREFIX, "").replace(/(?:之后|后)$/,"");
      const slots = item && item!=="它" && item!=="它们" ? item.split(/、|和/).flatMap(s => slotsFor(s, a)) : last;
      if (!slots.length) { active = false; continue; }
      for (const slot of slots) result.set(slot, !takeOff);
      last = slots;
    }
  }
  return { result, grounded: grounded && !/吊|悬空|腾空/.test(prose) };
}

function identity(a: AttireState, slot: AttireSlot) {
  const current = a.worn[slot];
  return JSON.stringify([current?.name, current?.itemId, current?.state, a.off[slot], a.offIds?.[slot],
    slot === "hosiery" && a.sockLayers?.map(w => [w.name, w.itemId, w.state])]);
}

/** 优先级按槽位计算：生成期间手动换装 > 世界补丁 > 正文。保留模型给出的其他状态。 */
export function resolveWardrobePatch(
  current: AttireState, initial: AttireState, patch: AttirePatch | undefined, text: string, actor: string,
): AttirePatch | null {
  const locked = new Set(ATTIRE_SLOT_IDS.filter(s => identity(current, s) !== identity(initial, s)));
  const { remove = [], wear = [], ...other } = patch ?? {};
  const drops = Array.isArray(remove) ? remove.filter(s => !locked.has(s as AttireSlot)) : [];
  const puts = Array.isArray(wear) ? wear.filter(w => w?.name && !locked.has(w.slot as AttireSlot)) : [];
  for (const slot of drops) locked.add(slot as AttireSlot);
  for (const w of puts) locked.add(w.slot as AttireSlot);
  const { result, grounded } = narrativeChanges(text, actor, current);
  if (grounded && current.restraints?.includes("suspension") && initial.restraints?.includes("suspension")
      && !other.addRestraint?.includes("suspension") && !other.clearAllRestraints) {
    other.removeRestraint = [...new Set([...(other.removeRestraint ?? []), "suspension"])];
  }
  for (const [slot, on] of result) {
    if (locked.has(slot)) continue;
    const garment = current.worn[slot];
    if (!on && garment) drops.push(slot);
    const name = current.off[slot];
    if (on && !garment && name && !isWorkshopId(current.offIds?.[slot])) puts.push({ slot, name });
  }
  return drops.length || puts.length || Object.keys(other).length ? { ...other, remove: drops, wear: puts } : null;
}
