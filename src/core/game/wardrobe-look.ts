/**
 * v3.109.2：衣柜「外观名」—— 妆阁 UI 按 3D 布偶实际呈现的样子给衣物起名。
 *
 * 为什么单独一层：内部衣物名（玄铁软甲 / 月白罗衫 / 赤红罗袜…）是存档、掉落、推演结算的键，
 * 不能改名；但妆阁的衣柜面板是给人看的，名字要跟眼前这件衣裳对得上：
 *   · 甲胄 / 外袍 → 3D 里画的都是同一件毛领短羽绒袄（按名字里的颜色词染色）
 *   · 上衣 → 长袖针织开衫；下裳 → 百褶短裙
 *   · 腿袜 → 过膝丝袜 或 白色短袜（按 inferHosieryStyle 的造型）
 *   · 鞋 → 白色软底便鞋；里衣 / 内裤 → 各自的 3D 款式
 * 自制衣物或不在衣橱库里的名字一律原样返回。
 */
import { WARDROBE_LIBRARY } from "./attire";
import { inferHosieryStyle } from "./pink-layers";

/** 与 pink-layers 的染色表同序：先长词后单字 */
const LOOK_COLORS: Array<[RegExp, string]> = [
  [/玄青|墨色|玄色|玄铁|乌|黑丝|黑布|玄|墨/, "玄黑"],
  [/绯红|赤红|朱红|大红|红绫|红绸|赤焰|烈焰|绯|赤|朱|红|绛/, "绯红"],
  [/月白|素白|雪白|素色|白绫|白狐|白罗|素绢|素纱|素布|素|白/, "月白"],
  [/水色|青灰|青藤|青/, "青碧"],
  [/靛|蓝/, "靛蓝"],
  [/紫/, "烟紫"],
  [/金丝|金步|鎏金|金|黄/, "鎏金"],
  [/粉|桃/, "樱粉"],
  [/翠|绿|碧/, "翠绿"],
  [/银/, "银灰"],
  [/烟罗|烟|灰/, "烟灰"],
  [/麻|粗布/, "麻褐"],
];

const KNOWN = new Set(WARDROBE_LIBRARY.map((w) => w.name));

export function garmentLookColor(name?: string): string | null {
  const s = String(name || "");
  for (const [re, word] of LOOK_COLORS) if (re.test(s)) return word;
  return null;
}

/** 衣物在衣柜面板里的外观名（纯展示；未知 / 自制衣物返回原名） */
export function wardrobeLookName(name?: string, slot?: string): string {
  const n = String(name || "").trim();
  if (!n || !KNOWN.has(n)) return n;
  const c = garmentLookColor(n) || "";
  switch (slot) {
    case "armor":
    case "outer":
      return `${c}毛领短羽绒袄`;
    case "top":
      return `${c}长袖针织开衫`;
    case "bottom":
      return `${c}百褶短裙`;
    case "hosiery":
      return inferHosieryStyle(n, true) === "socks" ? "白色短袜" : "黑色过膝丝袜";
    case "shoes":
      return "白色软底便鞋";
    case "intimate": {
      if (/渔网|网/.test(n)) return "墨黑渔网连体衣";
      if (/肚兜/.test(n)) return "红绫肚兜";
      if (/绷带|束胸|缠/.test(n)) return "素白绷带束胸";
      if (/胸罩/.test(n)) return `${c}蕾丝胸罩`;
      if (/薄纱/.test(n)) return "薄纱镶边胸衣";
      return "月白抹胸";
    }
    case "underwear": {
      if (/丁字/.test(n)) return /蕾丝/.test(n) ? "黑色蕾丝丁字裤" : "绯色系带丁字裤";
      if (/系带|活结|亵衣/.test(n)) return "绯色系带三角裤";
      if (/薄纱|三角/.test(n)) return "薄纱三角裤";
      return "素白三角亵裤";
    }
    case "accessory":
      return "黑色颈带与珠饰";
    default:
      return n;
  }
}
