import { classifyAttireVisibility } from "./attire-tags";
import {castFor,rigUrls} from "./yunxi";
import type { SleepActorSlot } from "./sleep-scene";

type Layer = { slot:string; name:string; state:string; itemId?:string };


export function sleepIdentity(sheet: Record<string, any>, localId: string) {
  const id = [sheet.appearance3D?.id, sheet.characterId, sheet.family?.childId, sheet.streetId, sheet.id]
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

function resolveBedAppearance(input: SleepActorSlot) {
  const layers=Object.values(input.attire?.worn ?? {});
  const cast=castFor(input.name,input.gender,{characterId:input.characterId?.startsWith("sleep:")?undefined:input.characterId,
    recipeId:input.recipeId,hairColor:input.hairColor});
  return {...cast,characterId:cast.id,modelUrl:rigUrls[input.gender],
    layers, missing:layers.map(x=>x.itemId ?? x.name)};
}

export function sleepAppearance(actor: SleepActorSlot) {
  return resolveBedAppearance(actor);
}
