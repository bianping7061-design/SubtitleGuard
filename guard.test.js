'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const g=require('./guard');
const read=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const en=read('sample.en.srt'), zh=read('sample.zh.srt');
const cue=(start,end,text)=>g.stamp(start)+' --> '+g.stamp(end)+'\n'+text;
const single=text=>cue(0,2000,text);
const join=(...rows)=>rows.join('\n\n');
const codes=(...a)=>g.check(...a).findings.map(f=>f.code);
const cli=(...args)=>spawnSync(process.execPath,['cli.js',...args],{cwd:__dirname,encoding:'utf8'});
test('demo has exactly five findings and the correct source locations',()=>{
  const r=g.check(zh,en);
  assert.deepEqual(r.summary,{cues:7,reference:8,duration:30000,errors:2,warnings:3});
  assert.deepEqual(codes(zh,en),['API','MISSING','DRIFT','REPEAT','ANCHOR']);
  assert.equal(r.findings[0].ref.line,6);
  assert.equal(r.findings[1].ref.n,3);
  assert.deepEqual(r.findings[2].delta,{start:450,end:450});
  assert.equal(r.findings[4].ref.n,7);
});
test('SRT BOM, Windows line breaks, nonsequential IDs, multiple lines',()=>{
  const {cues}=g.parse('\uFEFF81\r\n01:59:55,001 --> 02:00:00,000\r\n第一行\r\n第二行\r\n');
  assert.deepEqual(cues[0],{n:1,id:'81',line:2,start:7195001,end:7200000,text:'第一行\n第二行'});
});
test('WebVTT comments, metadata, settings, labels and dots',()=>{
  const v='WEBVTT - Sample\nKind: captions\n\nNOTE no output\ncomment\n\nSTYLE\n::cue {color:white}\n\npart A\n00:03.010 --> 00:04.200 align:end\n<v Mia>Hi!';
  assert.deepEqual(codes(v),[]);assert.equal(g.parse(v).cues[0].start,3010);
});
test('empty inputs identify the affected side',()=>{
  assert.deepEqual(codes(''),['EMPTY_FILE']);
  assert.equal(g.check(single('A'),'').findings[0].track,'reference');
});
test('bad component ranges and missing millisecond digits',()=>{
  for (const t of ['00:60:00,000','00:00:60.000','12:01.9','abc']) assert.deepEqual(codes(t+' --> 00:00:02,000\nOops'),['FORMAT']);
});
test('missing blank separator is flagged and both cues survive',()=>{
  const s='1\n'+single('Yes')+'\n2\n'+cue(2200,3000,'No');
  assert.deepEqual(codes(s),['FORMAT']);assert.equal(g.parse(s).cues.length,2);
});
test('blank or markup-only content',()=>{
  for (const s of ['','<b></b>','\u200B']) assert.deepEqual(codes(single(s)),['EMPTY']);
});
test('invalid time order, duration, overlap and gaps',()=>{
  assert.deepEqual(codes(cue(100,100,'Zero')),['RANGE']);
  assert.deepEqual(codes(join(cue(2000,3000,'A'),single('B'))),['ORDER']);
  assert.deepEqual(codes(join(single('A'),cue(1000,2500,'B'))),['OVERLAP']);
  assert.deepEqual(codes(join(single('A'),cue(2000,3000,'B'))),[]);
  assert.deepEqual(codes(join(single('A'),cue(33000,44000,'B'))),['LONG','GAP']);
});
test('duplicates and intentional repeats have different severity',()=>{
  assert.deepEqual(codes(join(single('Hello'),single('Hello'))),['BLOCK']);
  const r=g.check(join(single('Hello'),cue(2500,3000,'Hello')));
  assert.equal(r.summary.errors,0);assert.equal(r.findings[0].code,'REPEAT');
});
test('translation service failures',()=>{
  for (const s of ['[object Object]','Error: 504','HTTP 429 Too Many Requests','翻译失败：超时','{"error":"quota"}']) assert.deepEqual(codes(single(s)),['API']);
  assert.deepEqual(codes(single('There was an error yesterday.')),[]);
});
test('placeholders are warnings',()=>assert.deepEqual(codes(single('{{text}}')),['PLACEHOLDER']));
test('target script is opt-in and ignores short acronyms',()=>{
  assert.deepEqual(codes(single('Hello there')),[]);
  assert.deepEqual(codes(single('Hello there'),null,{language:'zh'}),['SCRIPT']);
  assert.deepEqual(codes(single('AI'),null,{language:'zh'}),[]);
  assert.deepEqual(codes(single('字幕'),null,{language:'en'}),['SCRIPT']);
});
test('copy heuristic ignores formatting tags',()=>assert.deepEqual(codes(single('Hello'),single('<i>Hello</i>')),['COPY']));
test('fullwidth numerals compared to neighbors',()=>{
  const a=join(single('Meet at 11'),cue(3000,5000,'Room 22'));
  const b=join(single('２２ 点见'),cue(3000,5000,'22 号'));
  assert.deepEqual(codes(b,a),['ANCHOR']);
});
test('drop or insert one cue with renumbering; no downstream drift',()=>{
  const a=join(single('A'),cue(3000,5000,'B'),cue(6000,8000,'C'));
  const b=join(single('甲'),cue(6000,8000,'丙'));
  assert.deepEqual(codes(b,a),['MISSING']);assert.deepEqual(codes(a,b),['EXTRA']);
});
test('equal global shift by exactly one cue interval',()=>{
  const a=join(single('A'),cue(3000,5000,'B'));
  const b=join(cue(3000,5000,'甲'),cue(6000,8000,'乙'));
  assert.deepEqual(codes(b,a),['DRIFT','DRIFT']);
});
test('end-only drift obeys inclusive tolerance',()=>{
  assert.deepEqual(codes(cue(0,2200,'甲'),single('A')),[]);
  assert.deepEqual(codes(cue(0,2201,'甲'),single('A')),['DRIFT']);
  assert.deepEqual(codes(cue(0,2001,'甲'),single('A'),{tolerance:0}),['DRIFT']);
});
test('reject invalid options, binary and oversized input',()=>{
  assert.throws(()=>g.check(zh,null,{tolerance:-1}));
  assert.throws(()=>g.check(zh,null,{language:'xx'}));
  assert.throws(()=>g.parse('\0'));assert.throws(()=>g.parse('a'.repeat(4194305)));
});
test('large track keeps order and units',()=>{
  const data=Array.from({length:10000},(_,i)=>cue(i*2000,i*2000+1000,'x'+i)).join('\n\n');
  assert.equal(g.check(data).summary.duration,19999000);
  assert.equal(g.check(data,data.replaceAll('x','y')).findings.length,0);
});
test('CLI prints JSON even on a failed check',()=>{
  const proc=cli('sample.zh.srt','--reference','sample.en.srt','--json');
  assert.equal(proc.status,1);assert.deepEqual(JSON.parse(proc.stdout),g.check(zh,en));
});
test('CLI distinguishes warnings, strict checks and argument errors',()=>{
  assert.equal(cli('sample.en.srt').status,0);
  assert.equal(cli('sample.en.srt','--strict').status,1);
  assert.equal(cli('sample.en.srt','--tolerance','no').status,2);
  assert.equal(cli('not-here.srt').status,2);
  assert.equal(cli('--help').status,0);
});
test('rule descriptions exist in both languages',()=>{
  for(const rule of Object.values(g.rules)){assert.equal(rule.length,5);assert.ok(rule.every(Boolean));}
});
