// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ShadowActions } from "./ShadowActions";

afterEach(() => vi.unstubAllGlobals());

it("收手与切换人物都撤销选择，行刺确认只将当前战阵交给页面", async () => {
  const posts: unknown[] = [];
  const changed = vi.fn();
  const open = vi.fn();
  const click = async (name: string) => fireEvent.click(await screen.findByRole("button", {name}));
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      return Response.json({ok:true, line:"交锋", sagaId:"book", battleId:"b1"});
    }
    const target = new URL(url, "http://localhost").searchParams.get("targetName");
    return Response.json({ok:true, token:target, free:true, near:true, hasMask:true, cash:true, item:true, sagaId:"book"});
  });
  const view = render(<ShadowActions sessionId="session" targetName="宋七" onChanged={changed}/>);
  expect(screen.queryByText("偷窃")).toBeNull();
  await click("暗中");
  await click("蒙面");
  expect(posts).toHaveLength(0);
  await click("撤销");
  await click("偷窃");
  await click("钱袋");
  await click("撤销");
  expect(posts).toHaveLength(0);
  await click("行刺");
  view.rerender(<ShadowActions sessionId="session" targetName="方九" onChanged={changed}/>);
  expect(screen.queryByText("默袭")).toBeNull();
  await click("暗中");
  await click("行刺");
  await click("撤销");
  expect(posts).toHaveLength(0);
  window.addEventListener("storyloom:shadow-battle", open, {once:true});
  await click("行刺");
  await click("默袭");
  expect(posts).toHaveLength(0);
  await click("确认");
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(posts).toMatchObject([{sessionId:"session", targetName:"方九", token:"方九", op:"strike"}]);
  expect(open).toHaveBeenCalledOnce();
  expect(open.mock.calls[0][0].detail).toEqual({sessionId:"session", sagaId:"book", battleId:"b1"});
  view.unmount();
});

it("来往先核失物再归还，行刺只对在场对象显示踩点", async () => {
  const calls: string[] = [];
  const changed=vi.fn();
  vi.stubGlobal("fetch",async (_url:string,init:RequestInit)=>{
    if(init.method==="POST") {
      calls.push(JSON.parse(String(init.body)).op);
      return Response.json({ok:true,line:"已经办妥"});
    }
    return Response.json({ok:true,free:true,near:true,token:"new",lost:"赤铁矿",prepared:calls.includes("scout")});
  });
  const view=render(<ShadowActions sessionId="session" targetName="顾师傅" mode="return" onChanged={changed}/>);
  const click=async (name:string)=>fireEvent.click(await view.findByRole("button",{name}));
  await click("归还");
  expect(view.getByText("赤铁矿")).toBeTruthy();
  await click("撤销");
  expect(calls).toHaveLength(0);
  await click("归还");
  await click("交还");
  await waitFor(()=>expect(calls).toEqual(["return"]));
  view.rerender(<ShadowActions sessionId="session" targetName="顾师傅" mode="act" onChanged={changed}/>);
  await click("暗中");
  await click("行刺");
  await click("踩点");
  await click("确认");
  await waitFor(()=>expect(calls).toEqual(["return","scout"]));
  await click("行刺");
  expect(view.queryByRole("button",{name:"踩点"})).toBeNull();
  expect(view.getByText("已看清架势")).toBeTruthy();
});

