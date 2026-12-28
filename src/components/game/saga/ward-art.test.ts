import {it, expect} from "vitest";
import {existsSync} from "node:fs";
import {wardArt,wardImage} from "./ward-art";
import {listDistrictBuildings} from "@/core/game/district";

it("坊市每座开放建筑、每家店铺都有昼夜插图和徽章",()=>{
  const shops = ["shop","tea","sword","merchant","cloth","erotic","black","slave"];
  const venues = listDistrictBuildings().filter(x=>x.status==="open").map(x=>x.id);
  for (const id of [...venues,...shops]) {
    expect(wardArt[id],id).toBeDefined();
    expect(wardImage(id,"day")).not.toBe(wardImage(id,"night"));
    for(const key of ["day","night","badge"] as const) {
      expect(existsSync("public"+wardImage(id,key)),id+key).toBe(true);
    }
  }
});
