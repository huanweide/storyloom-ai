// @vitest-environment jsdom
import {afterEach,it,expect,vi} from "vitest";
import {cleanup,render,fireEvent,waitFor} from "@testing-library/react";
import {ChatCenter} from "./ChatCenter";
import {notifyLedgerChanged,onLedgerChanged} from "@/core/game/ledger-bus";
vi.mock("./game-audio",()=>({gameAudio:{playSfx:vi.fn()}}));
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
it("当面已有新话，传音不关窗也能接上；传音保存才通知另一边",async()=>{
  let msg="茶凉了。";
  vi.stubGlobal("fetch",vi.fn(async(url:string)=>{
    if(url==="/api/game/world/chat")return new Response('data: {"type":"done","persisted":true}\n\n');
    return {json:async()=>({ok:true,me:"阿飞",known:["徐凤年"],
      sessions:[{id:"t",title:"徐凤年",partner:"徐凤年",lastText:"旧话",unread:0}],
      detail:[{id:"t",with:"徐凤年",kind:"dm",members:["阿飞","徐凤年"],messages:[{id:"m",by:"npc",from:"徐凤年",text:msg}]}]})};
  }));
  const chat=render(<ChatCenter sessionId="s" sagaId="g" open initialWith="徐凤年" onClose={vi.fn()}/>);
  await chat.findByText("茶凉了。");
  const input=chat.getByPlaceholderText("对徐凤年说……");
  fireEvent.change(input,{target:{value:"我去拿。"}});
  msg="再添一点热水。";
  notifyLedgerChanged("interact");
  await chat.findByText("再添一点热水。");
  expect(input).toHaveValue("我去拿。");
  const fn=vi.fn();const off=onLedgerChanged(fn);
  try {
    fireEvent.click(chat.getByRole("button",{name:"发送"}));
    await waitFor(()=>expect(fn).toHaveBeenCalledWith({source:"chat",name:"徐凤年"}));
  }finally{off()}
});
