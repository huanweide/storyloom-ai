import { stateWriter } from "./state-write";
import { addPoints, adultCard, practiceTogether } from "./practice";

// 详细互动和当面谈共用。既有修为奖励只发一次，按锁内最新存档计算破境。
export async function settleGrowthCards(
  id: string,
  me: string,
  target: string,
  base: number,
  dual: boolean,
  receipt: string,
) {
  const { result } = await stateWriter.updateSheets(id, ({ sheets }) => {
    if (dual && adultCard(sheets[me]) && adultCard(sheets[target])) {
      const earned = practiceTogether(sheets, [me, target], ["dual"], receipt, base);
      if (!earned) return { result: null };
      return { sheets, result: { growth: earned[0].growth, lines: earned.map((p) => p.line) } };
    }
    // 延续旧档论道与修为规则，缺少年龄资料不新授亲密技法。
    if (!Object.hasOwn(sheets, me)) sheets[me] = { name: me };
    const growth = addPoints(sheets[me], base);
    return { sheets, result: { growth, lines: [] as string[] } };
  });
  return result;
}
