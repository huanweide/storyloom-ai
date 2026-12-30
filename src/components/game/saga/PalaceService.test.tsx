// @vitest-environment jsdom
import {afterEach,describe,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {createElement} from "react";
import {palaceCast} from "@/core/game/palace";
import {makeHousehold,royalSeats} from "@/core/game/royal-house";
import {visitView} from "@/core/game/town-visit";
import type {publicVisit} from "@/core/game/night-story-server";
import {PalaceService} from "./PalaceService";
vi.mock("./RoyalFigure",()=>({default:()=>null}));
const me="陆岑";
function room(agree=false,age=28,inside=false){
  const rows=royalSeats.map((s,i)=>({seat:s.id,name:"叶"+"一二三四五六七八九十甲乙丙丁戊己庚辛壬癸天地"[i],
    age:25,price:8,profile:"从前曾得公主照应。",goal:"想问西殿近况。",disposition:"open"}));
  const sheets:Record<string,any>={...palaceCast({},me),[me]:{name:me,age,gender:"男"}};
  Object.assign(sheets,makeHousehold(rows,sheets,me));
  const person=rows.find(r=>r.seat==="orchid")!.name;
  const maid=Object.keys(sheets).find(n=>sheets[n].maidRoom==="orchid")!;
  sheets[maid].relationState={axes:{fear:0,affection:72,trust:68,desire:30},persuaded:agree};
  const accord=agree?{name:maid,room:"teaNook",terms:"按约定随时叫停",choices:["kiss","tattoo","stage"],acts:["kiss"]}:null;
  const shift={day:2,person,maid,room:"orchid",phase:inside?"alone":"ready",practised:true,flirted:true,lookout:true,accord};
  const period=inside?3:1;
  const ext={clock:{day:2,period},townVisit:{day:2,period,venue:"palace",room:inside?"orchid":agree?"teaNook":"harem",
    palace:{holder:me,day:2,grants:inside?["orchid"]:[],service:{role:"false",shift}}}};
  const x=visitView(ext,me,sheets) as ReturnType<typeof publicVisit>;
  const act=vi.fn().mockResolvedValue(true);
  const talk=vi.fn();
  const props={x,act,busy:false,currency:"银两",talk};
  const wrap=render(createElement(PalaceService,props));
  return {wrap,act,maid,person,props,talk};
}
describe("私下约定和双人舞台",()=>{
  afterEach(cleanup);
  it("寝殿商量留宿只带入本人对话草稿，未发送不得结算",()=>{
    const {act,person,talk}=room(false,28,true);
    fireEvent.click(screen.getByRole("button",{name:/灯下私语/}));
    fireEvent.click(screen.getByRole("button",{name:/商量留宿/}));
    expect(talk).toHaveBeenCalledWith(person,expect.stringContaining(person+"，今夜"));
    expect(act).not.toHaveBeenCalled();
    expect(screen.queryByTestId("duet-open")).toBeNull();
  });
  it("只给当事人发出邀请，未答应不挂载双人演出",async()=>{
    const {act,maid}=room();
    fireEvent.click(screen.getByRole("button",{name:/备茶/}));
    expect(screen.queryByTestId("duet-controls")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:/商量调教/}));
    expect(screen.getByRole("button",{name:/问她的意思/})).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox",{name:"全身按摩"}));
    fireEvent.click(screen.getByRole("button",{name:/问她的意思/}));
    await waitFor(()=>expect(act).toHaveBeenCalledWith("palaceInvite",{target:maid,choices:["massage"]}));
  });
  it("读档后未重复结算，题字写给当前宫女，演出有独立入口，停止始终可用",async()=>{
    const {act,maid}=room(true);
    expect(screen.getByTestId("duet-open")).toBeEnabled();
    expect(screen.getByRole("combobox",{name:"选择双人演出"}).querySelectorAll("option")).toHaveLength(12);
    expect(screen.getByRole("button",{name:/吻到/})).toBeDisabled();
    expect(act).not.toHaveBeenCalled();
    const mark=screen.getByRole("button",{name:/题字/});
    expect(mark).toBeDisabled();
    fireEvent.change(screen.getByLabelText("墨痕"),{target:{value:"别来无恙"}});
    fireEvent.click(mark);
    await waitFor(()=>expect(act).toHaveBeenCalledWith("palacePractice",{target:maid,act:"tattoo",text:"别来无恙"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:/到此为止/})).toBeEnabled());
    fireEvent.click(screen.getByRole("button",{name:/到此为止/}));
    await waitFor(()=>expect(act).toHaveBeenLastCalledWith("palaceEnd",{}));
  });
  it("资格变化后仍可退出，不能重复打开演出",()=>{
    room(true,17);
    expect(screen.queryByTestId("duet-open")).toBeNull();
    expect(screen.queryByLabelText("墨痕")).toBeNull();
    expect(screen.getByRole("button",{name:/到此为止/})).toBeEnabled();
  });
});
