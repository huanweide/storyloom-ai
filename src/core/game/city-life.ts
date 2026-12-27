type R = Record<string,any>;
const int = (x: any) => (Number.isSafeInteger(x) ? x : 0);
const stops = [
  ["inn", "栖云酒楼", "向掌柜打听南来的客船"],
  ["bank", "钱庄", "兑一笔寄回乡的银子"],
  ["arena", "擂台", "物色能押货的好手"],
  ["workshop", "工坊", "商量定做一只暗格箱"],
  ["blackmarket", "黑市", "找回被调包的旧物"],
  ["homes", "民居巷", "给巷尾老街坊捎信"],
  ["brothel", "听雨楼", "替戏班张罗下月场地"],
  ["erotic-shop", "幽阁", "核一张赊账单"],
  ["merchant-street", "行商街", "和铺主比价选料"],
];
export function cityLocation(s: R, clock: R) {
  if (s?.streetSlot !== -2) return null;
  if (s.arrival === clock.day) return stops[0];
  const i =
    (int(s.citySlot) +
      clock.day +
      clock.period * 2 +
      (s.arrival ? int(s.streetSeed) : 0)) %
    stops.length;
  return stops[i];
}
