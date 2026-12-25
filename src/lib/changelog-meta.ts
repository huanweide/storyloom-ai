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

export const LATEST_VERSION = "v3.109.0";

export const CHANGELOG_BRIEF = [
  "庭院换上月夜竹影的新装：墨蓝夜空、檐角月轮、两盏灯笼与随风轻摆的竹影，三间房、支线与记事都收进夜色玻璃里",
  "在院里歇一轮，主角的气血、心境与体力会真实恢复并写回角色卡——与地牢、主推演看到的是同一份数值，昏睡的人也会自然醒转",
  "同住的外界角色跟着一起缓过来：正屋更养气血体力、西厢更安心境；歇前能预览这一觉能回多少，歇完给出真实收成",
  "主推演如今认得这处小院：同住的人、主角此刻的气力与院里待办支线都会被正文接住",
];
