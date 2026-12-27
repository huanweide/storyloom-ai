"use client";

/**
 * 同人小说 · 独立功能入口（2026-12-02 用户令）
 *
 * 定位：这不是「诡秘之主专用页」——诡秘之主只是内置的**示例预设**。
 * 页面结构按用户要的顺序：
 *   ① 选原作（示例预设 / 导入自己的原作）
 *   ② 左栏导入与解析，右栏填自己的同人需求
 *   ③ 完成后选进入方式：小说模式（写作台）/ 游戏模式（第一视角扮演）
 *
 * 装配与建本全在 src/lib/fanfic/（cards / create-novel / start-game），
 * 页面只收集与展示——判据不进 UI，才能被单测钉住。
 */
import { Sources } from "./Sources";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { Switch } from "@/components/ui/switch";
import { toastError, toastInfo } from "@/components/ui/toast";
import { assembleFanficCards, type ImportedCharacter, type ImportedLore } from "@/lib/fanfic/cards";
import { buildFanficConfig, createFanficNovel } from "@/lib/fanfic/create-novel";
import { startFanficGame } from "@/lib/fanfic/start-game";
import { mergeBundles, type ParsedBundle } from "@/core/parsing/unified";
import { ParseEvidence } from "@/components/import/ParseEvidence";
import { INGEST_ACCEPT_ATTR } from "@/core/parsing/file-ingest";
import { uploadFilesToIngest } from "@/lib/parsing/upload-files";
import {
  buildFanficAdopted,
  FANFIC_ALL_CAST,
  FANFIC_DEFAULT_OPENING,
  FANFIC_IMPORT_HINT,
  FANFIC_PLAYER_HINT,
  FANFIC_PRESENT_CAST,
  FANFIC_PRESET_STATS,
} from "@/core/game/fanfic-preset";

/** 数量与名单从预设实算，不写死——旧页面写「11 张世界卡」实际只有 10 张 */
const PRESET_CAST = FANFIC_PRESENT_CAST;

const ROLE_LABEL: Record<string, string> = {
  protagonist: "主角",
  antagonist: "反派",
  supporting: "配角",
  mentor: "师长",
  love_interest: "感情线",
  catalyst: "搅局者",
  comic_relief: "调剂",
  background: "背景",
};

/** 增量入列：同名不重复，先来的（主体设定）优先 */
function mergeBy<T>(a: T[], b: T[], key: (x: T) => string): T[] {
  const seen = new Set(a.map(key));
  return [...a, ...b.filter((x) => {
    const k = key(x);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  })];
}

export default function FanficPage() {
  const router = useRouter();

  // 原作来源：左侧一改就实时解析（防抖 900ms），结果统一来自一个大界面包
  const [presetOn, setPresetOn] = useState(false);
  const [active,setActive]=useState(false);
  const [pendingSource,setPendingSource]=useState(false);
  const [rawText, setRawText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parseMsg, setParseMsg] = useState("");
  const [chars, setChars] = useState<ImportedCharacter[]>([]);
  const [lore, setLore] = useState<ImportedLore[]>([]);
  const [bundle, setBundle] = useState<ParsedBundle | null>(null);
  const [addText, setAddText] = useState("");
  const [importingFiles, setImportingFiles] = useState(false);
  const [importFilesHint, setImportFilesHint] = useState("");
  const [highlightImport, setHighlightImport] = useState(false);
  const fileInputId = useId();
  const folderInputId = useId();
  const importRef = useRef<HTMLDivElement>(null);
  const parseVersion = useRef(0);
  const skipNextAutoParseRef = useRef(false);
  // 开局节点存在 ref 里，避免改一个字就把实时解析的回调换掉、反复触发解析
  const openingRef = useRef("");

  // 同人需求
  const [titleTouched, setTitleTouched] = useState(false);
  const [titleInput, setTitleInput] = useState("");
  const [playAs, setPlayAs] = useState("");
  const [landingPlace, setLandingPlace] = useState("");
  const [openingNode, setOpeningNode] = useState("");
  const [direction, setDirection] = useState("");
  const [customs, setCustoms] = useState<Array<{ name: string; description: string }>>([]);
  const [confirmedCast, setConfirmedCast] = useState<string[]>([]);

  useEffect(() => {
    openingRef.current = [landingPlace.trim(), openingNode.trim(), presetOn ? FANFIC_DEFAULT_OPENING : ""]
      .filter(Boolean)
      .join(" · ");
  }, [landingPlace, openingNode,presetOn]);

  const [entering, setEntering] = useState<"novel" | "game" | null>(null);

  // 没手动改过标题时，跟着预设走（示例是《诡秘之主》，关掉就是自己的同人）
  const title = titleTouched ? titleInput : presetOn ? "诡秘之主 · 同人" : "我的同人";

  // 预设开关同时管「扮演谁」的默认值：关掉示例就不该还占着示例主角
  const togglePreset = useCallback((next: boolean) => {
    setPresetOn(next);
    setPlayAs((prev) => {
      if (!next && prev === PRESET_CAST[0]) return "";
      if (next && !prev.trim()) return PRESET_CAST[0];
      return prev;
    });
  }, []);

  const applyParsedBundle = useCallback((next: ParsedBundle, merge: boolean) => {
    if(!merge){setActive(false);setPendingSource(false)}
    setBundle((prev) => (merge && prev ? mergeBundles(prev, next) : next));

    const nextChars: ImportedCharacter[] = next.characters.map((c) => {
      const r = next.reveal?.[`char:${c.name}`];
      return {
        name: c.name,
        aliases:c.aliases,
        role: c.role,
        background: c.background,
        // 后期人物即使 role=protagonist 也不给开场在场——渐进式剧情的第一道闸
        present: c.role === "protagonist" && r?.knownAtStart !== false,
        reveal: r,
        selected: true,
      };
    });
    const nextLore: ImportedLore[] = next.loreEntries.map((l) => ({
      title: l.title,
      category: l.category,
      keys: l.keys,
      content: l.content,
      reveal: next.reveal?.[`lore:${l.title}`],
      selected: true,
    }));
    setChars((prev) => (merge ? mergeBy(prev, nextChars, (c) => c.name) : nextChars));
    setLore((prev) => (merge ? mergeBy(prev, nextLore, (l) => l.title) : nextLore));
    setParseMsg(
      `${next.meta.source==="chapter-memory"?"已复用拆书记忆（缺 "+(next.meta.missing?.length||0)+" 节）":"已解析"}：角色 ${next.characters.length} · 世界卡 ${next.loreEntries.length} · ` +
        `地图 ${next.geoChain ? "1 组" : "0"} · 时间线 ${next.timeline.length} · 故事线 ${next.storylines.length}` +
        `（${(next.meta.elapsedMs / 1000).toFixed(1)}s）`,
    );
    if (merge) toastInfo(`新设定已并入：新增 ${nextChars.length} 位角色、${nextLore.length} 条设定`);
  }, []);

  /**
   * 大一统解析：规则层零 LLM，切一章也能跑完。
   * merge=false 覆盖（正文改动后重算）；merge=true 用于「解析新加入设定」追加。
   */
  const runParse = useCallback(async (text: string, merge: boolean) => {
    const src = text.trim();
    if (src.length < 12) return;
    const requestId = ++parseVersion.current;
    setParsing(true);
    setParseMsg("正在解析人物、世界卡、地图与时间线…");
    try {
      const res = await fetch("/api/parsing/unified", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: src, openingText: openingRef.current }),
      });
      const data = await res.json().catch(() => ({}));
      if (requestId !== parseVersion.current) return;
      if (!res.ok || !data?.ok || !data.bundle) {
        setParseMsg(data?.error || "解析失败，请重试");
        toastError(data?.error || `解析失败（HTTP ${res.status}）`);
        return;
      }
      applyParsedBundle(data.bundle as ParsedBundle, merge);
    } catch (err) {
      if (requestId !== parseVersion.current) return;
      setParseMsg("解析中断，请重试");
      toastError(err instanceof Error ? err.message : "解析中断");
    } finally {
      if (requestId === parseVersion.current) setParsing(false);
    }
  }, [applyParsedBundle]);

  // 左侧一改就解析：防抖 900ms，输入停稳才跑；清空则把结果一起清掉。
  useEffect(() => {
    if (skipNextAutoParseRef.current) {
      skipNextAutoParseRef.current = false;
      return;
    }
    const text = rawText.trim();
    if (text.length < 30) {
      setBundle(null);
      setChars([]);
      setLore([]);
      setParseMsg("");
      return;
    }
    const version = parseVersion.current;
    const timer = window.setTimeout(() => {
      if (version === parseVersion.current) void runParse(text, false);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [rawText, runParse]);

  /** 唯一的「加设定」入口：任意文本丢进来，解析后按三卡/地图/时间线自动归位 */
  const parseAdded = useCallback(async () => {
    const text = addText.trim();
    if (text.length < 12) {
      toastError("写一句设定或人设再解析——太短认不出东西");
      return;
    }
    skipNextAutoParseRef.current = true;
    setRawText((prev) => `${prev.trim()}\n\n${text}`.trim());
    await runParse(text, true);
    setAddText("");
  }, [addText, runParse]);

  /**
   * 选文件 / 选文件夹统一走共享后端 /api/parsing/files（与探讨模式同一个后端）。
   * 彻底修复旧版 file.text() 乱码、仅限 .txt、未重置 input、hidden input 偶发点击无效等问题。
   */
  const onPickFiles = useCallback(async (fileList: File[] | FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const requestId = ++parseVersion.current;
    setImportingFiles(true);
    setParsing(true);
    setParseMsg("正在读取文件并解析人物、世界卡、地图与时间线…");
    try {
      const data = await uploadFilesToIngest(fileList, {
        mode: "parse",
        openingText: openingRef.current,
      });
      if (requestId !== parseVersion.current) return;
      skipNextAutoParseRef.current = true;
      setRawText(data.combinedText);
      const summary =
        `已导入 ${data.files.length} 个文件（${data.totalChars.toLocaleString()} 字）` +
        (data.skipped.length ? ` · 跳过 ${data.skipped.length} 个` : "");
      setImportFilesHint(summary);
      if (data.bundle) {
        applyParsedBundle(data.bundle, false);
      } else {
        setParseMsg(summary);
      }
      if (data.warnings[0]) toastInfo(data.warnings[0]);
      else toastInfo(summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "导入文件失败";
      toastError(msg);
      setParseMsg(msg);
    } finally {
      setImportingFiles(false);
      if (requestId === parseVersion.current) setParsing(false);
    }
  }, [applyParsedBundle]);

  // 扮演角色卡：预设角色 + 本次解析出的角色，都能直接点选看提示词
  const castCandidates = [...new Set([...(presetOn ? FANFIC_ALL_CAST : []), ...chars.filter((c) => c.selected !== false).map((c) => c.name)])];
  const isKnownCast = (name: string) => castCandidates.some((n) => n === name || n.includes(name.trim()) || name.includes(n));
  const promptOf = (name: string): string => {
    const fromParse = chars.find((c) => c.name === name)?.background;
    if (fromParse) return fromParse;
    return buildFanficAdopted().find((c) => c.title === name)?.content ?? "";
  };

  // 剧情三点：落地点 + 开始剧情点拼成开场依据；剧情思路另走 direction
  const opening = [landingPlace.trim(), openingNode.trim()].filter(Boolean).join(" · ");

  const cards = () =>
    assembleFanficCards({
      presetOn,
      openingNode: opening,
      playAs,
      customRoles: customs,
      importedCharacters: chars,
      importedLore: lore,
      bundle: bundle ?? undefined,
    });

  const guardEmpty = useCallback((): boolean => {
    if(pendingSource||parsing||importingFiles){toastError(pendingSource?"所选原作或章节已改变，请先载入新设定或保留当前卡片":"正在解析，请稍候");return false}
    const hasImported =
      chars.filter((c) => c.selected !== false).length > 0 || lore.filter((l) => l.selected !== false).length > 0;
    if (!presetOn && !hasImported) {
      toastError("先开一个原作预设，或导入原作设定——空世界进去没有意义");
      return false;
    }
    if (!playAs.trim() && customs.filter((c) => c.name.trim()).length === 0) {
      toastError("先填「你想扮演谁」，或加一个自创角色");
      return false;
    }
    return true;
  }, [pendingSource,parsing,importingFiles,presetOn, chars, lore, playAs, customs]);

  const enterNovel = useCallback(async () => {
    if (entering || !guardEmpty()) return;
    setEntering("novel");
    try {
      const config = buildFanficConfig({ title, playAs, direction, presetOn, customRoles: customs });
      const r = await createFanficNovel({ config, cards: cards(), openingNode: opening || (presetOn ? FANFIC_DEFAULT_OPENING : "依照所选人物和世界设定展开"), direction });
      if (!r.ok && !r.projectId) {
        toastError(r.error || "建项目失败");
        return;
      }
      if (!r.ok) toastError(`${r.error || "角色/世界书写入失败"}——项目已建好，可进写作台手动补`);
      router.push(`/workspace/${r.projectId}`);
    } finally {
      setEntering(null);
    }
  }, [entering, guardEmpty, title, playAs, direction, presetOn, customs, openingNode, landingPlace, bundle, router]);

  const enterGame = useCallback(async () => {
    if (entering || !guardEmpty()) return;
    setEntering("game");
    try {
      const r = await startFanficGame({
        presetOn,
        openingNode: [opening,direction.trim()].filter(Boolean).join("\n"),
        bundle: bundle ?? undefined,
        geoChain: bundle?.geoChain,
        playAs,
        title,
        customRoles: customs,
        importedCharacters: chars,
        importedLore: lore,
      });
      if (!r.ok || !r.sagaId) {
        toastError(r.error || "开演失败");
        return;
      }
      toastInfo("同人世界已立好，正在进入…");
      router.push(`/gamesaga/${r.sagaId}?fresh=1`);
    } finally {
      setEntering(null);
    }
  }, [entering, guardEmpty, presetOn, direction, opening, bundle, playAs, title, customs, chars, lore, router]);

  const selectedChars = chars.filter((c) => c.selected !== false).length;
  const selectedLore = lore.filter((l) => l.selected !== false).length;

  return (
    <div className="fan-studio relative min-h-screen">
      {/* 顶部氛围：极淡主题色渐隐，不抢内容 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-gradient-to-b from-[var(--nv-accent)]/10 via-[var(--nv-accent)]/[0.03] to-transparent"
      />

      <div className="relative mx-auto w-full max-w-[1380px] px-4 pb-10 pt-7 sm:px-6">
        {/* ── HERO ─────────────────────────────────── */}
        <header className="loom-fan-hero mb-7 flex flex-col-reverse items-start gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 max-w-xl">
            <div className="mb-3 flex items-center gap-1.5 text-[11px] text-[var(--nv-text-muted)]">
              <Link href="/" className="hover:text-[var(--nv-text-secondary)]">首页</Link>
              <span className="opacity-50">/</span>
              <span className="text-[var(--nv-text-tertiary)]">同人小说</span>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nv-accent)]/40 bg-[var(--nv-accent-soft)] px-2.5 py-1 text-[10.5px] tracking-[0.14em] text-[var(--nv-accent)]">
              <Icon name="sparkles" size={11} /> 原作世界
            </span>
            <h1 className="mt-3 text-[28px] font-semibold leading-tight tracking-wide text-[var(--nv-text-primary)] sm:text-[42px]">
              同人小说
            </h1>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--nv-text-secondary)]">
              选择原作或导入设定。写下新角色的经历，或亲自扮演这个角色。
            </p>
          </div>
        </header>
        <Sources raw={rawText} disabled={!!entering||parsing} active={active} dirty={()=>{if(active)setPendingSource(true);setActive(false)}}
          upload={()=>{importRef.current?.scrollIntoView({behavior:"smooth"});setHighlightImport(true);window.setTimeout(()=>setHighlightImport(false),1600)}}
          begin={game=>void(game?enterGame():enterNovel())}
          apply={(book,mode,pack)=>{
            parseVersion.current++;skipNextAutoParseRef.current=!!rawText;setRawText("");setImportFilesHint("");
            setPresetOn(false);setBundle(null);setChars(pack.chars);setLore(pack.lore);
            setPlayAs(pack.hero);setOpeningNode(pack.opening);setLandingPlace("");setConfirmedCast([]);
            setTitleInput(book+" · "+mode);setTitleTouched(true);setActive(true);setPendingSource(false);
            setParseMsg("已载入 "+book+" · "+mode+"，可在下方调整。");
          }}/>
        {pendingSource&&<div role="status" className="mb-4 rounded-lg bg-amber-50 p-4 text-amber-950">新选择尚未载入，下方仍是原来的卡片。<button className="ml-3 underline" onClick={()=>setPendingSource(false)}>保留当前卡片</button></div>}
        {/* ── ② 两栏：原作素材 / 同人需求 ─────────────── */}
        <div className="grid gap-4 lg:grid-cols-2">
          {/* 左：原作素材 */}
          <section ref={importRef} className="rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] p-4">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-[13px] font-medium tracking-wide text-[var(--nv-text-primary)]"><span className="h-3 w-[2px] rounded-full bg-[var(--nv-accent)]/70" />原作素材</h2>
              <span className="text-[11px] text-[var(--nv-text-muted)]">人设 + 世界卡</span>
            </div>

            <div className="rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-3 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12.5px] text-[var(--nv-text-primary)]">《诡秘之主》示例预设</div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--nv-text-tertiary)]">
                    {FANFIC_PRESET_STATS.characters} 位角色（开局性格与位置）、{FANFIC_PRESET_STATS.world} 张世界卡、{FANFIC_PRESET_STATS.threads} 条时间线脉络、序列体系与蝴蝶效应法则。
                  </p>
                </div>
                <Switch id="fanfic-preset" size="sm" checked={presetOn} onCheckedChange={togglePreset} className="shrink-0" />
              </div>
              {presetOn && (
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  {PRESET_CAST.map((n) => (
                    <span key={n} className="rounded-md bg-[var(--nv-surface-3)] px-2 py-0.5 text-[10.5px] text-[var(--nv-text-tertiary)]">
                      {n}
                    </span>
                  ))}
                  <span className="px-1 text-[10.5px] text-[var(--nv-text-muted)]">开场在场，其余在世界书</span>
                </div>
              )}
            </div>

            <div
              className={`mt-3 rounded-lg border border-dashed px-3 py-2.5 transition-all ${
                highlightImport
                  ? "border-[var(--nv-accent)] bg-[var(--nv-accent)]/5 ring-2 ring-[var(--nv-accent)]/25"
                  : "border-[var(--nv-border-3)]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[12.5px] text-[var(--nv-text-primary)]">导入原作小说 / 设定</div>
                <div className="flex items-center gap-1.5">
                  <label
                    htmlFor={fileInputId}
                    className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] px-2 py-1 text-[10.5px] text-[var(--nv-text-secondary)] transition-colors hover:border-[var(--nv-accent)]/50 hover:text-[var(--nv-text-primary)]"
                  >
                    <Icon name={importingFiles ? "loader" : "upload"} size={11} className={importingFiles ? "animate-spin" : ""} />
                    {importingFiles ? "读取中…" : "选文件"}
                  </label>
                  <input
                    id={fileInputId}
                    type="file"
                    multiple
                    accept={INGEST_ACCEPT_ATTR}
                    className="sr-only"
                    onChange={(e) => {
                      const files = e.target.files ? Array.from(e.target.files) : [];
                      e.target.value = "";
                      if (files.length) void onPickFiles(files);
                    }}
                  />
                  <label
                    htmlFor={folderInputId}
                    className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--nv-accent)]/35 bg-[var(--nv-accent)]/10 px-2 py-1 text-[10.5px] text-[var(--nv-accent)] transition-colors hover:bg-[var(--nv-accent)]/20"
                    title="可进入文件夹，批量合并读取里面的 txt / md / docx / epub / json"
                  >
                    <Icon name="inbox" size={11} /> 选文件夹
                  </label>
                  <input
                    id={folderInputId}
                    type="file"
                    multiple
                    {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                    className="sr-only"
                    onChange={(e) => {
                      const files = e.target.files ? Array.from(e.target.files) : [];
                      e.target.value = "";
                      if (files.length) void onPickFiles(files);
                    }}
                  />
                </div>
              </div>
              <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--nv-text-muted)]">
                {importFilesHint ? `${importFilesHint} · ` : ""}{FANFIC_IMPORT_HINT}（支持 txt / md / docx / epub / json 与文件夹导入）
              </p>
              <textarea
                value={rawText}
                onChange={(e) => { setPendingSource(false);setActive(false);parseVersion.current++; setParsing(false); setRawText(e.target.value); }}
                rows={4}
                placeholder="把原作的人物设定、世界观、势力、地图贴在这里；也可以直接贴全书。"
                aria-label="原作设定文本"
                className="input-glass mt-2 w-full resize-y rounded-lg px-2.5 py-2 text-[12.5px] leading-relaxed"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[10.5px] text-[var(--nv-text-muted)]">
                  {rawText.trim() ? `${rawText.trim().length.toLocaleString()} 字` : "贴上去就自动解析，不用点按钮"}
                </span>
                <span className="flex items-center gap-1 text-[10.5px] text-[var(--nv-text-tertiary)]">
                  {parsing ? <Icon name="loader" size={11} className="animate-spin" /> : <Icon name="check" size={11} />}
                  {parsing ? "实时解析中…" : bundle ? "已解析" : "等待输入"}
                </span>
              </div>
              {parseMsg && <p className="mt-1.5 text-[10.5px] text-[var(--nv-text-tertiary)]">{parseMsg}</p>}

              {bundle && <ParseEvidence bundle={bundle} />}
              {/* 唯一的加设定入口：任意文本都行，不再拆「加角色 / 加设定」 */}
              <div className="mt-2 rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] p-2.5">
                <div className="text-[11.5px] text-[var(--nv-text-secondary)]">解析新加入设定</div>
                <p className="mt-0.5 text-[10px] leading-relaxed text-[var(--nv-text-muted)]">
                  一段话里可以是人物、设定、地图或时间线——解析后自动归到对应那一栏。
                </p>
                <textarea
                  value={addText}
                  onChange={(e) => setAddText(e.target.value)}
                  rows={2}
                  placeholder="例：新增人物「铁匠洛川」，在灰江渡口打铁；本地势力「船帮」管着渡口；三日后堤上出事。"
                  aria-label="解析新加入设定"
                  className="input-glass mt-1.5 w-full resize-y rounded-md px-2 py-1.5 text-[12px] leading-relaxed"
                />
                <div className="mt-1.5 flex justify-end">
                  <Button size="sm" variant="ghost" onClick={() => void parseAdded()} disabled={parsing} className="gap-1.5">
                    <Icon name="bot" size={11} /> 解析并加入
                  </Button>
                </div>
              </div>
            </div>

            {(chars.length > 0 || lore.length > 0) && (
              <div className="mt-3">
                <div className="mb-1.5 flex items-center justify-between text-[10.5px] text-[var(--nv-text-muted)]">
                  <span>
                    已提取：角色 {selectedChars}/{chars.length} · 世界 {selectedLore}/{lore.length}
                    {chars.some((c) => c.reveal?.knownAtStart === false) || lore.some((l) => l.reveal?.knownAtStart === false)
                      ? ` · 后期揭示 ${chars.filter((c) => c.reveal?.knownAtStart === false).length + lore.filter((l) => l.reveal?.knownAtStart === false).length} 条（开局不进正文，演到那里才解锁）`
                      : ""}
                  </span>
                  <span>取消勾选 = 不带进这次同人</span>
                </div>
                <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1 custom-scrollbar">
                  {chars.map((c, i) => (
                    <div key={`c-${c.name}-${i}`} className="rounded-lg border border-[var(--nv-border-2)] px-2.5 py-2">
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={c.selected !== false}
                          onChange={(e) =>
                            setChars((prev) => prev.map((x, j) => (j === i ? { ...x, selected: e.target.checked } : x)))
                          }
                          aria-label={`采纳角色 ${c.name}`}
                          className="mt-0.5 accent-[var(--nv-primary)]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[12.5px] text-[var(--nv-text-primary)]">{c.name}</span>
                            <span className="rounded bg-[var(--nv-surface-3)] px-1.5 py-0.5 text-[9.5px] text-[var(--nv-text-tertiary)]">
                              {ROLE_LABEL[c.role ?? ""] ?? c.role ?? "角色"}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9.5px] ${
                                c.reveal?.knownAtStart === false
                                  ? "bg-[var(--nv-surface-3)] text-[var(--nv-accent)]"
                                  : "bg-[var(--nv-surface-3)] text-[var(--nv-text-tertiary)]"
                              }`}
                            >
                              {c.reveal?.isSpoiler ? "终局人物" : c.reveal?.knownAtStart === false ? "后期登场" : "开局在场"}
                            </span>
                            <label className="ml-auto flex items-center gap-1 text-[9.5px] text-[var(--nv-text-muted)]">
                              <input
                                type="checkbox"
                                checked={c.present !== false}
                                disabled={c.reveal?.knownAtStart === false}
                                onChange={(e) =>
                                  setChars((prev) => prev.map((x, j) => (j === i ? { ...x, present: e.target.checked } : x)))
                                }
                                aria-label={`${c.name} 开场在场`}
                                className="accent-[var(--nv-accent)] disabled:opacity-40"
                              />
                              {c.reveal?.knownAtStart === false ? "后期人物" : "开场在场"}
                            </label>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-relaxed text-[var(--nv-text-tertiary)]">
                            {c.background || c.storyLine || "（解析未给出描述）"}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                  {lore.map((l, i) => (
                    <label
                      key={`l-${l.title}-${i}`}
                      className="flex cursor-pointer items-start gap-2 rounded-lg border border-[var(--nv-border-2)] px-2.5 py-2"
                    >
                      <input
                        type="checkbox"
                        checked={l.selected !== false}
                        onChange={(e) =>
                          setLore((prev) => prev.map((x, j) => (j === i ? { ...x, selected: e.target.checked } : x)))
                        }
                        className="mt-0.5 accent-[var(--nv-primary)]"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[12.5px] text-[var(--nv-text-primary)]">{l.title}</span>
                          <span className="rounded bg-[var(--nv-surface-3)] px-1.5 py-0.5 text-[9.5px] text-[var(--nv-text-tertiary)]">
                            {l.category || "设定"}
                          </span>
                          {l.reveal?.knownAtStart === false && (
                            <span className="rounded bg-[var(--nv-surface-3)] px-1.5 py-0.5 text-[9.5px] text-[var(--nv-accent)]">
                              {l.reveal.isSpoiler ? "终局形态" : "后期揭示"}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[10.5px] leading-relaxed text-[var(--nv-text-tertiary)]">
                          {l.content || "（空）"}
                        </p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {(bundle?.geoChain || bundle?.timeline.length || bundle?.storylines.length) ? (
              <div className="mt-3 border-t border-[var(--nv-border-2)] pt-2.5">
                <div className="mb-1.5 text-[10.5px] text-[var(--nv-text-muted)]">世界地图 · 时间线 · 剧情走向</div>
                <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1 custom-scrollbar">
                  {bundle?.geoChain ? (
                    <div className="rounded-lg border border-[var(--nv-border-2)] px-2.5 py-2">
                      <div className="text-[11.5px] text-[var(--nv-text-primary)]">世界地图</div>
                      <p className="mt-0.5 text-[10.5px] leading-relaxed text-[var(--nv-text-tertiary)]">{bundle.geoChain}</p>
                    </div>
                  ) : null}
                  {bundle?.timeline.slice(0, 10).map((t, i) => (
                    <div key={`t-${i}`} className="rounded-lg border border-[var(--nv-border-2)] px-2.5 py-1.5">
                      <span className="mr-1.5 rounded bg-[var(--nv-surface-3)] px-1.5 py-0.5 text-[9.5px] text-[var(--nv-text-tertiary)]">
                        {t.kind === "beat" ? "动静" : t.kind === "hook" ? "伏笔" : t.chapter ? `第${t.chapter}章` : "时间线"}
                      </span>
                      <span className="text-[11px] text-[var(--nv-text-secondary)]">{t.title}</span>
                      <p className="mt-0.5 line-clamp-1 text-[10px] text-[var(--nv-text-muted)]">{t.summary}</p>
                    </div>
                  ))}
                  {bundle?.storylines.slice(0, 8).map((s, i) => (
                    <div key={`s-${i}`} className="rounded-lg border border-[var(--nv-border-2)] px-2.5 py-1.5">
                      <span className="mr-1.5 rounded bg-[var(--nv-surface-3)] px-1.5 py-0.5 text-[9.5px] text-[var(--nv-text-tertiary)]">
                        {s.type === "main" ? "主线" : s.type === "thread" ? "未了之线" : "分线"}
                      </span>
                      <span className="text-[11px] text-[var(--nv-text-secondary)]">{s.title}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          {/* 右：同人需求 */}
          <section className="rounded-xl border border-[var(--nv-border-2)] bg-[var(--nv-surface-1)] p-4">
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-[13px] font-medium tracking-wide text-[var(--nv-text-primary)]"><span className="h-3 w-[2px] rounded-full bg-[var(--nv-accent)]/70" />你的故事</h2>
              <span className="text-[11px] text-[var(--nv-text-muted)]">设定圆满即可开演</span>
            </div>

            <label htmlFor="fanfic-title" className="mb-1 block text-[11.5px] text-[var(--nv-text-secondary)]">
              这次叫什么
            </label>
            <input
              id="fanfic-title"
              value={title}
              onChange={(e) => {
                setTitleTouched(true);
                setTitleInput(e.target.value);
              }}
              placeholder="给新作品取名"
              className="input-glass w-full rounded-lg px-3 py-2 text-[12.5px]"
            />

            <label htmlFor="fanfic-playas" className="mb-1 mt-3 block text-[11.5px] text-[var(--nv-text-secondary)]">
              你想扮演谁
            </label>
            <input
              id="fanfic-playas"
              value={playAs}
              onChange={(e) => setPlayAs(e.target.value)}
              placeholder={presetOn ? "克莱恩·莫雷蒂" : "自创角色名，或原作里的任意角色"}
              className="input-glass w-full rounded-lg px-3 py-2 text-[12.5px]"
            />
            {presetOn && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {PRESET_CAST.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setPlayAs(n)}
                    className={`rounded-md px-2 py-0.5 text-[10.5px] transition-colors ${
                      playAs === n
                        ? "bg-[var(--nv-primary)] text-[var(--nv-text-primary)]"
                        : "bg-[var(--nv-surface-2)] text-[var(--nv-text-tertiary)] hover:text-[var(--nv-text-secondary)]"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            )}
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-[var(--nv-text-muted)]">{presetOn?FANFIC_PLAYER_HINT:"选择已载入的人物，或在下方创建新角色。"}</p>

            {/* 扮演角色是一张卡：已有卡看提示词，没有就确认建卡 */}
            <div className="mt-3 rounded-lg border border-[var(--nv-border-2)] bg-[var(--nv-surface-2)] p-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11.5px] text-[var(--nv-text-secondary)]">扮演角色卡</span>
                <span className="text-[10px] text-[var(--nv-text-muted)]">已有卡看提示词 · 新角色需确认</span>
              </div>
              {castCandidates.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {castCandidates.map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setPlayAs(n)}
                      className={`rounded-md px-2 py-0.5 text-[10.5px] transition-colors ${
                        playAs.trim() === n
                          ? "bg-[var(--nv-primary)] text-[var(--nv-text-primary)]"
                          : "bg-[var(--nv-surface-3)] text-[var(--nv-text-tertiary)] hover:text-[var(--nv-text-secondary)]"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              ) : null}
              {playAs.trim() ? (
                <div className="mt-2 rounded-md border border-[var(--nv-accent)]/25 bg-[var(--nv-surface-1)] p-2">
                  <div className="text-[11.5px] text-[var(--nv-text-primary)]">{playAs.trim()}</div>
                  <p className="mt-0.5 line-clamp-3 text-[10.5px] leading-relaxed text-[var(--nv-text-tertiary)]">
                    {promptOf(playAs.trim()) || "（这是新角色，还没有提示词——确认后按你填的设定建卡）"}
                  </p>
                </div>
              ) : null}
              {playAs.trim() && !isKnownCast(playAs.trim()) ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="mt-2"
                  onClick={() => {
                    const name = playAs.trim();
                    setConfirmedCast((prev) => (prev.includes(name) ? prev : [...prev, name]));
                    setCustoms((prev) =>
                      prev.some((r) => r.name === name)
                        ? prev
                        : [...prev, { name, description: "玩家扮演的角色，设定圆满、直接生效。" }],
                    );
                    toastInfo(`已确认建卡：${name}`);
                  }}
                >
                  确认以此角色建卡
                </Button>
              ) : null}
            </div>

            <label htmlFor="fanfic-landing" className="mb-1 mt-3 block text-[11.5px] text-[var(--nv-text-secondary)]">
              剧情落地点
            </label>
            <input
              id="fanfic-landing"
              value={landingPlace}
              onChange={(e) => setLandingPlace(e.target.value)}
              placeholder="例：山门外 · 旧驿站"
              className="input-glass w-full rounded-lg px-3 py-2 text-[12.5px]"
            />

            <label htmlFor="fanfic-opening" className="mb-1 mt-3 block text-[11.5px] text-[var(--nv-text-secondary)]">
              开始剧情点
            </label>
            <input
              id="fanfic-opening"
              value={openingNode}
              onChange={(e) => setOpeningNode(e.target.value)}
              placeholder={presetOn?FANFIC_DEFAULT_OPENING:"选择分岔点或写下开场局面"}
              className="input-glass w-full rounded-lg px-3 py-2 text-[12.5px]"
            />
            <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--nv-text-muted)]">
              留空 = 第一章时间线。填了就以你指定的时间与地点开场，原作脉络只作参照。
            </p>

            <label htmlFor="fanfic-direction" className="mb-1 mt-3 block text-[11.5px] text-[var(--nv-text-secondary)]">
              剧情思路（交给 AI 的方向）
            </label>
            <textarea
              id="fanfic-direction"
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
              rows={3}
              placeholder="例如：主角带着原作记忆重来一次，尝试改变一场旧事的结局。"
              className="input-glass w-full resize-y rounded-lg px-3 py-2 text-[12.5px] leading-relaxed"
            />
          </section>
        </div>

        {/* ── ④ 进入方式 ─────────────────────────────── */}
        <section className="mt-4 overflow-hidden rounded-xl border border-[var(--nv-accent)]/25 bg-[var(--nv-surface-2)]">
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[13px] font-medium text-[var(--nv-text-primary)]"><span className="h-3 w-[2px] rounded-full bg-[var(--nv-accent)]/70" />选一种进入方式</div>
              <p className="mt-0.5 text-[10.5px] leading-relaxed text-[var(--nv-text-tertiary)]">
                小说模式：进写作台，角色卡与世界书已落库，按脉络自己写。 游戏模式：第一视角进去扮演，世界每轮都在动。
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button size="sm" variant="ghost" onClick={() => void enterNovel()} disabled={entering !== null} className="gap-1.5">
                {entering === "novel" ? <Icon name="loader" size={13} className="animate-spin" /> : <Icon name="book" size={13} />}
                以小说模式开始
              </Button>
              <Button size="sm" onClick={() => void enterGame()} disabled={entering !== null} className="gap-1.5">
                {entering === "game" ? <Icon name="loader" size={13} className="animate-spin" /> : <Icon name="gamepad" size={13} />}
                以游戏模式开演
              </Button>
            </div>
          </div>
          <p className="border-t border-[var(--nv-border-2)] px-4 py-2 text-[10px] leading-relaxed text-[var(--nv-text-muted)]">
            剧情是脉络不是剧本：不去阻止，该来的那天照样来；只要你改变了成因，世界就按蝴蝶效应自然演化，不硬拽回原作。
          </p>
        </section>
      </div>
    </div>
  );
}
