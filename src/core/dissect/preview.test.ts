import {describe,expect,it} from "vitest";
import {sourcePreview} from "./preview";
import {adaptBook} from "./adapt";
import type {Note} from "./ledger";
const parts=["城门","渡口","凶手落网"].map((title,i)=>({index:i+1,title:"第"+(i+1)+"回 "+title,content:["沈宁夜宿城门。","沈宁行至渡口，忽闻钟声。","白泉伏法，旧案告破。"][i],wordCount:12}));
const first:Note={index:1,title:parts[0].title,memory:{people:[["沈宁","小宁","旅人"]],world:[],links:[],clues:[["悬案","埋下","遗失印信"]]}};
describe("离线整理",()=>{
 it("只返回已读片段，缺页不冒充已核对卡片",()=>{
  const result=sourcePreview("渡口",parts,[first,{index:2,title:parts[1].title,summary:'{"summary":"坏数据'}],2);
  expect(result.gaps).toEqual([{index:2,title:parts[1].title,excerpt:parts[1].content}]);
  expect(JSON.stringify(result)).not.toMatch(/白泉|落网|坏数据/);
  expect(adaptBook(result,"续写").opening).toContain("忽闻钟声");
  expect(result.notes[1].memory).toBeUndefined();
 });
 it("缺少缓存也只用已选正文",()=>{
  const b=sourcePreview("渡口",parts,[],1);
  expect(b.fallback).toBe(true);expect(JSON.stringify(b)).not.toMatch(/白泉|钟声|落网/);
 });
 it.each([-1,0,1.5,4])("拒绝越界 %s",n=>expect(()=>sourcePreview("渡口",parts,[],n)).toThrow(RangeError));
});
