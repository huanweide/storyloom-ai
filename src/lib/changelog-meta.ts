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

export const LATEST_VERSION = "v3.101.0";

export const CHANGELOG_BRIEF = [
  "主角人物卡里的自定规矩（如「对任何人说话首先自称母狗」）成为最高优先级：台词、独白、心声每一句都照它来，不会只写一次又改回原样",
  "内置调教规矩（禁止高潮、必须谦卑等）、调教状态（驯服、自尊、抵抗、心境、畏惧、依赖）与此刻身体限制（口球、蒙眼、项圈、全裸、性欲）都以最高优先级送进正文推演，高于文风与氛围",
  "开篇也认主角人物卡与个人状态：主角卡并入角色列表，从第一句起就带着同一份规矩与此刻身体来写",
  "修好「此刻性欲」在真实存档里总显示不出来的毛病，现在会按存档里真实的性欲数值显示",
];
