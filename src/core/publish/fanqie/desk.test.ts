import { describe,it,expect } from 'vitest';
import {prepareChapters,inspectDrafts,ticket} from './desk';
const a={id:'a',order:2,title:'第二章 风',content:'甲'};
const b={id:'b',order:1,title:'第一章 雨',content:'乙'};
describe('番茄交稿副本',()=>{
 it('排除前置、卷、已删和空章并按序排章',()=>{
   expect(prepareChapters([a,b,{...a,importKind:'frontmatter'},{...a,deletedAt:true},{...a,type:'volume'},{...a,content:' '}]).map(d=>d.title)).toEqual(['雨','风']);
 });
 it('只在来源不变时保留核稿，调序重新确认',()=>{
   const old=prepareChapters([a,b]).map(d=>({...d,body:'润色',sent:true,review:true}));
   expect(prepareChapters([a,b],old)[0].sent).toBe(true);
   expect(prepareChapters([a],old)[0].review).toBe(false);
   expect(prepareChapters([{...b,content:'新稿'}],old)[0]).toMatchObject({review:false,sent:false,body:'新稿'});
 });
 it('长书去重、边界和交稿单',()=>{
   const rows=prepareChapters(Array.from({length:150},(_,i)=>({...a,id:''+i,order:i,content:'字'.repeat(1997)+String(i).padStart(3,'0')})));
   expect(inspectDrafts(rows).reduce((n,s)=>n+s.size,0)).toBe(300000);
   rows[1].body=rows[0].body;
   expect(inspectDrafts(rows)[0].error).toBe('正文重复');
   expect(JSON.parse(ticket('测试',rows[0]))).toEqual({kind:'fq1',book:'测试',n:1,title:'风',body:rows[0].body});
 });
});
