// 体力只从当前扮演者读写。旧人物只有 status，首次参与后与训练状态同步。
type Row = Record<string, any>;
export function energy(actor: Row) {
  const value = actor?.trainingState?.stamina ?? actor?.status?.stamina ?? 80;
  return Number.isFinite(value) ? Math.min(100, Math.max(0, Math.floor(value))) : 80;
}
export function spend(actor: Row, cost: number) {
  const available = energy(actor);
  if (available < cost) throw Error("体力不足，请换个轻松的动作或先散席休息");
  const stamina = Math.min(100, available - cost);
  actor.status = { ...actor.status, stamina };
  actor.trainingState = { ...actor.trainingState, stamina };
  return stamina;
}
export const costs = { host: 4, talk: 2, invite: 2, light: 6, close: 10 };
export const minEnergy = costs.host + costs.talk * 3;
export function moveCost(id: string) {
  return ["vaginal", "anal", "cowgirl", "voluntary_sex", "deepthroat"].includes(id) ? costs.close : costs.light;
}
export const services = [
  {
    id: "listen",
    label: "耐心倾听",
    cost: 2,
    line: "把茶递过去，听对方把话说完，问起最放不下的那件事。",
    match: /心事|倾诉|往事|倾听|说话|安静|孤独|陪伴|谈心/,
  },
  {
    id: "praise",
    label: "说好话",
    cost: 2,
    line: "您说话有分寸，又肯替旁人着想，实在难得。",
    match: /好听|夸|赞|哄|奉承|面子|恭维|仰慕/,
  },
  {
    id: "comfort",
    label: "温言哄劝",
    cost: 3,
    line: "今天受委屈了吧？外头的事先放一放，今晚我陪着您。",
    match: /安慰|宽慰|哄|宠|烦|委屈|陪伴|难过|放松/,
  },
  {
    id: "tea",
    label: "烹茶斟酒",
    cost: 3,
    line: "替客人温杯，斟上一盏，问起故乡的茶酒。",
    match: /饮|茶|品茗|酒/,
  },
  {
    id: "music",
    label: "抚琴献曲",
    cost: 5,
    line: "依着客人的心境弹一曲，收弦后等对方点评。",
    match: /歌|琴|曲|乐|才艺|舞/,
  },
  {
    id: "verse",
    label: "吟诗对句",
    cost: 4,
    line: "借窗前月色起个上联，请客人续下半句。",
    match: /诗|文|对句|才情/,
  },
  { id: "answer", label: "回应来意", cost: 4, line: "", match: /^$/ },
] as const;
export function actionOf(id: string, guest: Row, seat: Row) {
  const act = services.find((x) => x.id === id);
  if (!act) throw Error("请选择席间动作");
  const wish = String(seat.nextWant || guest.rain?.want || "聊聊近况");
  const line = act.line || "问起「" + wish + "」的缘由，照顾对方的心情，把能帮忙的事讲清楚。";
  return { ...act, line };
}
export function hostProgress(seat: Row) {
  const turns = Math.max(0, Number(seat.turns) || 0);
  const ready = turns >= 3 && !!seat.responded;
  const stage =
    turns === 0
      ? "初见"
      : !seat.responded
        ? "听懂来意"
        : turns < 3
          ? "陪伴应答"
          : seat.score >= 85
            ? "尽兴"
            : "可收席";
  const hint =
    turns === 0
      ? "先接一句话，听听客人想要什么。"
      : !seat.responded
        ? "选一项合意的招待，或用自己的话回应客人。"
        : turns < 3
          ? "再听一听客人的反应，接着聊或换项活动。"
          : "可以收席，也可以继续争取更多赏钱。";
  return { turns, ready, stage, hint };
}
export function quote(seat: Row, budget: number) {
  const cap = Math.max(0, Math.floor(Number(budget) || 0)),
    score = seat.score;
  const fee = score < 20 ? 0 : Math.floor(cap * 0.22);
  const tip = score < 45 ? 0 : Math.min(cap - fee, Math.round(cap * 0.78 * ((score - 44) / 56) ** 1.4));
  const gross = fee + tip,
    income = Math.round(gross * 0.3);
  return { fee, tip, gross, income };
}
const normalize = (s: string) => s.replace(/[\p{P}\p{Z}\s]/gu, "").toLowerCase();
export function response(guest: Row, seat: Row, op: string, id: string, line: string, ai: Row) {
  const profile = guest.rain || {};
  const act = op === "attend" ? actionOf(id, guest, seat) : null;
  const key = normalize(line);
  const seen = seat.seen as string[];
  const repeat =
    seen.includes(key) ||
    (op === "talk" &&
      seen.some(
        (x) => x.length >= 5 && (x.includes(key) || key.includes(x)) && Math.abs(x.length - key.length) <= 2,
      ));
  const wish = String(seat.nextWant || profile.want || "");
  const interest = wish + " " + (profile.preference || "");
  const taboo = String(profile.aversion || "");
  const praise = id === "praise" || /真好看|真漂亮|好厉害|佩服|难得|了不起|倾慕|真好听|有眼光|好眼光/.test(line);
  const poor =
    (op === "talk" && (!/[\p{L}]/u.test(key) || key.length < 3 || /^(.)\1+$/u.test(key))) ||
    seat.seen.length >= 20;
  const offends =
    (praise &&
      (/奉承|恭维|马屁|虚伪/.test(taboo) ||
        /(不喜|厌|反感|拒绝|最烦|不吃).{0,3}(奉承|恭维|马屁|虚伪)/.test(String(guest.personality || "")))) ||
    (taboo.length > 1 && line.includes(taboo)) ||
    /滚开|闭嘴|蠢货|烦死了/.test(line);
  const selected = op === "move" && seat.requested === id;
  const fits =
    selected ||
    !!(act && (act.match.test(interest) || (id === "answer" && seat.turns > 0))) ||
    [wish, profile.preference].some((x) => typeof x === "string" && x.length > 1 && line.includes(x)) ||
    services.some((x) => x.id !== "answer" && x.match.test(interest) && x.match.test(line)) ||
    (praise && /哄|夸|赞|奉承/.test(interest));
  const refused = op === "move" && ai.consent === false;
  const fresh = !repeat && !poor && !refused;
  const natural = offends ? -15 : fits ? 19 : praise ? 8 : op === "move" ? 10 : 6;
  const raw = Number.isFinite(ai.delta) ? Math.max(-25, Math.min(24, Math.round(ai.delta))) : natural;
  const delta = refused ? 0 : repeat ? -4 : poor ? -2 : offends ? Math.min(raw, -10) : raw;
  const addressed =
    fresh &&
    delta > 0 &&
    (ai.fulfilled === true ||
      fits ||
      op === "move" ||
      (op === "talk" && raw >= 12) ||
      (!offends && id === "listen" && seat.turns > 0));
  const reason = refused
    ? "对方叫停"
    : repeat
      ? "重复敷衍"
      : poor
        ? "没有实质回应"
        : offends
          ? "触及忌讳"
          : String(ai.reason || (addressed ? "回应了来意" : delta < 0 ? "不合心意" : "继续了解")).slice(0, 46);
  const fallback = refused
    ? "先停一停。"
    : repeat
      ? "这句话我已经听过了。"
      : poor
        ? "你在听吗？"
        : offends
          ? "我不喜欢这样说话，还是换个话题吧。"
          : addressed
            ? "你倒真听进去了。再陪我坐一会儿吧。"
            : wish
              ? "我今日来，其实是想" + wish + "。"
              : "你再说说，我听着。";
  return {
    fresh,
    delta,
    addressed,
    reason,
    reply: !fresh ? fallback : String(ai.reply || fallback).slice(0, 420),
    key,
  };
}
