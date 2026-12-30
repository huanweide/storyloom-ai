import {it,expect,vi} from "vitest";
import {pinkLayersFromAttire} from "@/core/game/pink-layers";
import {maleWardrobeLayers,loadRig} from "./yunxi-rig";
import {rigUrls} from "@/core/game/yunxi";
import type {GLTFLoader} from "three/examples/jsm/loaders/GLTFLoader.js";
import type {TextureLoader} from "three";

it("男装按实穿显示长裤、平角裤或下体，穿回任一层即遮住",()=>{
  const pants={name:"长裤",state:"worn"};
  const shorts={name:"平角裤",state:"worn"};
  const display=(bottom?:typeof pants,underwear?:typeof shorts)=>
    maleWardrobeLayers(pinkLayersFromAttire({worn:{top:{name:"猎装"},bottom,underwear}}));
  expect(display(pants,shorts)).toBe("trousers");
  expect(display(undefined,shorts)).toBe("boxers");
  expect(display()).toBe("bare");
  expect(display(pants)).toBe("trousers");
  expect(display(undefined,{...shorts,state:"off"})).toBe("bare");
  expect(maleWardrobeLayers(pinkLayersFromAttire(null))).toBe("trousers");
});

for(const gender of ["female","male"] as const){
  it(gender+" 优先完整骨架，资源失效才回退",async()=>{
    const loadAsync=vi.fn(async (url:string)=>({url}));
    const loader={loadAsync} as unknown as GLTFLoader;
    const textures={loadAsync:async()=>null} as unknown as TextureLoader;
    expect((await loadRig(loader,textures,gender)).url).toBe(rigUrls[gender]);
    expect(loadAsync).toHaveBeenCalledTimes(1);
    loadAsync.mockRejectedValueOnce(new Error("missing"));
    const warn=vi.spyOn(console,"warn").mockImplementation(()=>{});
    try{
      await loadRig(loader,textures,gender);
      expect(loadAsync.mock.calls[2][0]).toContain(gender==="male"?"doll-male.glb":"doll-female-v3.glb");
    }finally{warn.mockRestore()}
  });
}
