// @vitest-environment jsdom
import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import {useReleaseGrace} from "./ArtImpact";

afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals()});
it.each([[80,1,1],[121,1,0],[80,2,0]])("滑出 %i 毫秒，版本 %i，实际发送 %i 次",(ms,revision,count)=>{
  const fire=vi.fn();
  function Test({rev}:{rev:number}) {
    const grace=useReleaseGrace(rev);
    return <button {...grace(fire)}>格挡</button>;
  }
  class Pointer extends MouseEvent {
    pointerId=3;
    isPrimary=true;
  }
  vi.stubGlobal("PointerEvent",Pointer);
  const {rerender}=render(<Test rev={1}/>);
  const button=screen.getByRole("button");
  let now=300;
  vi.spyOn(performance,"now").mockImplementation(()=>now);
  fireEvent.pointerDown(button,{button:0});
  fireEvent.pointerMove(button,{clientX:12,clientY:0});
  now+=ms;
  rerender(<Test rev={revision}/>);
  fireEvent.pointerUp(button,{clientX:12,clientY:0});
  fireEvent.click(button,{detail:1});
  expect(fire).toHaveBeenCalledTimes(count);
});
