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

export const LATEST_VERSION = "v3.70.0";

/** 首页公告摘要：只写用户能感知的变化，不写实现细节、测试数或命令 */
export const CHANGELOG_BRIEF = [
  "来往与送礼更稳了：同时操作、或正文正在写的时候，不会再互相盖掉钱囊、行囊和刚记下的事；送礼没递成时钱和物件都还在你手里",
  "来往里对方给的赏钱也会正式入账，数额有上限、来源写得清；给多了会被账本拦下并告诉你，不会悄悄算错",
  "角色卡上的性别核对更准了：依据要真能在档案原文里找到，拿不准不写；没核对成功的下次打开还能再问，你亲手选好的性别永远优先",
  "任务区只看不占人物名额：看告示、和对接人谈价聊天照常，但不再预先塞进一串角色；真正的角色卡等他在正文里出现再按正文来建。赠送回到「当面互动」的交互按钮行：和说话、切磋、杀死、交易并排，点开就能挑要送的礼",
]
