// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CardItem } from "@/core/game/character-dossier";
import { CharacterSheetPanel } from "./CharacterSheetPanel";
import { CharacterSheetView } from "./CharacterSheetView";

const sword = (id: string, maker: string): CardItem => ({
  name: "寒泉剑", owner: "江绣", category: "weapon", source: "西市", effect: { atk: 4 },
  craft: {id, slot:"held", maker, city:"溪镇", recipe:"spring", day:3, durability:85, work:2, history:["收货"]},
});
const first = sword("wf:1", "王铁匠");
const second = sword("wf:2", "章铁匠");
const sheet = { name:"江绣", age:29, role:"裁缝", craftPost:"南城/cloth", status:{location:"西市", hp:0}, trainingState:{health:88, stamina:41},
  attire: {worn:{held:{itemId:"wf:2", name:"寒泉剑",state:"worn"}}} };

afterEach(() => vi.unstubAllGlobals());

it("概览不触发推演，点击穿戴打开对应工坊物并按编号卸下", async () => {
  const calls: string[] = [];
  const submit = vi.fn();
  vi.stubGlobal("fetch", async (url:string, init?: RequestInit) => {
    calls.push(url);
    if (init?.method === "POST") submit(JSON.parse(String(init.body)));
    return {ok:true,json:async()=>({gear:[first,second],revision:3})};
  });
  const {rerender} = render(<CharacterSheetView sheet={null} grouped={{}}/>);
  rerender(<CharacterSheetView sheet={sheet} grouped={{equipment:[first,second]}} sagaId="sg" sessionId="档"
    onUseItem={() => { throw Error("不得按名称切换装备"); }}/>);
  expect(screen.getByText("29岁")).toBeInTheDocument();
  expect(screen.getByText("西市")).toBeInTheDocument();
  expect(screen.getByText("0")).toBeInTheDocument();
  expect(screen.getByText("41")).toBeInTheDocument();
  expect(screen.getByText("南城 · 制衣坊")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"本事"}));
  expect(screen.getByRole("button",{name:"推演成长"})).toBeEnabled();
  expect(calls).toEqual([]);
  fireEvent.click(screen.getByRole("button",{name:"概览"}));
  fireEvent.click(within(screen.getByLabelText("此刻穿戴")).getByRole("button",{name:/寒泉剑/}));
  expect(screen.getByText("章铁匠 制")).toBeInTheDocument();
  const remove=screen.getByRole("button",{name:"卸下"});
  await waitFor(()=>expect(remove).toBeEnabled());
  fireEvent.click(remove);
  await waitFor(()=>expect(submit).toHaveBeenCalledWith({sessionId:"档",revision:3,id:"wf:2",op:"unequip"}));
  fireEvent.click(screen.getByRole("button",{name:"查看"}));
  expect(screen.getByText("第 1 号")).toBeInTheDocument();
  fireEvent.click(screen.getByText("第 1 号"));
  expect(screen.getByText("王铁匠 制")).toBeInTheDocument();
});

it("查看别人的关系和装备时不允许代替他换装",()=>{
  const fetcher=vi.fn();
  vi.stubGlobal("fetch",fetcher);
  render(<CharacterSheetView sheet={{...sheet,relations:[{name:"阿宁",relation:"师父"}]}}
    playerName="阿宁" grouped={{equipment:[second]}} contextSessionId="档" />);
  fireEvent.click(screen.getByRole("button",{name:"师父"}));
  expect(screen.getAllByText("师父").length).toBeGreaterThan(0);
  fireEvent.click(screen.getByRole("button",{name:/物品栏/}));
  expect(screen.queryByText("章铁匠 制")).not.toBeInTheDocument();
  expect(screen.queryByText("寒泉剑")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/概览/}));
  expect(screen.getByText("寒泉剑")).toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"卸下"})).not.toBeInTheDocument();
  expect(fetcher).not.toHaveBeenCalled();
});

it("名册能按别名和地点定位，回车跟去同一张卡，星标和人际备注保存后可筛选",async()=>{
  const people={江绣:sheet,柳沅:{name:"柳沅",age:23,role:"掌柜",aliases:["柳娘"],status:{location:"东市"}},沈星:{name:"沈星",dead:true}};
  const writes=vi.fn();
  vi.stubGlobal("fetch",async (url:string,init?:RequestInit)=>{
    if (init?.method === "PATCH") {
      const {name,patch}=JSON.parse(String(init.body));
      writes({name,patch});
      return {ok:true,json:async()=>({ok:true,sheet:patch})};
    }
    return {ok:true,json:async()=>({ok:true,sheets:people,playAsName:"江绣"})};
  });
  render(<CharacterSheetPanel sagaId="test" initialName="江绣" open items={[]} isPlayerView onClose={()=>{}} />);
  const search=await screen.findByLabelText("搜索角色");
  fireEvent.change(search,{target:{value:"东市 柳娘"}});
  fireEvent.keyDown(search,{key:"Enter"});
  expect(screen.getByRole("dialog")).toHaveAccessibleName("柳沅的角色卡");
  expect(screen.getByText("23岁",{selector:".zm-cs-v"})).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"编辑档案"}));
  fireEvent.click(screen.getByRole("checkbox",{name:"星标人物"}));
  fireEvent.change(screen.getByLabelText("关系备注"),{target:{value:"同行商贩"}});
  fireEvent.click(screen.getByRole("button",{name:"保存角色卡"}));
  await waitFor(()=>expect(writes).toHaveBeenCalledWith({name:"柳沅",patch:expect.objectContaining({marked:true,relationNote:"同行商贩"})}));
  fireEvent.change(search,{target:{value:""}});
  fireEvent.change(screen.getByLabelText("筛选人物"),{target:{value:"marked"}});
  expect(screen.getByText("1/3")).toBeInTheDocument();
});

it("他人装备按部位，行囊只露名字，概览和物品栏均不展示真实详情", () => {
  const other = {
    ...sheet,
    attire: {
      worn: {
        ...sheet.attire.worn,
        outer: { name: "烟雨披风", state: "worn" },
        top: { name: "遮住的短衫", state: "worn" },
        underwear: { name: "私衣", state: "worn" },
      },
    },
  };
  const { container } = render(
    <CharacterSheetView
      sheet={other}
      playerName="阿宁"
      grouped={{
        equipment: [
          second,
          {
            name: "铜匣",
            owner: "江绣",
            description: "底有夹层",
            source: "秘密商铺",
            quantity: 9,
            price: 983,
          },
        ],
        other: [{ owner: "江绣", name: "暗袋", hidden: true }],
      }}
    />,
  );
  for (const op of ["概览", "物品栏"]) {
    fireEvent.click(screen.getByRole("button", { name: new RegExp(op) }));
    if (op === "概览") {
      const gear = screen.getByLabelText("此刻穿戴");
      expect(gear).toHaveTextContent("寒泉剑");
      expect(gear).toHaveTextContent("烟雨披风");
      expect(gear).toHaveTextContent("遮住的短衫");
      expect(screen.queryByLabelText("随身行囊")).toBeNull();
    } else {
      expect(screen.queryByLabelText("此刻穿戴")).toBeNull();
      expect(screen.getByLabelText("随身行囊")).toHaveTextContent("铜匣");
      expect(screen.getByLabelText("随身行囊")).not.toHaveTextContent("寒泉剑");
    }
    expect(container.innerHTML).not.toMatch(
      /底有夹层|秘密商铺|暗袋|章铁匠|私衣|983|wf:2|攻击 [+]4|统一物品栏|工坊履历/,
    );
  }
});

it("名册卡展示已知金手指，宿主可以看档案和直接传音", () => {
  const onPick = vi.fn(), onChat = vi.fn();
  const host = { name: "江绣", linked: [{name: "流光", host: "江绣", kind: "器灵", phase: "心念相通", direct: true, owner: true}] };
  render(<CharacterSheetView sheet={host} grouped={{}} playerName="江绣" onPickPerson={onPick} onOpenChat={onChat} />);
  expect(screen.getByText("金手指")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "流光" }));
  expect(onPick).toHaveBeenCalledWith("流光");
  fireEvent.click(screen.getByRole("button", { name: "传音" }));
  expect(onChat).toHaveBeenCalledWith("流光");
});
