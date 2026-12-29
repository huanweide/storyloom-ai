/**
 * town-kit.ts —— 城镇随身道具目录（钱庄 / 潜入 / 卫所共用）
 *
 * 把原先散在专属字段或房间交易里的物件收成一份可读目录，让「物品」真正参与玩法：
 *   - 夜行囊：潜入 +4（原 nightState.kit 计数器，这里同步登记为可携带物）
 *   - 撬锁工具：潜入 +2（原缺失，黑市可买）
 *   - 夜路图：潜入 +1（原 townBag 房间交易物）
 *   - 面具：通缉认脸豁免（与 justice.masked / wearingMask 呼应）
 *   - 存票 / 定期存票：柜房存取凭证（对应 bankVault）
 *
 * 纯函数，读的是既有 ext.townBag，不另起平行背包账。
 */

export interface KitItem {
  name: string;
  category: "潜入" | "凭证" | "遮掩" | "杂物";
  use: string;
  where: string;
  /** 潜入加值（0 表示不影响潜入） */
  sneak: number;
  /** 是否在卫所/巡夜盘查时算违禁 */
  contraband?: boolean;
}

export const TOWN_KIT: ReadonlyArray<KitItem> = Object.freeze([
  { name: "夜行囊", category: "潜入", use: "潜入时 +4 点，酒馆大堂有售", where: "栖云酒楼 · 大堂", sneak: 4, contraband: true },
  { name: "撬锁工具", category: "潜入", use: "潜入时 +2 点，黑巷暗铺有售", where: "黑市 · 巷尾暗铺", sneak: 2, contraband: true },
  { name: "夜路图", category: "潜入", use: "记下巡夜换岗路线，潜入时 +1 点", where: "黑市 / 酒楼", sneak: 1, contraband: true },
  { name: "面具", category: "遮掩", use: "覆面后巡夜凭脸认不出你，被熟人认出另算", where: "黑市 · 巷尾暗铺", sneak: 0, contraband: true },
  { name: "存票", category: "凭证", use: "柜房活期存款凭证，凭票支取", where: "栖云酒楼 · 柜房", sneak: 0 },
  { name: "定期存票", category: "凭证", use: "柜房定期存单，到期本息转活期", where: "栖云酒楼 · 柜房", sneak: 0 },
  { name: "缉拿告示", category: "杂物", use: "抄下的通缉告示，看清赏格与体貌", where: "巡守卫所 · 悬赏墙", sneak: 0 },
  { name: "刑期抄件", category: "杂物", use: "抄下的刑期木牌，公堂可作佐证", where: "巡守卫所 · 监牢", sneak: 0 },
  { name: "供状抄件", category: "杂物", use: "堂审供状，可留作日后翻案凭据", where: "巡守卫所 · 公堂", sneak: 0 },
]);

const BY_NAME: Record<string, KitItem> = Object.fromEntries(TOWN_KIT.map((k) => [k.name, k]));

export function kitItem(name: string): KitItem | undefined {
  return BY_NAME[name];
}

/** 从城镇行囊折算潜入加值：夜行囊另由 nightState.kit 经 useKit 计入，这里算其余道具 */
export function sneakBonusOf(bag: Record<string, number>): { bonus: number; used: string[] } {
  let bonus = 0;
  const used: string[] = [];
  for (const item of TOWN_KIT) {
    if ((bag[item.name] || 0) > 0 && item.sneak > 0 && item.name !== "夜行囊") {
      bonus += item.sneak;
      used.push(item.name);
    }
  }
  return { bonus, used };
}

/** 一屏行囊视图：只列 >0 的持有物，附类别与用途 */
export function kitView(bag: Record<string, number>) {
  const rows = Object.entries(bag || {})
    .filter(([, n]) => n > 0)
    .map(([name, count]) => ({
      ...(BY_NAME[name] || { category: "杂物" as const, use: "随身物件", where: "", sneak: 0 }),
      name,
      count,
    }));
  const held = rows.filter((r) => BY_NAME[r.name]);
  const contraband = rows.filter((r) => BY_NAME[r.name]?.contraband);
  return { rows, held, contraband, sneak: sneakBonusOf(bag) };
}
