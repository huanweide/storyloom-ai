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

export const LATEST_VERSION = "v1.0.0";

export const CHANGELOG_BRIEF = [
  "正式版 v1.0.0：「天下事」会自己长——每条大事自带展开的口子、你不动时世界自己走的一步，后续顺着剧情、传闻与人物自然续接，不点按钮也往前走。",
  "记得你，也被你记住：角色写下你的旧事与态度，你被因果定住身份；不按常理的「神人」与只给推演者的「隐藏天机」同台。",
  "自己去打听，不给一脸懵逼：碑文、规矩榜、书卷、NPC 口述可点开读，NPC 不愿解释会明说「你不配问」，载体由模型现起不写死。",
  "物品写明外表与作用，够分量的品质自动出图（默认传说以上、阈值可改）；「天下事」换成宣纸卷轴、匾额朱印、线装书页的说书皮肤。"
];
