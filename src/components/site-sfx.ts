/**
 * 全站语义音效解析（2027-01-02）
 *
 * 让「全部前端」而不是只有游戏页拥有音效：从用户点到的真实 DOM 元素出发，
 * 按 data-sfx 显式标注 > 控件语义 > 文案关键词 的顺序，落到 gameAudio 的一种 SfxKind。
 * 零 React / 零 IO 的纯函数，便于 TDD 钉住语义契约。
 */
import { SFX_FILES, type SfxKind } from "./game/saga/game-audio";

const INTERACTIVE =
  'button, a[href], summary, [role="button"], [role="tab"], [role="switch"], input, select, textarea, [contenteditable="true"]';

const RULES: Array<{ re: RegExp; kind: SfxKind }> = [
  { re: /(关闭|取消|返回|退出|收起|不要|放弃|略过|跳过|^\s*[×✕xX]\s*$|close|cancel|back|dismiss)/i, kind: "cancel" },
  { re: /(删除|移除|清空|销毁|重置为|禁止|不可用|错误|失败|报错|delete|remove|error)/i, kind: "error" },
  { re: /(成功|达成|已完成|已保存|已发布|领取|获得|success|complete)/i, kind: "success" },
  { re: /(问号|谜|线索|未知|疑|question|\?)/i, kind: "question" },
  { re: /(叹号|警报|危险|遭遇|来袭|告警|alert|!)/i, kind: "alert" },
  { re: /(交谈|传音|聊天|对话|说话|消息|发言|回话|chat|talk)/i, kind: "chat" },
  { re: /(确定|确认|提交|保存|开始|进入|创建|出发|启用|应用|发送|发布|落定|同意|同意|加入|应约|confirm|submit|save|start)/i, kind: "confirm" },
  { re: /(掷|推演|继续|下一步|推进|翻页|阅读|下一章|回顾|story|roll|next)/i, kind: "story" },
  { re: /(切换|换一换|随机|筛选|重置|开关|展开|打开|详情|查看|toggle|switch|expand|open)/i, kind: "toggle" },
];

export function resolveSfxKind(target: EventTarget | null): SfxKind | null {
  if (!target || !(target instanceof Element)) return null;

  // 1. 显式标注优先：data-sfx="confirm" / "off" / 任一合法 SfxKind
  const marked = target.closest<HTMLElement>("[data-sfx]");
  if (marked) {
    const v = (marked.dataset.sfx || "").trim();
    if (v === "off" || v === "none") return null;
    if (v in SFX_FILES) return v as SfxKind;
  }

  const el = target.closest<HTMLElement>(INTERACTIVE);
  if (!el) return null;
  if (
    el.hasAttribute("disabled") ||
    el.getAttribute("aria-disabled") === "true" ||
    el.closest("[inert]")
  ) {
    return null;
  }

  const role = el.getAttribute("role") || "";
  if (role === "switch") return "toggle";
  if (role === "tab" || el.tagName === "SELECT") return "tab";
  if (el.tagName === "SUMMARY") return "toggle";
  if (el instanceof HTMLInputElement) {
    if (el.type === "checkbox" || el.type === "radio") return "toggle";
    if (el.type === "range") return "press";
    return "press";
  }

  const label = [el.textContent || "", el.getAttribute("aria-label") || "", el.getAttribute("title") || ""].join(" ");
  for (const rule of RULES) {
    if (rule.re.test(label)) return rule.kind;
  }
  return "press";
}
