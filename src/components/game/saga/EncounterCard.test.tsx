// @vitest-environment jsdom
import { afterEach, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CharacterSheetPanel } from "./CharacterSheetPanel";
const name = "顾衡";
const props = {
  sagaId: "s",
  sessionId: "r",
  open: true,
  initialName: name,
  isPlayerView: false,
  onClose: () => {},
  items: [
    {
      name: "外来玉印",
      quantity: 1,
      owner: name,
      category: "equipment",
      source: "双坊",
      equipped: true,
      acquiredRound: 1,
    },
  ],
};
const temp = {
  name,
  encounterView: true,
  actorId: "field:test:n0",
  role: "摆渡人",
  appearance: "衣上带泥",
  gender: "男",
  age: 24,
  portrait: "/portraits/ancient/spare-taoist.webp",
  background: "不应显示的私密履历",
  experiences: [{ text: "不应显示的记忆" }],
};
function mock() {
  const read = vi.fn(async (input: RequestInfo | URL) =>
    !String(input).includes("/characters")
      ? new Response("{}", { status: 404 })
      : new Response(
          JSON.stringify({
            ok: true,
            sheets: { [name]: { name, role: "同名纸商", gender: "男", age: 51, background: "旧档" } },
          }),
        ),
  );
  vi.stubGlobal("fetch", read);
  return read;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("现场借原生名牒展示白名单，不查人物档也不挂载编辑器和装备", async () => {
  const read = mock();
  const x = render(<CharacterSheetPanel {...props} fallbackSheet={temp} />);
  await new Promise((r) => setTimeout(r, 20));
  expect(read).not.toHaveBeenCalled();
  expect(x.container.querySelector(".nv-sheet")?.textContent).toContain("摆渡人");
  expect(screen.getByText("衣上带泥")).toBeTruthy();
  expect(x.container.textContent).not.toMatch(
    /同名纸商|外来玉印|不应显示|人物名录|编辑|补全档案|绘制立绘|物品栏|记忆|换人/,
  );
  expect(x.container.querySelector("img")?.getAttribute("src")).toBe(temp.portrait);
});
it("正式卡正常读取，切入同名游历人物后不继承正式卡状态，换回仍能读", async () => {
  const read = mock();
  const x = render(<CharacterSheetPanel {...props} />);
  await waitFor(() => expect(x.container.textContent).toContain("同名纸商"));
  // 等原卡的听雨楼查询完成，再单独记录现场卡产生的请求。
  await waitFor(() => expect(read.mock.calls.some(([url]) => String(url).includes("/world/rain?"))).toBe(true));
  await Promise.all(read.mock.results.map((r) => r.value));
  read.mockClear();
  x.rerender(<CharacterSheetPanel {...props} fallbackSheet={temp} />);
  await new Promise((r) => setTimeout(r, 30));
  expect(x.container.textContent).not.toContain("同名纸商");
  expect(x.container.textContent).toContain("摆渡人");
  expect(read).not.toHaveBeenCalled();
  x.rerender(<CharacterSheetPanel {...props} />);
  await waitFor(() => expect(x.container.textContent).toContain("同名纸商"));
  expect(read).toHaveBeenCalled();
});

it.each(["", "/wrong.webp", temp.portrait])("现场无可用立绘仅显示姓名，不留绘制或放大按钮 %s", async (portrait) => {
  const read = mock();
  const x = render(<CharacterSheetPanel {...props} fallbackSheet={{ ...temp, portrait }} />);
  if (portrait === temp.portrait) fireEvent.error(x.container.querySelector("img")!);
  expect(x.container.textContent).not.toMatch(/绘一张|绘立绘|放大查看/);
  const mark = x.container.querySelector('[aria-label="顾衡的姓名占位"]');
  expect(mark).toBeTruthy();
  expect(mark?.closest("button")).toBeNull();
  expect(x.container.querySelector('button[title*="立绘"]')).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

it("游历卡不读取正式背包，点物名只预填提问，口述和观察分开", () => {
  const ask = vi.fn(),
    read = mock();
  const detail = {
    ...temp,
    onAskItem: ask,
    loadout: {
      gear: [{ slot: "held", name: "乌木刀" }],
      bag: [{ name: "旧砚", claim: "端州旧物。", seen: "石底有裂纹", description: "伪造底账", price: 989 }],
    },
  };
  const x = render(<CharacterSheetPanel {...props} fallbackSheet={detail} />);
  expect(screen.getByLabelText("此刻穿戴")).toHaveTextContent("乌木刀");
  expect(screen.getByLabelText("随身行囊")).toHaveTextContent("旧砚");
  expect(x.container.textContent).toMatch(/本人说法.*端州旧物/);
  expect(x.container.textContent).toMatch(/亲眼所见.*石底有裂纹/);
  expect(x.container.textContent).not.toMatch(/外来玉印|伪造底账|989/);
  fireEvent.click(screen.getByRole("button", { name: /旧砚/ }));
  expect(ask).toHaveBeenCalledWith("旧砚");
  expect(read).not.toHaveBeenCalled();
});
