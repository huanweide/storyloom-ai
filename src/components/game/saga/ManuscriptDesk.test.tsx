// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { ManuscriptDesk } from "@/components/game/saga/ManuscriptDesk";
import { PalaceActions } from "./PalaceActions";
import { palaceCast } from "@/core/game/palace";
import { emptyJusticeState,openCase } from "@/core/game/justice";
import { visitAction,visitView } from "@/core/game/town-visit";
import {manuscriptAct,manuscriptView} from "@/core/game/manuscript";
const me = "张生", target = "青禾", other = "何七";
const sheets = { [me]: {}, [target]: {}, [other]: {} };
const text = "   柴门闻犬吠，\r\n\n风雪夜归人。 \n";
const poem = { op: "manuscriptWrite", kind: "诗", title: "冬夜", text };
const seed = { name: "木雕", owner: target, quantity: 1 };
const supplies=(owner:string)=>[{name:"砚台",owner,quantity:1},{name:"宣纸",owner,quantity:2}];
const write = (data: Record<string, unknown> = {}, before: unknown[] = [seed,...supplies(me)]) =>
  manuscriptAct(before, me, sheets, [], { ...poem, ...data }, 3).items;
describe("书案", () => {
  afterEach(cleanup);

  it("落笔失败保留草稿，合上再开仍可继续，成功后翻看正文", async () => {
    const act = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const props = { act, people: [target], busy: false, canWrite:true, book: { records: [],paper:2,inkstone:true } };
    const root = render(createElement(ManuscriptDesk, props));
    const open = () => fireEvent.click(screen.getByTestId("manuscript-desk"));
    open();
    const save = () => screen.getByRole("button", { name: "收入行囊" });
    expect(save()).toBeDisabled();
    const draft = "  小桥\n\n流水  ";
    fireEvent.change(screen.getByLabelText("正文"), { target: { value: draft } });
    expect(screen.getByText(/用纸一张，砚台留用 · 费 1 行动/)).toBeVisible();
    expect(screen.getByLabelText("题名").closest("form")).toBeNull();
    fireEvent.click(save());
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "合上书案" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    open();
    expect(screen.getByLabelText("正文")).toHaveValue(draft);
    fireEvent.click(save());
    await waitFor(() => expect(act).toHaveBeenCalledTimes(2));
    expect(act).toHaveBeenLastCalledWith("manuscriptWrite", expect.objectContaining({ text: draft, title: "" }));
    root.rerender(createElement(ManuscriptDesk, { ...props, book: manuscriptView(write({ text: draft }), me) }));
    await waitFor(() => expect(document.querySelector("pre")?.textContent).toBe(draft));
  });

  it("同一人在名单只出现一次，离开现场或正在提交不可赠，提交使用编号", async () => {
    const act = vi.fn().mockResolvedValue(false);
    const book = manuscriptView(write(), me);
    const props = { act, book, people: [target, target], busy: false };
    const root = render(createElement(ManuscriptDesk, props));
    fireEvent.click(screen.getByTestId("manuscript-desk"));
    expect(screen.getByText(/赠予费 1 行动/)).toBeVisible();
    expect(screen.queryByRole("button",{name:"落笔"})).toBeNull();
    expect(screen.getAllByRole("option", { name: target })).toHaveLength(1);
    const send = () => screen.getByRole("button", { name: "当面赠予" });
    fireEvent.change(screen.getByLabelText("收件人"), { target: { value: target } });
    root.rerender(createElement(ManuscriptDesk, { ...props, busy: true }));
    expect(send()).toBeDisabled();
    root.rerender(createElement(ManuscriptDesk, { ...props, people: [] }));
    expect(send()).toBeDisabled();
    root.rerender(createElement(ManuscriptDesk, props));
    fireEvent.change(screen.getByLabelText("收件人"), { target: { value: target } });
    fireEvent.click(send());
    await screen.findByRole("alert");
    expect(act).toHaveBeenCalledWith("manuscriptGive", { id: book.records[0].id, target });
  });
});


// 老档只保存通行底册，通行身份、制衣和差事一律经真实游历入口派生。
function courtScene(period=0,wanted=false,pass:Record<string,unknown>={},room=""){
  const justice=wanted?openCase(emptyJusticeState(),{crime:"theft",round:1,identityConfirmed:true}).state:emptyJusticeState();
  const ext={clock:{day:2,period,clockVersion:2 as const},justice,townVisit:{day:2,venue:"palace",room,palace:{day:2,holder:me,...pass}}};
  const cast={...palaceCast({},me),[me]:{age:28,gender:"男"}};
  return {ext,cast,view:visitView(ext,me,cast)};
}
describe("宫门现场",()=>{
  afterEach(cleanup);
  function scene(){
    const act=vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const x:any=courtScene(0,true).view;
    expect(x.palace.access.wanted).toBe(true);
    const props={act,x,busy:false,error:"",appeal:vi.fn()};
    const root=render(createElement(PalaceActions,props));
    return {root,props,act,x};
  }
  it("计策失败可改，收笔再开保留，成功后合上",async()=>{
    const {act}=scene();
    const open=()=>fireEvent.click(screen.getByRole("button",{name:/自拟过关/}));
    open();
    expect(screen.getByRole("dialog",{name:"自拟过关之策"})).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:"布计"}));
    fireEvent.change(screen.getByLabelText("我的计策"),{target:{value:"从北门走"}});
    fireEvent.click(screen.getByRole("button",{name:"收起"}));open();
    expect(screen.getByLabelText("我的计策")).toHaveValue("从北门走");
    fireEvent.click(screen.getByRole("button",{name:"布计过关"}));await waitFor(()=>expect(act).toHaveBeenCalledOnce());
    expect(screen.getByLabelText("我的计策")).toHaveValue("从北门走");
    fireEvent.click(screen.getByRole("button",{name:"布计过关"}));
    await waitFor(()=>expect(screen.queryByRole("dialog")).toBeNull());
    expect(act).toHaveBeenLastCalledWith("palaceTry",{approach:"scheme",plan:"从北门走",room:"court"});
  });
  it("六段时钟的下午仍可具名通报",()=>{
    const {ext,cast}=courtScene(3,false,{},"court");
    const {patch}=visitAction(ext,me,cast,{op:"palaceReport",text:"东市失火"},2,.5,[]);
    expect(patch.townVisit.palace.vouched).toBe(true);
  });
  it("夜间不能递话，通政司不收诗换通行",()=>{
    // 六段制时钟的夜间是第 5 段，3 对应下午。
    const {ext,cast,view}=courtScene(5,false,{},"court");
    const x:any=view;
    const props={act:vi.fn(),x,busy:false,error:"",appeal:vi.fn()};
    const root=render(createElement(PalaceActions,props));
    expect(x.palace.allowed).toEqual(["court","archive","training"]);
    expect(screen.queryByRole("button",{name:/署名递话/})).toBeNull();
    expect(()=>visitAction(ext,me,cast,{op:"palaceReport",text:"东市失火"},2,.5,[])).toThrow(/夜间不收门状/);
    props.x=courtScene(5,false,{},"archive").view;
    props.x.manuscripts={records:[]};
    props.x.manuscripts.records=[{mine:true,author:other,id:"gift",text:"别人赠的诗",title:"故人赠诗",kind:"诗"},{mine:true,author:me,id:"own",text,kind:"诗",title:"冬夜"}];
    root.rerender(createElement(PalaceActions,props));
    expect(screen.queryByRole("button",{name:/投文入苑|御前呈文|书案/})).toBeNull();
  });
});

it("先署名仍能补验御旨，现场收起骰点，检定详情仍能查到",()=>{
  const x:any=courtScene(0,false,{vouched:true,allowed:["court","archive"],edict:"奉旨入内",ruling:"内苑 · 游说受阻 11/19 · 骰3 担责+2"},"court").view;
  const root=render(createElement(PalaceActions,{act:vi.fn(),x,busy:false,appeal:vi.fn()}));
  expect(screen.queryByText(/11\/19/)).toBeNull();
  expect(screen.getByRole("button",{name:/奉旨入宫/})).toBeEnabled();
  expect(screen.queryByRole("button",{name:/署名递话/})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/查检定/}));
  expect(screen.getByText(/11\/19/)).toBeInTheDocument();
  root.unmount();
});
