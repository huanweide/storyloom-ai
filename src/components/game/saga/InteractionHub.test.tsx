// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { InteractionHub } from "./InteractionHub";

afterEach(() => cleanup());
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

const SOCIAL = {
  ok: true,
  me: "阮白",
  present: ["墨渊", "青鸾"],
  known: ["阮白", "墨渊", "青鸾", "厉无殇", "谢长歌"],
  friends: [{ name: "厉无殇" }, { name: "墨渊" }],
};
const SHEETS = {
  ok: true,
  playAsName: "阮白",
  sheets: {
    阮白: { gender: "女" },
    墨渊: { gender: "男", title: "玄天神宫神君" },
    青鸾: {},
    厉无殇: { gender: "男" },
    谢长歌: {},
  },
};

type Call = { url: string; init?: RequestInit & { body?: string } };
function installFetch(): Call[] {
  const calls: Call[] = [];
  const fn = vi.fn(async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init as Call["init"] });
    if (url.includes("/api/game/world/social")) {
      return { ok: true, json: async () => ({...SOCIAL,quick:["墨渊","青鸾","厉无殇"], sheets:SHEETS.sheets}) } as unknown as Response;
    }
    if (url.includes("/api/game/saga/") && url.includes("/characters")) {
      if (init?.method === "PATCH") {
        const body = JSON.parse(String(init.body || "{}"));
        return { ok: true, json: async () => ({ ok: true, sheet: { name: body.name, ...(body.patch || {}) } }) } as unknown as Response;
      }
      return { ok: true, json: async () => SHEETS } as unknown as Response;
    }
    return { ok: true, json: async () => ({ ok: false }) } as unknown as Response;
  });
  (globalThis as unknown as { fetch: unknown }).fetch = fn;
  return calls;
}

function renderHub(extra: Partial<React.ComponentProps<typeof InteractionHub>> = {}) {
  const onAct = vi.fn();
  const onClose = vi.fn();
  const utils = render(
    <InteractionHub
      open
      sessionId="s1"
      sagaId="sg1"
      meName="阮白"
      placeLabel="揽月殿"
      timeLabel="第3日·午"
      onAct={onAct}
      onClose={onClose}
      {...extra}
    />,
  );
  return { ...utils, onAct, onClose };
}

async function openCard(utils: ReturnType<typeof renderHub>, name: string, body=true) {
  const btn = await waitFor(() => utils.getByRole("button", { name: `进入互动页 ${name}` }));
  fireEvent.click(btn);
  if(name!=="阮白") await waitFor(()=>expect(utils.container.querySelector('[aria-label="互动分类"]')).toBeTruthy());
  const tab=utils.queryByRole("button",{name:"身体"});
  if(body && tab) fireEvent.click(tab);
}

beforeEach(() => {
  window.localStorage.clear();
  installFetch();
});
afterEach(() => {
  cleanup();
});
describe("InteractionHub 互动抽屉：角色卡 → 互动页（v3.31.0）", () => {
  it("关闭时不渲染", () => {
    const { container } = render(
      <InteractionHub open={false} sessionId="s1" sagaId="sg1" onAct={() => {}} onClose={() => {}} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("快捷访问仅展示本人和熟人，能分在场和远方",async()=>{
    const u=renderHub();
    const names=()=>Array.from(u.container.querySelectorAll(".ih-card-name"),e=>e.textContent);
    await waitFor(()=>expect(names()).toEqual(["阮白","墨渊","青鸾","厉无殇"]));
    fireEvent.click(u.getByRole("button",{name:"远方"}));
    expect(names()).toEqual(["阮白","厉无殇"]);
    fireEvent.click(u.getByRole("button",{name:"在场"}));
    expect(names()).toEqual(["阮白","墨渊","青鸾"]);
    expect(u.queryByText("谢长歌")).toBeNull();
  });

  it("角色卡可点名非熟人，异地没有近身控制",async()=>{
    const u=renderHub({embedded:"body",initialWith:"谢长歌"});
    await waitFor(()=>expect(u.getByText("谢长歌")).toBeTruthy());
    expect(u.queryByRole("button",{name:"直接攻击"})).toBeNull();
    expect(u.container.querySelector(".ih-figrow")).toBeNull();
    expect(u.container.querySelector(".ih-card")).toBeNull();
  });

  it("性别未详仍可自由输入，不调模型或要求玩家手选", async () => {
    const calls = installFetch();
    const u = renderHub();
    await openCard(u, "青鸾");
    expect(u.queryByRole("img")).toBeNull();
    expect(u.container.querySelector(".ih-gate")).toBeNull();
    expect(u.container.textContent).not.toMatch(/确认是[男女]角色|核对性别/);
    expect(calls.some(c => c.url.includes("characters/gender") || c.init?.method === "PATCH")).toBe(false);
  });

  it("互动页顶部是「我自己」+ 此刻位置；返回能回角色卡列表", async () => {
    const u = renderHub();
    await openCard(u, "阮白");
    expect(u.container.querySelector(".ih-who")?.textContent).toContain("阮白");
    expect(u.container.querySelector(".ih-who")?.textContent).toContain("我自己");
    expect(u.container.querySelector(".ih-sub")?.textContent).toBe("揽月殿 · 第3日·午");
    fireEvent.click(u.getByRole("button", { name: "‹ 返回" }));
    await waitFor(() => expect(u.container.querySelectorAll(".ih-card").length).toBe(4));
  });

  it("主角对自己：部位 + 提示词 → 预览写明是自慰（对自己的身体做），带上此刻位置；点推演把这段交给引擎", async () => {
    const u = renderHub();
    await openCard(u, "阮白");
    expect(u.getByRole("img").getAttribute("aria-label")).toContain("女性人体模特");

    // 点快捷部位「腿」
    fireEvent.click(u.getByRole("button", { name: "部位 腿" }));
    const hint = u.container.querySelector(".bm-hint p")?.textContent || "";
    expect(hint.length).toBeGreaterThan(4);

    fireEvent.change(u.container.querySelector('textarea[aria-label="输入提示词"]')!, {
      target: { value: "用手指揉弄小穴" },
    });
    const preview = u.container.querySelector(".ih-preview-text")?.textContent || "";
    expect(preview).toContain("只是意图与推演建议，不是既定事实");
    expect(preview).toContain("阮白想对自己的身体做（自慰、取悦自己）：用手指揉弄小穴");
    expect(preview).toContain("此刻在：揽月殿（第3日·午）");
    expect(preview).toContain("不要改变我在对谁做、做什么");

    fireEvent.click(u.getByRole("button", { name: "推演这一步" }));
    expect(u.onAct).toHaveBeenCalledTimes(1);
    const sent = String(u.onAct.mock.calls[0][0]);
    expect(sent).toContain("自慰");
    expect(sent).toContain("用手指揉弄小穴");
    expect(sent).toContain("此刻在：揽月殿");
    // 界面给出已送出的回执，不是静默
    expect(u.container.textContent).toContain("已送出推演");
  });

  it("男角色：没有「玉门」这个部位，只有玉茎/后庭；写成女性词的提示词被自动改指「后庭」", async () => {
    const u = renderHub();
    await openCard(u, "墨渊");
    expect(u.getByRole("img").getAttribute("aria-label")).toContain("男性人体模特");
    expect(u.queryByRole("button", { name: "部位 玉门" })).toBeNull();
    expect(u.getByRole("button", { name: "部位 后庭" })).toBeTruthy();
    expect(u.getByRole("button", { name: "部位 玉茎" })).toBeTruthy();

    const ta = u.container.querySelector('textarea[aria-label="输入提示词"]')!;
    fireEvent.change(ta, { target: { value: "用大肉棒塞入小穴" } });
    expect(u.container.querySelector(".ih-fix")?.textContent).toContain("塞入后庭");
    const preview = u.container.querySelector(".ih-preview-text")?.textContent || "";
    expect(preview).toContain("阮白想对墨渊做：用大肉棒塞入后庭");
    expect(preview).not.toContain("小穴");
  });

  it("女角色：玉门与后庭都在", async () => {
    const u = renderHub();
    await openCard(u, "阮白");
    expect(u.getByRole("button", { name: "部位 玉门" })).toBeTruthy();
    expect(u.getByRole("button", { name: "部位 后庭" })).toBeTruthy();
    expect(u.queryByRole("button", { name: "部位 玉茎" })).toBeNull();
  });

  it("使用背包物品 + 提示词：预览里带上物品（大肉棒 → 塞入小穴）", async () => {
    const u = renderHub({ items: [{ name: "大肉棒", quantity: 1 }, { name: "半包药材", quantity: 1 }] });
    await openCard(u, "阮白");
    fireEvent.change(u.container.querySelector('select[aria-label="使用物品"]')!, { target: { value: "大肉棒" } });
    fireEvent.change(u.container.querySelector('textarea[aria-label="输入提示词"]')!, { target: { value: "塞入小穴" } });
    const preview = u.container.querySelector(".ih-preview-text")?.textContent || "";
    expect(preview).toContain("阮白想对自己的身体做（自慰、取悦自己）：塞入小穴");
    expect(preview).toContain("借助物品：大肉棒");
  });

  it("快捷语义：把写好的提示词存为快捷语，清空后点一下又填回来", async () => {
    const u = renderHub();
    await openCard(u, "墨渊");
    const ta = u.container.querySelector('textarea[aria-label="输入提示词"]') as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: "掐住他的下巴吻上去" } });
    fireEvent.click(u.getByRole("button", { name: "存为快捷语" }));
    await waitFor(() => expect(u.getByRole("button", { name: "掐住他的下巴吻上去" })).toBeTruthy());
    fireEvent.change(ta, { target: { value: "" } });
    expect((u.container.querySelector(".ih-preview-text")?.textContent || "")).toContain("先点一个部位");
    fireEvent.click(u.getByRole("button", { name: "掐住他的下巴吻上去" }));
    expect((u.container.querySelector('textarea[aria-label="输入提示词"]') as HTMLTextAreaElement).value).toBe("掐住他的下巴吻上去");
  });

  it("自定义部位：起名 + 在模特上点位置 + 保存 → 出现自定义 chip 并被选中", async () => {
    const u = renderHub();
    await openCard(u, "墨渊");
    const svg = u.container.querySelector("svg.bm-svg") as SVGSVGElement;
    (svg as unknown as { createSVGPoint: () => unknown }).createSVGPoint = () => ({
      x: 0,
      y: 0,
      matrixTransform: () => ({ x: 120, y: 210 }),
    });
    (svg as unknown as { getScreenCTM: () => unknown }).getScreenCTM = () => ({ inverse: () => ({}) });

    fireEvent.click(u.getByRole("button", { name: "＋ 自定义部位" }));
    fireEvent.change(u.container.querySelector('input[aria-label="自定义部位名称"]')!, { target: { value: "后颈" } });
    fireEvent.change(u.container.querySelector('textarea[aria-label="自定义部位文案"]')!, { target: { value: "低头吻了吻{n}的后颈" } });
    fireEvent.click(u.getByRole("button", { name: "在模特上点位置" }));
    fireEvent.click(svg);
    await waitFor(() => expect(u.container.textContent).toContain("落点：正面"));
    fireEvent.click(u.getByRole("button", { name: "保存部位" }));
    await waitFor(() => expect(u.container.querySelector(".bm-hint-label")?.textContent).toBe("后颈"));
    expect(u.container.querySelector(".bm-hint p")?.textContent).toContain("后颈");
    // 存进 localStorage，下次打开还在
    const raw = window.localStorage.getItem("novel-smith:body-custom-zones:v1");
    expect(raw).toContain("后颈");
  });

  it("正在生成正文（disabled）时推演按钮不可点", async () => {
    const u = renderHub({ disabled: true });
    await openCard(u, "墨渊");
    fireEvent.change(u.container.querySelector('textarea[aria-label="输入提示词"]')!, { target: { value: "抱住他" } });
    const btn = u.getByRole("button", { name: "推演这一步" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(u.onAct).not.toHaveBeenCalled();
    expect(u.container.textContent).toContain("正文正在生成中");
  });
});

describe("互动抽屉：接线（v3.31.0）", () => {
  const page = read("src/app/gamesaga/[sagaId]/page.tsx");
  const css = read("src/app/globals.css");
  const hub = read("src/components/game/saga/InteractionHub.tsx");
  const prompts = read("src/core/game/game-prompts.ts");

  it("页面：输入区不再挂身体模特；互动挂在右侧抽屉里，并接实时位置/状态/行动", () => {
    expect(page).toContain('import { InteractionHub } from "@/components/game/saga/InteractionHub"');
    expect(page).not.toContain("BodyMannequin");
    expect(page).not.toContain("dockTargets");
    expect(page).toContain("<InteractionHub");
    for (const s of [
      "open={!!embedded || showSocial}",
      'meName={saga?.playAsName || ""}',
      "items={items}",
      'placeLabel={places.current || ""}',
      "timeLabel={formatCalendarClock(clock, { compact: true })}",
      'disabled={status !== "playing"}',
      'onAct={(t) => { void act("custom", t); }}',
      // v3.43.0：互动页点「传音」先收起互动抽屉再开传音（两块不再叠着）
      "onOpenChat={(who) => { if (embedded) setInteractChar(null); setShowSocial(false); setSocialWith(undefined); notifyLedgerChanged(\"interact\"); setChatWith(who); setShowChat(true); }}",
      // v3.43.0：传音页点「互动 ›」也能直接到他的互动页
      "onOpenInteract={(who) => { setShowChat(false); setChatWith(undefined); setSocialWith(who); setShowSocial(true); }}",
      "onOpenLegacy=",
      "onClose=",
    ]) {
      expect(page).toContain(s);
    }
    // 在输入区（「空过」之后、输入框之前）不再有身体块
    const lines = page.split("\n");
    const passLine = lines.findIndex((l) => l.includes('act("pass"'));
    const inputLine = lines.findIndex((l) => l.includes("zm-input max-h-24"));
    const hubLine = lines.findIndex((l) => l.trim().startsWith("<InteractionHub"));
    expect(passLine).toBeGreaterThan(-1);
    expect(inputLine).toBeGreaterThan(passLine);
    expect(hubLine).toBeGreaterThan(-1);
    expect(page.indexOf("{renderInteraction()}")).toBeGreaterThan(page.indexOf("zm-input max-h-24"));
    // 旧的社交台作为「递帖切磋」保留
    expect(page).toContain("<SocialPanel");
    expect(page).toContain("open={showSocialLegacy}");
  });

  it("样式：右侧固定抽屉（不遮住正文列），窄屏自适应，减少动效", () => {
    expect(css).toContain(".ih-drawer {");
    const block = css.slice(css.indexOf(".ih-drawer {"), css.indexOf(".ih-head {"));
    expect(block).toContain("position: fixed");
    expect(block).toContain("right: 56px");
    expect(block).toMatch(/width:\s*440px/);
    expect(block).toMatch(/z-index:\s*1950/);
    // v3.31.1 复盘（实测截图抓到的）：--nv-surface-1 在宣纸主题里是 rgba(...,0.030)，几乎全透明 →
    // 抽屉底下的正文、别的抽屉整片透出来叠字。抽屉的底必须是实色纸面。
    const decl = block.replace(/\/\*[\s\S]*?\*\//g, ""); // 去掉注释，只看真生效的声明
    expect(decl).toContain("var(--zm-paper, #F2EAD9)");
    expect(decl).not.toContain("--nv-surface-1");
    expect(decl).not.toContain("--nv-surface-2");
    expect(css).toContain(".ih-card.is-self");
    expect(css).toContain(".ih-gate {");
    expect(css).toContain(".ih-preview-text");
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.ih-drawer \{ animation: none; \}/);
  });

  it("v3.31.1 复盘：互动抽屉与其它大抽屉互斥（别的抽屉后开，互动自动收起；点互动会把别的都关了）", () => {
    expect(page).toContain(
      "if (showRightDrawer || showPushDrawer || showChat || showVoice || familyOpen || tasksOpen || dungeonOpen) setShowSocial(false);"
    );
    expect(page).toContain(
      "setShowVoice(false); setFamilyOpen(false); setMarketOpen(false); setAssistantOpen(false); setSocialWith(undefined); setShowSocial(true); setShowSocialLegacy(false);"
    );
  });

  it("抽屉源码：名录取 social + 角色卡接口；性别只读；用 buildBodyIntent 合成", () => {
    expect(hub).toContain("/api/game/world/social?sessionId=");
    expect(hub).toContain("view=interaction");
    expect(hub).not.toContain("/characters`");
    expect(hub).not.toContain("confirmGender");
    expect(hub).toContain("buildBodyIntent(");
    expect(hub).toContain("onOpenLegacy");
    expect(page).toContain("setShowSocialLegacy(false)");
    // v3.31.1 复盘：头部不能用 <header>——会被 html.theme-yunbi header 的深色底规则命中，变成一条黑带
    expect(hub).toContain('<div className="ih-head">');
    expect(hub).not.toContain('<header className="ih-head">');
  });

  it("提示词是意图不是事实（全端）：grounding / 视角契约 / 轮锚都改成「尝试、可扩写、不得改意图、失败保留意图」", () => {
    const boundary=read("src/core/game/turn-intent.ts");
    expect(prompts).toContain("renderTurnIntent(input,intent)");
    expect(prompts).toContain("玩家提供本轮意图");
    expect(prompts).toContain("不得改掉玩家的对象与意图");
    expect(boundary).toContain("全都是尚未发生的意图");
    expect(boundary).toContain("念头不会自动出口");
    expect(boundary).toContain("后面的动作不能补成事实");
    expect(prompts).not.toContain("作者希望这一轮发生什么");
    expect(prompts).not.toContain("把作者指令的内容在本轮正文落地一次");
    // 导演编排（v3.66 左转后叫「上帝镜头」）也只是方向：要演过程，结果不由编排直接决定
    expect(prompts).toContain("拟议的情境与镜头方向");
    expect(prompts).toContain("镜头不等于规则");
    expect(prompts).not.toContain("是你必须顺着演出的编排");
  });
});

it("在场才可约战、接战或直接攻击，约战保留原话",async()=>{
  const onEngage = vi.fn(async () => "今日不打。");
  const u=renderHub({onEngage});
  await openCard(u,"墨渊",false);
  fireEvent.change(u.getByLabelText("约战原话"),{target:{value:"过三招？"}});
  fireEvent.click(u.getByRole("button",{name:"约战"}));
  await waitFor(()=>expect(u.getByText("今日不打。")).toBeInTheDocument());
  expect(onEngage).toHaveBeenCalledWith("墨渊","spar","过三招？");
  expect(u.getByRole("button",{name:"直接攻击"})).toBeEnabled();
  expect(u.getByRole("button",{name:"接战"})).toBeEnabled();
  fireEvent.click(u.getByRole("button",{name:/返回/}));
  await openCard(u,"厉无殇");
  expect(u.queryByRole("button",{name:"直接攻击"})).toBeNull();
  expect(u.queryByRole("button",{name:"约战"})).toBeNull();
});
