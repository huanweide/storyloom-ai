// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { PreGenConfirm } from "./PreGenConfirm";

/**
 * v3.1.126：本弹窗的 3 个标签原先都只是"视觉上写着字"——label 摆在输入框旁边，
 * 既没有 htmlFor、也没有把控件包进去，属"看得见、念不出、点不到"。
 * 修法是给 label 补 htmlFor、给控件补 id。这里用 getByLabelText 验证真实关联，
 * 若有人把 htmlFor 删掉，用例立刻失败。
 */
const renderDialog = (overrides: Record<string, unknown> = {}) =>
  render(
    <PreGenConfirm
      projectId="p1"
      authorNote=""
      onAuthorNoteChange={vi.fn()}
      onConfirm={vi.fn()}
      onCancel={vi.fn()}
      {...(overrides as unknown as Record<string, never>)}
    />,
  );

describe("v3.1.126 PreGenConfirm 标签与控件显式关联", () => {
  beforeEach(() => {
    // 组件挂载即拉取"预写角色卡"，空数组即可让表单进入可渲染态
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ scheduledCards: [] }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        ),
      ),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("人物输入框能被标签文本定位，且 id 与 htmlFor 对应", async () => {
    renderDialog();
    const input = await screen.findByLabelText(/人物（可选/);
    expect(input.tagName).toBe("INPUT");
    expect(input.id).toBe("pregen-characters");
  });

  it("作者指令 textarea 能被标签文本定位", async () => {
    renderDialog();
    const ta = await screen.findByLabelText(/作者指令（本章权重/);
    expect(ta.tagName).toBe("TEXTAREA");
    expect(ta.id).toBe("pregen-author-note");
  });

  it("章纲标签的 htmlFor 指向 pregen-chapter-outline（控件按需渲染，但关联必须已就位）", async () => {
    renderDialog({ nodeId: "n1" });
    await screen.findByLabelText(/人物（可选/);
    // Modal 走 portal 渲染到 body，故用 document 查询而非 render 容器
    expect(document.querySelector('label[for="pregen-chapter-outline"]')).toBeTruthy();
  });
});

describe("2027-01-01 章纲流式起草：多彩提示按钮 + 自动流式填写", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubStreamingFetch() {
    const calls: string[] = [];
    const enc = new TextEncoder();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        calls.push(String(url));
        if (String(url).includes("pre-write-cards")) {
          return Promise.resolve(
            new Response(JSON.stringify({ scheduledCards: [] }), { status: 200, headers: { "content-type": "application/json" } }),
          );
        }
        if (String(url).includes("chapter-outline/stream")) {
          const body = new ReadableStream({
            start(c) {
              c.enqueue(enc.encode('data: {"type":"token","content":"【起】"}\n\n'));
              c.enqueue(enc.encode('data: {"type":"token","content":"林风夜闯禁地。"}\n\n'));
              c.enqueue(
                enc.encode(
                  'data: {"type":"done","outline":"【起】林风夜闯禁地。","hints":[{"key":"beats","label":"起承转合","hint":"四拍","tone":"amber"},{"key":"lineA","label":"线A","hint":"主线","tone":"sky"},{"key":"lineB","label":"线B","hint":"副线","tone":"violet"},{"key":"hook","label":"章末钩子","hint":"钩子","tone":"rose"}]}\n\n',
                ),
              );
              c.close();
            },
          });
          return Promise.resolve(new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }));
        }
        return Promise.resolve(new Response("{}", { status: 200 }));
      }),
    );
    return calls;
  }

  it("打开即自动流式起草章纲，并显示 起承转合/线A/线B/章末钩子 四个提示按钮", async () => {
    const calls = stubStreamingFetch();
    renderDialog({ nodeId: "n1", autoOutline: true });
    expect(await screen.findByRole("button", { name: /起承转合/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^线A$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^线B$/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /章末钩子/ })).toBeTruthy();
    await vi.waitFor(() => {
      const ta = document.getElementById("pregen-chapter-outline") as HTMLTextAreaElement;
      expect(ta?.value).toContain("林风夜闯禁地");
    });
    expect(calls.some((u) => u.includes("chapter-outline/stream"))).toBe(true);
  });

  it("点提示按钮把它写的修改建议填进建议框", async () => {
    stubStreamingFetch();
    renderDialog({ nodeId: "n1", autoOutline: true });
    const btn = await screen.findByRole("button", { name: /章末钩子/ });
    btn.click();
    const advice = (await screen.findByLabelText("章纲修改建议")) as HTMLInputElement;
    expect(advice.value.length).toBeGreaterThan(0);
  });
});
