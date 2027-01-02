// @vitest-environment jsdom
import { expect, it, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent,waitFor } from "@testing-library/react";
import {visitAction,visitView} from "@/core/game/town-visit";
import { TownSandbox } from "./TownSandbox";
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("重新打开仍取存档时辰，夜间显示全名按钮", async () => {
  const visit = {
    ...visitView({clock:{day:4,period:5,clockVersion:2}},"我",{}),
    clock: { day: 4, period: 5, clockVersion: 2 },
    time: "第四日 · 夜",
    place: "集市",
    doors: [],
    zones: [],
    people: [],
    sleeping: [],
    choices: [],
    goal: { label: "接单" },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        visit,
        cards: [],
        capsules: [],
        wallet: { amount: 0 },
        attitude: {},
      }),
    })),
  );
  for (let i = 0; i < 2; i++) {
    const screen = render(
      <TownSandbox sessionId="preview" onClose={() => {}} />,
    );
    await screen.findByText("第四日 · 夜", { selector: '[data-testid="town-clock"]' });
    expect(document.querySelector(".ts-bg-img")?.getAttribute("src")).toBe(
      "/weaver/ward/129.webp",
    );
    expect(
      document.querySelector('[data-venue="courtyard"]')?.textContent,
    ).toBe("庭院");
    expect(document.querySelectorAll(".fv-nav [data-venue]")).toHaveLength(14);
    expect(document.querySelector('[data-venue="palace"]')?.textContent).toBe("皇城");
    expect(document.querySelector('[data-night="observe"]')?.textContent).toContain("观察");
    screen.unmount();
  }
});
it("黑市顶栏直达巷口，付费只一次，买完能当场戴摘",async()=>{
 const sheets={阿飞:{}};
 const ext:any={clock:{day:1,period:2,clockVersion:2},townVisit:{venue:"blackmarket"},economy:{wallet:{amount:35,currency:"银两"}}};
 const ops:string[]=[];
 vi.stubGlobal("fetch",vi.fn(async(url:string,opts?:RequestInit)=>{
   let msg="";
   if(url.includes("/visit")&&opts?.method==="POST"){
     const cmd=JSON.parse(String(opts.body));ops.push(cmd.op);
     const out=visitAction(ext,"阿飞",sheets,cmd,1,.6);
     Object.assign(ext,out.patch);msg=out.msg;
   }
   return {ok:true,json:async()=>({ok:true,msg,visit:visitView(ext,"阿飞",sheets),wallet:ext.economy.wallet,attitude:{},cards:[],capsules:[]})};
 }));
 const s=render(<TownSandbox sessionId="preview" onClose={()=>{}}/>);
 const click=async(name:string)=>{
   const b=await s.findByRole("button",{name});
   await waitFor(()=>expect(b).toBeEnabled());fireEvent.click(b);
 };
 await click("买面具");expect(ext.townVisit.room).toBe("lane");
 await click("买面具 · 16 银两");
 await click("戴上面具");expect(ext.justice.masked).toBe(true);
 await click("摘下面具");
 await waitFor(()=>expect(ext.justice.masked).toBe(false));
 expect(ext.townBag.面具).toBe(1);
 expect(ext.economy.wallet.amount).toBe(19);
 expect(ops).toEqual(["enter","local-3","wearMask","wearMask"]);
});
