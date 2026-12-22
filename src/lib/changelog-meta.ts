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

export const LATEST_VERSION = "v3.63.0";

/** 首页公告摘要：只写用户能感知的变化，不写实现细节、测试数或命令 */
export const CHANGELOG_BRIEF = [
  "市道里她怎么待你，不再数你点了几次：夫妻、护卫、师徒这些名分本来就算数，聊得投缘、收过礼、应过邀也都会让来往一档档深起来，每一档还写明为什么",
  "你做过的事会被记住：头一回搭上话、收下你的礼、答应去清静处、偷东西被识破——之后的关系、意愿、旁人风闻和正文都会认这笔账，反复点交谈刷不成老熟人",
  "她不在身边时，交谈这类动作会灰掉并写明够不着；每一下真办成了才会改变她的态度，送出的东西会从行囊里少一件",
  "常驻菜单不再摆偷窃、威胁、羁留、越界这些极端项，只留看、问、交流、赠予、触碰、邀请和离开；真想那么做，仍可在正文里自己开口，由故事按她的意愿与后果接下去",
]
