// @vitest-environment jsdom
import { createElement } from "react";
import {afterEach,expect,it,vi} from "vitest";
import {render,screen,fireEvent} from "@testing-library/react";
import {WorldWish} from "./WorldWish";

afterEach(()=>vi.unstubAllGlobals());
it("许愿只显示回音，正文和附件合并一次发送",async()=>{
  const send=vi.fn().mockResolvedValue({ok:true,json:async()=>({ok:true,people:["不该回显"]})});
  vi.stubGlobal("fetch",send);
  render(createElement(WorldWish,{sessionId:"chapter",sagaId:"book"}));
  fireEvent.click(screen.getByText("许愿"));
  fireEvent.change(screen.getByRole("textbox"),{target:{value:"愿明月常在"}});
  fireEvent.change(screen.getByLabelText("附上卡片"),{target:{files:[{size:88,text:async()=>"角色资料"}]}});
  fireEvent.click(screen.getByText("寄愿"));
  expect((await screen.findByRole("status")).textContent).toBe("你的愿望，上天已经知晓，会按照节奏进行还愿。");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByText("不该回显")).toBeNull();
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({sessionId:"chapter",sagaId:"book",action:"entrust",text:"愿明月常在",files:["角色资料"]});
});
