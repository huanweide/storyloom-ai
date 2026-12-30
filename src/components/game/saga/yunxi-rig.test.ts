import {it,expect,vi} from "vitest";
import {loadRig} from "./yunxi-rig";
import {rigUrls} from "@/core/game/yunxi";
import type {GLTFLoader} from "three/examples/jsm/loaders/GLTFLoader.js";
import type {TextureLoader} from "three";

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
