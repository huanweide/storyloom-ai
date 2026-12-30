// @vitest-environment jsdom
import {it,expect,vi,afterEach} from "vitest";
import {render,screen,fireEvent} from "@testing-library/react";
import {BarterDesk} from "./BarterDesk";
import {TidingsDesk} from "./TidingsDesk";
afterEach(()=>vi.unstubAllGlobals());
for(const mode of ["交易","打听"]) it(mode+"只找选中的人，不默认落到首位或重名人身上",async()=>{
 const seen=vi.fn(async (_url:unknown,_opts?:RequestInit)=>Response.json({ok:true,view:{rev:"v1",place:"集市",currency:"文",balance:30,notes:[],goods:[],people:["甲","乙","林","林"].map((name,i)=>({key:"p"+i,id:"p"+i,name,role:"商人",sells:[{key:"i"+i,name:"玉佩"+i,price:2}],buys:[],gifts:[],offers:[],bids:[]}))}}));
 vi.stubGlobal("fetch",seen);
 const entry=(name:string)=>mode==="交易"?<BarterDesk sessionId="s" spot="town" peer={name}/>:<TidingsDesk sessionId="s" peer={name}/>;
 const {rerender}=render(entry("乙"));
 if(mode==="交易"){expect(await screen.findByText("玉佩1")).toBeVisible();expect(screen.queryByText("玉佩0")).toBeNull();}
 else{
  fireEvent.change(await screen.findByLabelText("要说的话"),{target:{value:"青石渡"}});fireEvent.click(screen.getByText("问一句"));
  expect(JSON.parse(seen.mock.calls.at(-1)?.[1]?.body as string).person).toBe("p1");
 }
 rerender(entry("林"));expect(await screen.findByText(/认不准|同名/)).toBeVisible();
 rerender(entry("离场者"));expect(await screen.findByText(/不在此处|不在这里|未在场/)).toBeVisible();
});
