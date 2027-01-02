// @vitest-environment jsdom
import {afterEach,expect,it,vi} from "vitest";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import {cardBag,visiblePack} from "@/core/game/character-dossier";
import {notifyLedgerChanged} from "@/core/game/ledger-bus";
import {CharacterSheetView} from "./CharacterSheetView";

vi.mock("./CaptiveCard",()=>({
  CaptiveCard:({sessionId,id,close}:{sessionId:string;id:string;close:()=>void})=>
    <button onClick={close}>关闭 {sessionId}/{id}</button>,
}));
const actor={name:"阿飞",isPlayer:true};
const proof={name:"龟甲缚 · 徐凤年",owner:"阿飞",captiveId:"id1",quantity:1,category:"quest"};
const xu={id:"id1",name:"徐凤年",avatarUrl:"/portrait/xu",role:"北凉世子",realm:"金丹中期",price:1660,currency:"灵石"};
const other={...xu,id:"id2",name:"陈甲",avatarUrl:""};
afterEach(()=>vi.unstubAllGlobals());
it("抓获凭据不进入衣物、穿戴或普通物品，不向旁观者透露，衣甲仍可照常识别",()=>{
 const items=[proof,{name:"旧甲",owner:"阿飞",quantity:1}];
 expect(cardBag(items,"阿飞",{worn:{held:{name:proof.name,state:"worn"}}}).map(x=>x.name)).toEqual(["旧甲"]);
 expect(visiblePack(items,"阿飞","旁人",[proof.name]).items).not.toContain(proof);
});
it("全部与抓获共用真人头像，点击直接进入正确会话，新增与转手同步人数",async()=>{
 let list=[xu];
 const fetcher=vi.fn(async(_url:string)=>({ok:true,json:async()=>({ok:true,me:"阿飞",captives:list})}));
 vi.stubGlobal("fetch",fetcher);
 const onUseItem=vi.fn();
 render(<CharacterSheetView sheet={actor} grouped={{quest:[proof],other:[{name:"旧甲",quantity:1}]}} sessionId="chapter" playerName="阿飞" onUseItem={onUseItem} sagaId="s" focusTab="bag"/>);
 const card=await screen.findByRole("button",{name:/抓获.*徐凤年.*交互/});
 expect(fetcher.mock.calls[0][0]).toBe("/api/game/world/captive?sessionId=chapter");
 expect(screen.getByRole("tab",{name:/全部/})).toHaveTextContent("2");
 expect(screen.getByRole("tab",{name:/衣物/})).toHaveTextContent("1");
 expect(card).not.toHaveTextContent("凡");
 const avatar=within(card).getByAltText("徐凤年");
 expect(avatar).toHaveAttribute("src",xu.avatarUrl);
 fireEvent.click(avatar);
 fireEvent.click(screen.getByRole("button",{name:"关闭 chapter/id1"}));
 fireEvent.click(screen.getByRole("tab",{name:/抓获/}));
 expect(screen.queryByText("旧甲")).not.toBeInTheDocument();
 expect(screen.queryByText("绘制外观")).not.toBeInTheDocument();
 list=[xu,other];
 act(()=>notifyLedgerChanged("arena"));
 await waitFor(()=>expect(screen.getByRole("tab",{name:/抓获/})).toHaveTextContent("2"));
 fireEvent.click(screen.getByRole("button",{name:/抓获.*陈甲.*交互/}));
 expect(screen.getByText("关闭 chapter/id2")).toBeInTheDocument();
 list=[xu];
 act(()=>notifyLedgerChanged("market"));
 await waitFor(()=>expect(screen.queryByText("关闭 chapter/id2")).not.toBeInTheDocument());
 expect(screen.getByRole("tab",{name:/抓获/})).toHaveTextContent("1");
 expect(onUseItem).not.toHaveBeenCalled();
});
it("打开时名单是空的也能收到首次抓获",async()=>{
 const fetcher=vi.fn()
   .mockResolvedValueOnce({ok:true,json:async()=>({ok:true,me:"阿飞",captives:[]})})
   .mockResolvedValueOnce({ok:true,json:async()=>({ok:true,me:"阿飞",captives:[xu]})});
 vi.stubGlobal("fetch",fetcher);
 render(<CharacterSheetView sheet={actor} grouped={{}} sessionId="active" playerName="阿飞" focusTab="bag"/>);
 const tab=await screen.findByRole("tab",{name:/抓获.*0/});
 fireEvent.click(tab);
 expect(screen.getByText("暂无抓获")).toBeInTheDocument();
 act(()=>notifyLedgerChanged("arena"));
 expect(await screen.findByRole("button",{name:/抓获.*徐凤年/})).toBeInTheDocument();
 expect(tab).toHaveTextContent("1");
});
it("空背包也能读取本人名下的抓获，切换他人或无会话后不留下姓名和操作",async()=>{
 const fetcher=vi.fn(async()=>({ok:true,json:async()=>({ok:true,me:"阿飞",captives:[xu]})}));
 vi.stubGlobal("fetch",fetcher);
 const {rerender}=render(<CharacterSheetView sheet={actor} grouped={{}} sessionId="active" playerName="阿飞" focusTab="bag"/>);
 fireEvent.click(await screen.findByRole("button",{name:/抓获.*徐凤年.*交互/}));
 rerender(<CharacterSheetView sheet={{name:"他人"}} grouped={{quest:[proof]}} sessionId="active" playerName="阿飞" focusTab="bag"/>);
 expect(screen.queryByText(/徐凤年|关闭 active/)).not.toBeInTheDocument();
 rerender(<CharacterSheetView sheet={actor} grouped={{quest:[proof]}} playerName="阿飞" focusTab="bag"/>);
 expect(screen.queryByText(/徐凤年|关闭 active/)).not.toBeInTheDocument();
 expect(fetcher).toHaveBeenCalledTimes(1);
});

it("背包请求迟回和同一章节换人后不显示原看守的抓获名单",async()=>{
 let finish!:(data:unknown)=>void;
 const fetcher=vi.fn()
   .mockImplementationOnce(()=>new Promise(r=>{finish=r}))
   .mockResolvedValueOnce({ok:true,json:async()=>({ok:true,me:"阿飞",captives:[other]})})
   .mockResolvedValueOnce({ok:true,json:async()=>({ok:true,me:"他人",captives:[xu]})});
 vi.stubGlobal("fetch",fetcher);
 render(<CharacterSheetView sheet={actor} grouped={{}} sessionId="active" playerName="阿飞" focusTab="bag"/>);
 await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(1));
 act(()=>notifyLedgerChanged("external"));
 expect(await screen.findByRole("button",{name:/抓获.*陈甲/})).toBeInTheDocument();
 await act(async()=>finish({ok:true,json:async()=>({ok:true,me:"阿飞",captives:[xu]})}));
 expect(screen.queryByText("徐凤年")).not.toBeInTheDocument();
 await act(async()=>notifyLedgerChanged("external"));
 expect(screen.queryByText("徐凤年")).not.toBeInTheDocument();
 expect(screen.queryByText("陈甲")).not.toBeInTheDocument();
});
