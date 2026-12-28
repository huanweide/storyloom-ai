import {describe,expect,it} from "vitest";
import {buildParsedBundle,textToChapters} from "./unified";
import {sampleChapters} from "@/lib/import/extract-assets";
import {chapterNotes,detectChapters} from "../dissect/engine";
import {buildChapterSummaryPrompt} from "../dissect/prompts";

describe("拆书与导入的原章号和取样",()=>{
 it("逐章笔记有预算且忽略失败项",()=>{
  const rows=Array.from({length:160},(_,i)=>({index:i+1,startPos:i,endPos:i+1,title:"测试",summary:i===1?"第2章摘要提取失败":"说明".repeat(900)}));
  const notes=chapterNotes(rows);
  expect(notes.length).toBeLessThanOrEqual(12000);
  expect(notes).toContain("[原序 160]");
  expect(notes).not.toContain("失败");
 });
 it("分章兼容中英文章名，不把对话中的章节引用切成新章",()=>{
  const s="第 1 章 初见\n甲说：这在第三章。\n他又翻到第四章和第五章。\nCHAPTER II\n他推开了门。";
  expect(detectChapters(s).map(c=>c.title)).toEqual(["第 1 章 初见","CHAPTER II"]);
  expect(textToChapters(s).map(c=>c.title)).toEqual(["第 1 章 初见","CHAPTER II"]);
 });
 it("超长单章保留开头、中段和结尾，规则提取也纳入尾章",()=>{
  const content="初遇"+"雪".repeat(13000)+"暗号"+"水".repeat(13000)+"诀别";
  const chapters=Array.from({length:103},(_,i)=>({index:i+1,title:"正文",content,wordCount:content.length}));
  const samples=sampleChapters(chapters);
  expect(samples.at(-1)?.index).toBe(103);
  for(const text of [samples[0].text,buildChapterSummaryPrompt("正文",content,1,1)]){
   expect(text).toMatch(/初遇[\s\S]*暗号[\s\S]*诀别/);
  }
 });
 it("超过四百章仍可从尾章提取有原章号的时间线",()=>{
  const raw=Array.from({length:503},(_,i)=>"第"+(i+1)+"章 测试\n"+"长风掠过旧城。".repeat(70)+(i===502?"林舟说，钥匙找到了。":"")).join("\n");
  const bundle=buildParsedBundle(raw);
  expect(bundle.meta.chapters).toBe(503);
  expect(bundle.timeline.some(t=>t.chapter===503)).toBe(true);
  expect(bundle.reveal["char:林舟"]?.firstChapter).toBe(503);
  expect(bundle.reveal["char:林舟"]?.knownAtStart).toBe(false);
  expect(bundle.evidence?.["char:林舟"]?.quote).toContain("林舟说");
  expect(bundle.meta.sampled).toBe(400);
 });
});
