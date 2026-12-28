import { cityVisitor } from "./town-residents";
import { hydrateNpcProfile } from "./npc-profile-seed";

export function arrivalOdds(charm: number, tier: number) {
  const draw = (Math.min(100, Math.max(charm, 0)) / 100) * 0.28 + Math.min(6, Math.max(tier, 0)) * 0.058;
  return { wealth: 0.08 + draw, strength: 0.055 + draw * 0.9, eccentric: 0.04 + draw * 0.85 };
}
export type Sketch = Partial<
  Record<
    | "opening"
    | "role"
    | "background"
    | "personality"
    | "speech"
    | "want"
    | "aversion"
    | "preference"
    | "appearance",
    string
  >
>;
export function drawVisitor(
  sheets: Record<string, unknown>,
  charm: number,
  tier: number,
  rng = Math.random,
  sketch: Sketch = {},
) {
  const odds = arrivalOdds(charm, tier);
  const wealth = rng() < odds.wealth,
    strength = rng() < odds.strength,
    eccentric = rng() < odds.eccentric;
  const seed = Math.floor(rng() * 2147483647);
  const base = cityVisitor(seed, sheets);
  const pick = (s: string) => {
    const list = s.split(" ");
    return list[Math.floor(rng() * list.length)];
  };
  const take = (key: keyof Sketch, fallback: string) =>
    typeof sketch[key] === "string" && sketch[key]?.trim() ? sketch[key]!.trim().slice(0, 120) : fallback;
  const role = take(
    "role",
    pick("北境 南海 旧都 西市 船帮 山庄 边城 江南 漠北 海岛") +
      pick(
        "乐师 账房 客卿 巫医 说书人 船主 画师 家主 门徒 游侠 长老 锻师 刺史 香客 书生 绣工 仵作 说客 散修 镖师 祭司",
      ),
  );
  const want = take(
    "want",
    pick("寻找旧识 试探口风 想被人夸赞 想讲往事 想听曲 倾诉心事 想被哄开心 寻求长久陪伴 交换秘密"),
  );
  const preference = take(
    "preference",
    eccentric
      ? pick("喜欢主仆扮演 喜欢发号施令 喜欢被支配 只接受隔帘对话 痴迷特殊装扮 喜爱扮作陌生人重逢")
      : pick("清谈 饮茶 赏曲 谈心 对诗 共舞"),
  );
  const personality = take(
    "personality",
    pick("骄纵 温和 多疑 矜持 慷慨 沉默 敏感 冷酷 圆滑 孤傲 坦诚") +
      "，" +
      pick("心软 记仇 有洁癖 守诺 好赌 容易吃醋 怕丢脸 爱听实话 不喜奉承"),
  );
  const background = take(
    "background",
    pick("离开师门后 从军归来后 家道中落后 遇到故人后 大婚前夕 经历海难后 得到一封密信后") +
      "，" +
      pick("正在找寻失物 正在筹一场远行 正为家事烦闷 远道来访故人 想忘掉一段旧事 正暗查一笔旧账"),
  );
  const rain = {
    wealth,
    strength,
    eccentric,
    opening: take("opening", "今夜我想" + want + "，不知你可有空？"),
    preference,
    want,
    aversion: take("aversion", pick("怠慢 追问家世 奉承 失约 当众玩笑")),
    privateWish: rng() < 0.62,
    favorite: Math.floor(rng() * 1000),
    budget: Math.floor((wealth ? 350 : 35) * (1 + 3 * rng())),
    visits: 0,
  };
  const age = 20 + Math.floor(rng() * 48);
  const person = {
    ...base,
    age,
    role,
    background,
    profile: background,
    personality,
    rain,
    appearance: take(
      "appearance",
      pick("身姿挺拔 眉眼温润 发梢染霜 目光犀利 肤色微褐") +
        "，" +
        pick("袖口绣着水纹 腰佩一枚旧玉 头戴竹笠 身着素衫 肩头落着风尘"),
    ),
    speech: take("speech", pick("说话惜字如金 说话爱打比方 常用反问 喜欢说笑")),
    realm: strength ? pick("金丹 元婴 化神") : pick("凡人 炼气 筑基"),
    live: true,
    core: { want, fear: rain.aversion, toward: "慕名而来，尚在观察" },
    pursuit: { what: want, step: 0, of: 4, since: 1, place: "坊市" },
    status: { ...base.status, location: "坊市" },
  };
  return hydrateNpcProfile(person).sheet;
}
