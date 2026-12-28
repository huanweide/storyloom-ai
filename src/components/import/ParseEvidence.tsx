import type {ParsedBundle} from "@/core/parsing/unified";

/** 展示规则命中的原句，不把机器推断伪装成原文。 */
export function ParseEvidence({bundle}:{bundle:ParsedBundle}) {
  const {meta,evidence}=bundle;
  const rows=Object.entries(evidence??{});
  return <details className="my-2 rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] px-3 py-2 text-xs text-[var(--nv-text-primary)]">
    <summary className="cursor-pointer font-medium leading-6">
      原文核对 · {rows.length} 处　{meta.clipped?"抽样":"解析"} {meta.sampled??meta.chapters} / {meta.chapters} 章段
    </summary>
    <p className="mb-2 leading-5 text-[var(--nv-text-secondary)]">
      {meta.clipped?"长文按原顺序分散抽取，未命中的内容仍可能存在。":"显示人物和设定在材料中的命中片段。"}
      章段序号按每批材料分别计算。
    </p>
    <div className="max-h-64 space-y-2 overflow-y-auto">
      {rows.map(([key,row])=><div key={key} className="border-l-2 border-[var(--nv-primary)] pl-3 leading-5 [overflow-wrap:anywhere]">
        <strong>{key.slice(key.indexOf(":")+1)}</strong> · {row.title}
        <p className="whitespace-pre-wrap text-[var(--nv-text-secondary)]">{row.quote}</p>
      </div>)}
      {!rows.length&&<p>没有可直接定位的原文，请手动核对。</p>}
    </div>
  </details>;
}
