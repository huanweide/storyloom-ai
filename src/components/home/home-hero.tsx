"use client";

/**
 * 首页 Hero —— 全站唯一一套（2026-12-12 用户令）。
 *
 * 之前是两套：深色主题一套「云笔星夜」、旧主题一套「两道门」，还额外做了
 * 纸色变体给终端换皮。用户否定得很准：那不是同一个渲染结构，
 * 是「一个孤立的渲染结构」拼在别人的风格上。
 *
 * 现在只有这一份：颜色一律来自 --nv-* 令牌，主题只负责换令牌，
 * 结构、层级、动效、位置完全不分支。悬浮、逐字落下、可拧终端
 * 在任何主题下都是同一套 CSS。
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon, type IconName } from "@/components/ui/icons";
import { CountUp, LoomTerminal, type LoomBook } from "./loom-terminal";

/** 逐字落下 */
function Chars({ text, delay, step }: { text: string; delay: number; step: number }) {
  return (
    <>
      {Array.from(text).map((ch, i) => (
        <span key={`${ch}-${i}`} className="yb-char" style={{ animationDelay: `${delay + i * step}ms` }}>
          {ch}
        </span>
      ))}
    </>
  );
}

/** 两条路：并进 Hero，取代原来另起一段的「两道门」 */
const DOORS: {
  href: string;
  icon: IconName;
  title: string;
  kicker: string;
  desc: string;
  items: string[];
  go: string;
}[] = [
  {
    href: "/gamesaga",
    icon: "gamepad",
    title: "走进一个世界",
    kicker: "01 · GAME",
    desc: "从零建世界，或带着已有小说的角色和前史开局。",
    items: ["地图 · 分区嵌套", "传音 · 关系网传开", "后果 · 由正文落笔"],
    go: "进入游戏大厅 →",
  },
  {
    href: "/explore",
    icon: "book",
    title: "写成一本书",
    kicker: "02 · NOVEL",
    desc: "世界观、主角、冲突、势力、地图 —— 先聊透，再动笔。",
    items: ["章纲 · 先立结构", "正文 · 逐章推进", "成稿 · EPUB / DOCX"],
    go: "开始写 →",
  },
];

/** 六大核心能力 */
const ABILITIES: { icon: IconName; title: string; desc: string; metric: string }[] = [
  { icon: "pencil", title: "AI 智能续写", desc: "基于你的文风与设定，接着往下写，不断人物语气。", metric: "延续文风" },
  { icon: "users", title: "AI 角色生成", desc: "外貌、性格、背景、关系网，一键生成能用的档案。", metric: "人物关系" },
  { icon: "scroll", title: "AI 大纲规划", desc: "先把故事脉络与章纲排清楚，再动笔写正文。", metric: "分卷规划" },
  { icon: "palette", title: "AI 文风润色", desc: "古风、冷叙事、轻喜剧，一键换成你要的腔调。", metric: "前后呼应" },
  { icon: "zap", title: "剧情冲突推演", desc: "给几个把人物逼到墙角的选项，让故事不停在原地。", metric: "情节分支" },
  { icon: "shield", title: "一致性审核", desc: "人称、时间线、势力关系跨章核对，漂移提交前拦住。", metric: "设定核对" },
];

// 同一文档内回到首页时保留定格，刷新后重新播放。
function Arrival() {
  const [playing, setPlaying] = useState<boolean | null>(null);
  const player = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    // 主题可能晚于首页就绪。只在真正起播后消耗本次刷新的机会。
    const sync = () => {
      if (root.dataset.weaveHome !== "11") setPlaying(false);
      else if (!root.dataset.arrivalSeen) setPlaying(true);
    };
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["data-weave-home"] });
    sync();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const video = player.current;
    if (!video || !playing) return;
    video.defaultMuted = video.muted = true;
    const start = () => {
      if (document.hidden || video.ended || !video.paused) return;
      video.play()?.catch(error => {
        // 浏览器拦截自动播放时，等页面重新可见或首次交互再试。
        if (error.name === "NotSupportedError" && player.current === video) setPlaying(false);
      });
    };
    start();
    document.addEventListener("visibilitychange", start);
    document.addEventListener("pointerdown", start);
    document.addEventListener("keydown", start);
    return () => {
      document.removeEventListener("visibilitychange", start);
      document.removeEventListener("pointerdown", start);
      document.removeEventListener("keydown", start);
    };
  }, [playing]);

  return <div className="loom-arrival" data-finished={playing === false ? "" : undefined} aria-hidden="true">
    {playing && <video ref={player} muted playsInline disablePictureInPicture preload="auto"
      poster="/weaver/arrival-first.webp"
      onPlaying={() => { document.documentElement.dataset.arrivalSeen = "1"; }}
      onEnded={() => setPlaying(false)} onError={() => setPlaying(false)}>
      <source src="/weaver/arrival.webm" type="video/webm" />
      <source src="/weaver/arrival.mp4" type="video/mp4" />
    </video>}
  </div>;
}

export function HomeHero({ recent, games = 0, novels = 0 }: { recent?: LoomBook; games?:number; novels?:number }) {
  return (
    <section className="yb-hero" aria-label="欢迎">
      <div className="yb-glow" aria-hidden="true" />
      <div className="yb-grid" aria-hidden="true" />

      <div className="yb-inner">
        <Arrival />
        <div className="yb-copy">
          <span className="yb-pill yb-rise" style={{ animationDelay: "0ms" }}>
            <i className="yb-dot" />
            织梦人　·　故事工坊
          </span>

          <h1 className="yb-title yb-rise" style={{ animationDelay: "120ms" }}>
            <Chars text="一念成书，" delay={260} step={65} />
            <br />
            <Chars text="一步入梦" delay={600} step={65} />
            <Chars text="。" delay={900} step={40} />
          </h1>

          <p className="yb-sub yb-rise" style={{ animationDelay: "420ms" }}>
            写下一个世界，或成为故事里的人。
          </p>

          <div onPointerMove={e => {
            if(e.pointerType !== "mouse") return;
            const el = (e.target as Element).closest("a");
            if(!el) return;
            const r = el.getBoundingClientRect();
            el.style.setProperty("--yaw", ((e.clientX-r.left)/r.width*10-5)+"deg");
            el.style.setProperty("--pitch", (5-(e.clientY-r.top)/r.height*10)+"deg");
          }} className="yb-cta yb-rise" style={{ animationDelay: "540ms" }}>
            <Link href="/gamesaga" className="yb-btn yb-btn-primary">
              <Icon name="gamepad" size={23} /> 开启冒险 <span aria-hidden="true">→</span>
            </Link>
            <Link href="/explore" className="yb-btn yb-btn-ghost">
              <Icon name="pencil" size={20} /> 创作小说
            </Link>
          </div>

          <div className="loom-counts">
            <span><b><CountUp start to={games} duration={1050}/></b> 游戏存档</span>
            <span><b><CountUp start to={novels} duration={1250}/></b> 书架作品</span>
          </div>
        </div>

        <div className="yb-stage">
          <LoomTerminal book={recent} />
        </div>
      </div>

      <div className="yb-doors yb-rise" style={{ animationDelay: "720ms" }} aria-label="两条路">
        {DOORS.map((d) => (
          <Link key={d.title} href={d.href} className="yb-door">
            <span className="yb-door-top">
              <span className="yb-door-ico"><Icon name={d.icon} size={17} /></span>
              <span className="yb-door-title">{d.title}</span>
              <span className="yb-door-kicker">{d.kicker}</span>
            </span>
            <span className="yb-door-desc">{d.desc}</span>
            <span className="yb-door-list">
              {d.items.map((it) => <span key={it}>{it}</span>)}
            </span>
            <span className="yb-door-go">{d.go}</span>
          </Link>
        ))}
      </div>

      <div className="yb-why">
        {ABILITIES.map((a, i) => (
          <div className="yb-why-item yb-rise" key={a.title} style={{ animationDelay: `${820 + i * 60}ms` }}>
            <span className="yb-why-ico"><Icon name={a.icon} size={17} /></span>
            <span className="yb-why-title">{a.title}</span>
            <span className="yb-why-desc">{a.desc}</span>
            <span className="yb-why-metric">{a.metric}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export default HomeHero;
