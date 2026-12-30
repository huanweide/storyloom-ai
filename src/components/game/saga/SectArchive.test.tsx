// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { PlaybookPanel } from "./PlaybookPanel";
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
it("人在山门，纪事仍只查已知人名与职位，不能就地经营",async()=>{
 const name="问潮门";
 const api=vi.fn(async(url:string,init?:RequestInit)=>{
  if(init?.method==="POST")throw Error("档案不得发起动作");
  const data=url.includes("world/faction")?{
   factions:[{name,standing:"member",rank:"掌门",facts:[],deeds:[],memberCards:[{name:"沈明",title:"执事",role:"执事",alive:true}]}],
   orders:[{name,inside:true,base:"燕回渡",ranks:["门人","掌门"],knownPeople:[{name:"沈明",roleLabel:"执事"}],society:{here:true,inside:true,rules:["不得盗窃"],emblem:{mark:"潮",tone:"青",shape:"方"}}}]
  }:{};
  return Response.json({ok:true,...data});
 });
 vi.stubGlobal("fetch",api);
 const {container}=render(<PlaybookPanel sessionId="test"/>);
 fireEvent.click(screen.getByRole("tab",{name:"势力"}));
 const person=await screen.findByRole("button",{name:/沈明/});
 const card=container.querySelector<HTMLElement>('[data-faction="问潮门"]')!;
 expect(within(card).getAllByRole("button")).toEqual([person]);
 expect(container.querySelector(".pb-pane input, .pb-pane select, .pb-pane textarea")).toBeNull();
 expect(container.textContent).not.toMatch(/立新门|招人|闯山|出队|提议|造领|许愿|申请拜入|挂失|打听/);
 fireEvent.click(person);
 expect(card.textContent).toContain("执事");
 expect(api.mock.calls.filter(([url])=>url.includes("world/faction")).every(([url,opts])=>url.includes("scope=archive")&&!opts?.method)).toBe(true);
});
