// ============================================================
// Novel Smith 更新公告 · 轻量元数据（首页专用）
// ============================================================
//
// 为什么要单独拆出这个文件：
//   上一版 changelog-data.ts 已经累积到 **14848 行 / 539 个版本条目**。
//   实测发现首页（home-dashboard）只想要一个 LATEST_VERSION 字符串，
//   却被迫把 819KB 的历史版本数据一起打进首屏产物——tree-shaking 没摇掉，
//   因为它在同一个模块里。首屏为了拿一个版本号下载 800KB，太冤。
//
//   拆开之后：
//    - 首页 / 健康检查 只引本文件（几百行，几 KB）——首屏不再背历史包袱；
//    - /changelog 页面才引完整的 changelog-data.ts（14848 行）。
//
// ⚠️ 单一数据源纪律：
//   LATEST_VERSION / CHANGELOG_BRIEF / CHANGELOG_USER_BRIEF **只在本文件定义**，
//   changelog-data.ts 用 `export * from "./changelog-meta"` 转发出去。
//   所以发版时照旧改这一个地方就行，不存在「改了这里忘了那里」。
//
// 每次发版要改的三处（与 CHANGELOG.md 同步）：
//   1. LATEST_VERSION → 新版本号
//   2. CHANGELOG_BRIEF → 新版本摘要
//   3. CHANGELOG.md（项目根目录）→ 完整公告

export interface VersionEntry {
  version: string;
  date: string;
  title: string;
  sections: Array<{
    label: string;
    items: string[];
  }>;
}

export const LATEST_VERSION = "v3.132.0";

export const CHANGELOG_BRIEF = [
  "八方战阵全面升级为立体视角与仙侠气劲特效，个人绝技加入一闪起势与多波天降落击，跨级交手回归功法与招式博弈。",
  "回合意图改为忠实复现玩家原话并顺势扩写，上厕所、哼歌、大呼小叫等日常或奇葩举动照演不误，抢夺与拆袋所得真实入账。",
  "在押人物对话与立约全面拟人化，区分普通约书与天道誓言，去掉抠字眼与复读，高畏惧与动刀威逼会有真实反应。",
  "游戏本顶栏右上角新增直达完整设置页的入口，去掉在世锁定占格，方便随时调整模型与生图配置。"
];
