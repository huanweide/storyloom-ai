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

export const LATEST_VERSION = "v3.84.0";

/** 首页公告摘要：只写用户能感知的变化，不写实现细节、测试数或命令 */
export const CHANGELOG_BRIEF = [
  "坊市变成夜色里的建筑群：先看见青石街两侧亮灯的集市、行商街、暗牢，点哪一栋的灯就推哪扇门；从街面或暗牢退出都能回到建筑群再选别处",
  "集市仍是露天的摊价、招工短笺与街口闲话，行商街仍是掌柜们的铺子，暗牢仍是在押者、追查区与看守开销——进去后的功能与账都没改",
  "工坊、钱庄两处先留白挂“尚未开张”，点不开；日后新建筑只要在建筑名录添一条，街区会自动把新门脸摆进去",
  "暗牢顶栏下添一条石阶尽头的旧隧道底景，整页底也铺同一张压暗的图；原界面与所有操作保持原样",
  "底景为 Pexels 实拍，作者 Rok Galun，来源与许可记在素材目录的署名文件里",
]
