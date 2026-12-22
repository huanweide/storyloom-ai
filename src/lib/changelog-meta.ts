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

export const LATEST_VERSION = "v3.67.0";

/** 首页公告摘要：只写用户能感知的变化，不写实现细节、测试数或命令 */
export const CHANGELOG_BRIEF = [
  "赠送合到一处：在角色卡里点开「来往 → 赠送」，挑一件行囊里的物件、添些灵石，再附上一句话递过去；她当场按自己的性子、你们的关系与眼下处境决定收不收",
  "她收下了才扣物件和灵石，只记一次账；不收就分文不动、东西原样留在你手里。钱囊里原来的「赠银」入口收走了，只留余额和联系人名分",
  "点一下动词，她当场回话：规则先定成不成，再由她的声音和动作演给你看；不用写提示词，也不给你看幕后稿子。主正文里的「你的选择」只写你真正做的那件事",
  "右侧新开「任务区」：短工与悬赏列出价码、对接人和去处；点「去打工」或「接悬赏」就能当面问底细、还价，谈妥接下后点「开始行动」，正文会顺着这桩活往下写；办完交差领钱、记入已了结的活计",
]
