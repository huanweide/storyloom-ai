// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { WorldHudPanel } from "./WorldHudPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  try {
    window.localStorage.clear();
  } catch {
    /* ignore */
  }
});

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

const PROJECTION = {
  time: "第1日·午",
  playerLabel: "你",
  location: ["临江渡酒馆"],
  present: ["老掌柜"],
  holding: ["半块玉佩", "碎银（×12）"],
  status: ["气血：80", "灵力：42"],
  relations: ["老掌柜·好感：12（打听旧案）"],
  evidence: ["城南旧案：已收集"],
  brief: "【世界状态】",
};

function stubFetch(status: number, body: unknown) {
  const fn = vi.fn(async (..._args: unknown[]) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

describe("WorldHudPanel 世界状态三区", () => {
  it("没有会话时不请求、不渲染（不摆空壳）", () => {
    const fn = stubFetch(200, { ok: true, round: 2, projection: PROJECTION });
    const { container } = render(<WorldHudPanel sagaId="saga-1" sessionId={null} />);
    expect(fn).not.toHaveBeenCalled();
    expect(container.innerHTML).toBe("");
  });

  it("拉到投影后先是一行摘要；点开展开三区（此刻/在场/手边）再点收起", async () => {
    const fn = stubFetch(200, { ok: true, round: 2, projection: PROJECTION });
    const { container, getByRole } = render(<WorldHudPanel sagaId="saga-1" sessionId="sess-1" refreshKey={3} />);
    await waitFor(() => expect(container.textContent).toContain("世 界 状 态"));
    // 请求地址带 sagaId / sessionId
    const url = String(fn.mock.calls[0]?.[0] ?? "");
    expect(url).toContain("/api/game/saga/saga-1/world-graph?sessionId=sess-1");
    // 收起态：一行摘要 + 轮次
    expect(container.textContent).toContain("第1日·午 · 临江渡酒馆 · 在场 老掌柜");
    expect(container.textContent).toContain("第 2 轮");
    expect(container.textContent).not.toContain("此 刻");
    // 展开：三区都出现
    const btn = getByRole("button");
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain("此 刻");
    expect(container.textContent).toContain("此 时 在 场");
    expect(container.textContent).toContain("手 边 的 东 西");
    expect(container.textContent).toContain("半块玉佩、碎银（×12）");
    expect(container.textContent).toContain("老掌柜·好感：12（打听旧案）");
    expect(container.textContent).toContain("气血：80 · 灵力：42");
    expect(container.textContent).toContain("城南旧案：已收集");
    expect(window.localStorage.getItem("novel-smith:world-hud-open")).toBe("1");
    // 再点收起
    fireEvent.click(btn);
    expect(container.textContent).not.toContain("此 刻");
    expect(container.textContent).toContain("世 界 状 态");
    expect(window.localStorage.getItem("novel-smith:world-hud-open")).toBe("0");
  });

  it("空投影也有兜底文案（尚未明确所在 / 看不出还有谁在 / 两手空空）", async () => {
    stubFetch(200, {
      ok: true,
      round: 1,
      projection: { ...PROJECTION, time: null, location: [], present: [], holding: [], status: [], relations: [], evidence: [] },
    });
    const { container, getByRole } = render(<WorldHudPanel sagaId="saga-1" sessionId="sess-1" />);
    await waitFor(() => expect(container.textContent).toContain("世 界 状 态"));
    fireEvent.click(getByRole("button"));
    expect(container.textContent).toContain("尚未明确所在");
    expect(container.textContent).toContain("看不出还有谁在");
    expect(container.textContent).toContain("两手空空");
    expect(container.textContent).toContain("时间未定");
  });

  it("404（还没结算过）不渲染；500 显示告警文案且不崩", async () => {
    stubFetch(404, { ok: false, error: "尚未生成世界图" });
    const first = render(<WorldHudPanel sagaId="saga-1" sessionId="sess-1" />);
    await waitFor(() => expect(first.container.innerHTML).toBe(""));
    cleanup();
    vi.unstubAllGlobals();
    stubFetch(500, { ok: false, error: "读取世界图失败" });
    const second = render(<WorldHudPanel sagaId="saga-1" sessionId="sess-1" />);
    await waitFor(() => expect(second.container.textContent).toContain("读取世界图失败"));
    expect(second.container.textContent).not.toContain("世 界 状 态");
  });

  it("接线：saga 页在正文区之前挂载 WorldHudPanel，按回合数刷新", () => {
    const src = read("src/app/gamesaga/[sagaId]/page.tsx");
    expect(src).toContain('import { WorldHudPanel } from "@/components/game/saga/WorldHudPanel"');
    expect(src).toContain("<WorldHudPanel");
    expect(src).toContain("sagaId={sagaId}");
    expect(src).toContain("sessionId={sessionId}");
    expect(src).toContain("refreshKey={turns.length}");
    expect(src).toContain("note={worldNote}");
  });

  it("本轮回执（note）：展开时显示在底部；没有回执时不占位；收起时不显示", async () => {
    stubFetch(200, { ok: true, round: 2, projection: PROJECTION });
    const { container, getByRole } = render(
      <WorldHudPanel sagaId="saga-1" sessionId="sess-1" note="本轮世界变动已记下：掌柜收下玉佩" />,
    );
    await waitFor(() => expect(container.textContent).toContain("世 界 状 态"));
    // 收起态：回执不占位（面板只占一行）
    expect(container.textContent).not.toContain("本轮世界变动已记下");
    fireEvent.click(getByRole("button"));
    expect(container.textContent).toContain("本轮世界变动已记下：掌柜收下玉佩");
    cleanup();
    vi.unstubAllGlobals();
    stubFetch(200, { ok: true, round: 2, projection: PROJECTION });
    const plain = render(<WorldHudPanel sagaId="saga-1" sessionId="sess-1" />);
    await waitFor(() => expect(plain.container.textContent).toContain("世 界 状 态"));
    fireEvent.click(plain.getByRole("button"));
    expect(plain.container.textContent).not.toContain("本轮世界变动");
  });
});
