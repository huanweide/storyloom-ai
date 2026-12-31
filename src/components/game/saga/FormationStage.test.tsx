// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { FieldView } from "@/core/game/battle-formation";
import { FormationStage } from "./FormationStage";

afterEach(() => vi.unstubAllGlobals());

async function play(venue: FieldView["venue"] = "street", responding = false) {
  const field: FieldView = {
    id:"battle", sessionId:"session", revision:4, venue, place:"渡口", clock:"早", night:false,
    fighters:["沈青","陆云","燕五"].map((name,i) => ({
      name, id:"p" + i, hp:100, max:100, masked:false, side:i ? "right" : "left", portrait:"/portrait.webp",
    })),
    queue:responding ? ["p1","p0"] : ["p0","p1","p2"], me:"p0",
    ...(responding ? { pending:{actor:"p1",target:"p0",move:"直拳"} } : {}),
    spent:{}, skills:["穿云掌","凌波微步"], aliases:{}, bag:[], ground:[], rounds:[],
  };
  const sent: Record<string, string>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => {
    const cmd = JSON.parse(init.body);
    sent.push(cmd);
    return Response.json({field: cmd.kind === "read" ? field : {...field, revision:5, result:"收势"}});
  }));
  render(<FormationStage initial={field} sagaId="s" onClose={()=>{}}/>);
  await waitFor(() => expect(screen.getByRole("button",{name:"收起"})).toBeEnabled());
  const seat = (id:string) => document.querySelector<HTMLButtonElement>('[data-seat="' + id + '"]')!;
  return { sent, seat };
}

it.each(["street","arena","spar"] as const)("%s 选招后点第二人直接出招，连点只结算一次", async venue => {
  const {sent,seat} = await play(venue);
  fireEvent.click(screen.getByRole("button",{name:"穿云掌"}));
  expect(sent).toHaveLength(1);
  fireEvent.click(seat("p2"));
  fireEvent.click(seat("p2"));
  await waitFor(()=>expect(sent).toHaveLength(2));
  expect(sent[1]).toMatchObject({kind:"attack",skill:"穿云掌",target:"p2",revision:4});
  expect(sent[1].speech).toBeUndefined();
  expect(sent[1].note).toBeUndefined();
});

it("未选招只切换关注，明确选徒手后才打",async()=>{
  const {sent,seat} = await play();
  fireEvent.click(seat("p2"));
  expect(sent).toHaveLength(1);
  fireEvent.click(screen.getByRole("button",{name:"徒手"}));
  fireEvent.click(seat("p1"));
  await waitFor(()=>expect(sent[1]).toMatchObject({kind:"attack",target:"p1"}));
});

it("应对时只对来招者发起对轰",async()=>{
  const {sent,seat} = await play("street",true);
  fireEvent.click(screen.getByRole("button",{name:"穿云掌"}));
  fireEvent.click(seat("p2"));
  expect(sent).toHaveLength(1);
  fireEvent.click(seat("p1"));
  await waitFor(()=>expect(sent[1]).toMatchObject({kind:"respond",choice:"counter",skill:"穿云掌"}));
});
