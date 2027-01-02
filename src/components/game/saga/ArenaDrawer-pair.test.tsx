// @vitest-environment jsdom
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import {ArenaDrawer} from "./ArenaDrawer";

afterEach(()=>{cleanup();vi.unstubAllGlobals()});
it("擂台只提交选框里的人，安排失败不能开此前的观战局",async()=>{
  const card=(name:string)=>({name,tag:"本人",abilities:["暗藏招数"],equipment:[],title:"",avatarUrl:""});
  const view={ok:true,me:"阮白",fighters:[card("阮白")],opponents:[card("陆九爷"),card("叶锦书")],
    leftProfile:card("铁疤"),rightProfile:card("陆九爷"),wallet:{amount:0},leaderboard:[],
    arena:{id:"a",status:"ready",rounds:[],leftName:"铁疤",rightName:"陆九爷",playerSide:"none",rules:"spar"}};
  const post=vi.fn();
  vi.stubGlobal("fetch",vi.fn(async(_url:string,o?:RequestInit)=>{
    if(o?.method==="POST"){post(JSON.parse(String(o.body)));return Response.json({ok:false,error:"安排失败"})}
    return Response.json(view);
  }));
  render(<ArenaDrawer sessionId="s" onClose={()=>{}}/>);
  const who=await screen.findByLabelText("选择对手");
  expect(screen.queryByText(/暗藏招数/)).toBeNull();
  fireEvent.change(who,{target:{value:"叶锦书"}});
  fireEvent.click(screen.getByText("安排上台"));
  await waitFor(()=>expect(post).toHaveBeenCalledWith(expect.objectContaining({leftName:"阮白",rightName:"叶锦书"})));
  await screen.findByText("安排失败");
  expect((screen.getByText("开战") as HTMLButtonElement).disabled).toBe(true);
});
it("场边喊话与物件记录不累加交手合数，不标为命中",async()=>{
  const fighter=(name:string)=>({name,tag:"本人",abilities:[],equipment:[],avatarUrl:""});
  const view={ok:true,me:"阮白",fighters:[],opponents:[],leftProfile:fighter("阮白"),rightProfile:fighter("叶锦书"),wallet:{amount:0},leaderboard:[],
    arena:{id:"a",status:"finished",rounds:[
      {index:1,moves:[],narration:"阮白取用了茯苓饼。"},
      {index:2,moves:[{actor:"阮白",side:"left",move:"直拳",effect:"闪避",damage:0}],narration:"叶锦书闪开。"},
      {index:3,moves:[],narration:"双方罢手。"}
    ],leftName:"阮白",rightName:"叶锦书",playerSide:"left",rules:"spar"}};
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json(view)));
  render(<ArenaDrawer sessionId="s" onClose={()=>{}}/>);
  await screen.findByText("双方罢手。");
  expect(screen.queryAllByText("命中")).toHaveLength(0);
  expect(screen.getByText("第 1 合 · 闪避")).toBeTruthy();
  expect(screen.queryByText("第 3 合")).toBeNull();
});
