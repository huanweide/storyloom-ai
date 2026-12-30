import { classifyAttireVisibility } from "./attire-tags";
import type { SleepActorSlot } from "./sleep-scene";

type Layer = { slot:string; name:string; state:string; itemId?:string };
type Input = {characterId:string; gender:"female"|"male"; recipeId?:string; attire?:{worn:Record<string, Layer>}};

export function sleepIdentity(sheet: Record<string, any>, localId: string) {
  const id = [sheet.characterId, sheet.family?.childId, sheet.streetId, sheet.id]
    .find(v => typeof v === "string" && v.trim());
  const worn = sheet.attire?.worn;
  const layers: Layer[] = classifyAttireVisibility({worn}).visible
    .filter(x => /^(armor|outer|top|bottom|shoes|外袍|上衫|下裳)$/.test(x.slot)
      && ["worn","loose","half"].includes(x.state))
    .map(({slot,name,state}) => {
      const itemId = worn[slot]?.itemId;
      return { slot,name,state,...(typeof itemId === "string" && itemId ? {itemId} : {}) };
    });
  const coat=layers.find(x=>x.slot==="armor") ?? layers.find(x=>x.slot==="outer"||x.slot==="外袍");
  const visible=coat?layers.filter(x=>x===coat||x.slot==="shoes"):layers;
  const recipe = sheet.appearance3D?.recipeId ?? sheet.recipeId;
  return {characterId: id?.trim() || localId, recipeId:typeof recipe==="string" ? recipe : undefined,
    attire: worn ? {worn:Object.fromEntries(visible.map(x=>[x.slot,x]))} : undefined};
}

// 仅此函数在合并时替换为人物组的 resolveCharacterAppearance3D。
function resolveBedAppearance(input: Input) {
  const layers=Object.values(input.attire?.worn ?? {});
  return {characterId:input.characterId, gender:input.gender, recipeId:input.recipeId ?? "",
    modelUrl: input.gender==="female" ? "/dolls/doll-female-v3.glb" : "/dolls/doll-male.glb",
    layers, missing:layers.map(x=>x.itemId ?? x.name)};
}

export function sleepAppearance(actor: SleepActorSlot) {
  return resolveBedAppearance({characterId:actor.characterId ?? "sleep:local", gender:actor.gender,
    recipeId:actor.recipeId, attire:actor.attire});
}
