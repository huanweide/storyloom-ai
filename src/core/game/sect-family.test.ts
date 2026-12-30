import { expect, it } from "vitest";
import { emptyFamily, resolveConceptions, advanceFamilyTime } from "./family-life";
import { sectFamilyTime, settleHouseholds } from "./sect-family";
import type { Cards } from "./sect-state";

it("离场家庭依照原日历出生一次，起名后不会继承掌门和招式", () => {
  const sheets: Cards = {
    林棠: { age: 25, gender: "女", spouse: "杨锐", orderId: "社", location: "北渡" },
    杨锐: { age: 26, gender: "男", spouse: "林棠", orderId: "社", location: "南埠" },
  };
  const original = emptyFamily();
  expect(sectFamilyTime(original, sheets, "过客", 40, 45).attempts).toHaveLength(0);
  sheets.杨锐.location = "北渡";
  const planned = sectFamilyTime(original, sheets, "过客", 41, 46);
  expect(planned.attempts).toHaveLength(1);
  const conceived = resolveConceptions(planned, {
    day: 65,
    chapter: 1,
    round: 65,
    random: () => 0,
  }).family;
  expect(conceived.pregnancies).toHaveLength(1);
  const advanced = advanceFamilyTime({
    ledger: conceived,
    round: 520,
    chapter: 1,
    day: 530,
    timeKey: "day530",
  });
  const family = settleHouseholds(advanced.family, sheets, "过客");
  expect(settleHouseholds(family, sheets, "过客").children).toHaveLength(1);
  expect(Object.keys(sheets)).toHaveLength(3);
  const baby = sheets[family.children[0].name!];
  expect(baby.caregiver).toBe("林棠");
  expect(baby.orderLeader).toBeUndefined();
  expect(baby.powerPanel).toBeUndefined();
});
