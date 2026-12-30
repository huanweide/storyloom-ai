import { formatCalendarDay } from "@/core/game/world-clock";
import type { WorkshopView } from "@/core/game/workshop";
import styles from "./bench.module.css";

type Props={
  study:WorkshopView["innovation"];
  amount:number;
  money:(value:number)=>string;
  stamp:(id:string)=>string;
  buy:(id:string)=>void;
  locked:boolean;
  ask:(message:string)=>void;
};

/** 这里只读铺里公开的手记和实物，秘方、私单均不从玩家的图样簿中拼取。 */
export function ArtisanResearch({study,locked,ask,buy,stamp,amount,money}:Props){
  const questions=<div className={styles.actions}>
    <button type="button" disabled={locked} onClick={()=>ask("师傅，铺中最近出了什么新作？能讲讲它的用处吗？")}>问师傅新作</button>
    <button type="button" disabled={locked} onClick={()=>ask("师傅，近来谁给了你灵感？眼下琢磨到哪一步了？")}>请教灵感</button>
    <small>直接在正文开口，保留委托草稿。</small>
  </div>;
  if(!study)return <><p>本铺还未公开研制手记。</p>{questions}</>;
  const {maker,knowledge,skill,stage,need,client,insight,progress,goal,news,works,shelf}=study;
  return <>
    <section className={styles.journal} aria-label="匠人手记">
      <div className={styles.row}>
        <h3>{maker}的手记</h3>
        <small>学识 {knowledge}　手艺 {skill}</small>
      </div>
      {(need||client)&&<p><b>{client||"坊间"}所求</b>　{need}</p>}
      {!!insight&&<p><b>巧思</b>　{insight}</p>}
      <div className={styles.advance}>
        <b>{stage}</b>
        {goal>0&&<>
          <progress aria-label="研制进度" value={progress} max={goal}/>
          <span>{progress} / {goal}</span>
        </>}
      </div>
      {!!news&&<p className={styles.dispatch}>{news}</p>}
      {questions}
    </section>
    <section className={styles.counter} aria-label="在售新作">
      <h3>在售新作</h3>
      {!shelf.length&&<p>架上暂时没有新作。</p>}
      {shelf.map(item=>{
        const shortage=item.price-amount;
        return <article key={item.id} className={styles.row}>
          <div>
            <b>{item.name} <small>{stamp(item.id)}</small></b>
            <small>{item.purpose}</small>
          </div>
          <div>
            <button type="button" className={styles.primary} disabled={locked||shortage>0}
              aria-label={"买下"+item.name+" · "+stamp(item.id)+" · "+money(item.price)}
              onClick={()=>buy(item.id)}>买下 · {money(item.price)}</button>
            {shortage>0&&<small>还差 {money(shortage)}</small>}
          </div>
        </article>;
      })}
    </section>
    {!!works.length&&<section className={styles.collection} aria-label="往日新作">
      <h3>往日新作</h3>
      {[...works].reverse().map(work=><div key={work.id}>
        <span>{formatCalendarDay(work.day)}</span>
        <div><b>{work.name}</b><small>{work.purpose}</small></div>
        <span>售出 {work.sold} 件</span>
      </div>)}
    </section>}
  </>;
}
