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

export const LATEST_VERSION = "v3.90.0";

/** 首页公告摘要：只写用户能感知的变化，不写实现细节、测试数或命令 */
export const CHANGELOG_BRIEF = [
  "暗牢成了真正能经营的黑牢：在押者状态、工作与维持开销一眼看清，点固定调教按钮当场结算，3D 此身同时反应，不再等模型生成回应",
  "调教记得住：惩罚阈值、规则违约、技能链与露出癖都有固定后果；补上舔肛、肛拳交、强迫肛交、手交、乳交与自慰，塞入玉塞/假阳具与取出也写回同一张人物卡，状态栏、正文和推演都接得上",
  "坊市变成能看见的夜色建筑群：集市、行商街、黑市、竞技场与暗牢各有门面，行商街掌柜与常驻人物带着交易抽屉登场，退出后还能回街区再选",
  "五张场地背景统一重做为 1920×1080 宽幅：古城灯火夜景、药铺青花药罐、月夜红灯笼暗巷、古砖拱门地牢、火把斗兽场，各归其位",
]
