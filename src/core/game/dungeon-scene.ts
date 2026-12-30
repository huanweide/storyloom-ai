// 先匹配内层地点的最长词尾。“桃花宗柳溪村”取村落，“城门”优先于“门”。
const scenes = [
  ["sect", "宗 派 教 帮 盟 山门 前殿 照水阁 殿 阁 楼 塔 庙 寺 观 斋 馆 坪 阶 门 宗门 门派 剑门"],
  ["town", "城 镇 坊 巷 街 市 店 铺 酒楼 栈 驿 司 署 鬼城 城门 水门 区 墙 城镇 客栈 集 酒肆"],
  ["river", "河 江 溪 河流 河道 河岸 江岸 溪岸 河边 江边 溪边 渡 渡口 码头 湖 海 滩 川 泉 泽 港 湾 桥 水潭"],
  ["sanctum", "圣地 界 域 境 宫 坛 池 秘境 禁地 灵脉 祖庭 天坛 神殿 玉阶 仙宫"],
  ["village", "村 村子 村落 庄 农舍 晒场 河埠 井 棚 舍 圃 坡 乡野 柴门 菜圃 村庄"],
  ["house", "府 宅 院 居 屋 房子 屋子 园 廊 正厅 前厅 后院 厢房 书房 药居 门房 老屋 家"],
  ["wilds", "原 荒 漠 疆 洲 郡 山 岭 峰 崖 涧 亭 古道 岔路 驿道 坡 地"],
  ["forest", "林 谷 竹林 松林 密林 幽谷 溪谷 林口 药谷 深林 树林 潭 雾林 林地 林间 林场 竹海"],
  ["ruins", "墟 墓 陵 窟 洞 穴 渊 坑 碑 石门 暗室 残垣 古墓 秘窟 断碑 遗迹 遗址 古战场"],
  ["sky-isle", "岛 空岛 浮岛 台 梁 悬峰 云海 登云台 浮桥 岛心 绝巅 天阶 飞瀑 浮空城 悬岛 云岛 浮空岛"],
  ["stronghold", "关 堡 寨 营 哨 站 矿 场 厂 校场 隘口 兵营 矿洞 烽火台 墙"],
  ["house", "厅 堂 室 房 内室 密室 地窖 狱 库 公堂 牢狱 暗格 栈内 雅间 处 所"],
 ] as const;

export function dungeonScene(place:string) {
  const name = place.replace(/(?:附近|一带|周边|深处|附近区域)$/u,"");
  let best = 0;
  let scene:string = "wilds";
  for (const [key,words] of scenes) {
    for (const word of words.split(" ")) {
      if (word.length > best && name.endsWith(word)) {
        best = word.length;
        scene = key;
      }
    }
  }
  return scene;
}
