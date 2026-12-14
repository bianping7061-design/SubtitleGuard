/* SubtitleGuard • MIT • Works in Node and in a browser without a server. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SubtitleGuard = factory();
})(globalThis, function () {
  'use strict';
  const version = '0.1.0';
  const rules = {
    FORMAT: ['error','无法解析字幕块','Malformed cue','核对起止时间、箭头和空行，时间码需要三位毫秒。','Check timestamps, the arrow, separators and three-digit milliseconds.'],
    EMPTY_FILE: ['error','没有字幕条目','No cues found','请载入包含时间码的 UTF-8 字幕。','Open a UTF-8 subtitle file containing timed cues.'],
    ORDER: ['error','时间轴倒退','Start time goes backwards','核对前一条和本条的顺序，检查小时位。','Check cue order and the hours field.'],
    RANGE: ['error','结束时间无效','Invalid end time','结束时间必须晚于开始时间。','Set the end after the start.'],
    EMPTY: ['error','字幕内容为空','Empty caption','补回缺失的台词，或确认是否应删除此条。','Restore the line or remove the empty cue.'],
    OVERLAP: ['warning','与前文重叠','Overlapping cues','调整交叠的时间段。若是多人同时说话，可保留。','Check the overlap. Concurrent speakers may be intentional.'],
    REPEAT: ['warning','连续重复','Repeated caption','对照声音确认是否为刻意重复。','Listen for intentional repetition before editing.'],
    BLOCK: ['error','重复的字幕块','Duplicate cue','同一时间出现相同内容，请核对后移除多余条目。','Remove any duplicate copy at the same time.'],
    LONG: ['warning','停留时间过长','Long duration','检查结束时间，或考虑拆分长句。','Check the end time or split the caption.'],
    GAP: ['warning','长时间无字幕','Long gap','核对是否为静音片段或时间码跳变。','Check for silence, missing speech or a timestamp jump.'],
    API: ['error','疑似接口报错','Service error in caption','重新翻译此条，避免把接口返回值当台词。','Retry this line and replace the service response.'],
    PLACEHOLDER: ['warning','疑似占位符','Possible placeholder','检查是否遗留了待翻译标记。','Check for an unresolved placeholder.'],
    MISSING: ['error','缺少对应字幕','Missing target cue','在该时间段补回译文，并检查是否有意合并。','Restore the target cue or verify an intentional merge.'],
    EXTRA: ['warning','新增字幕条目','Extra target cue','检查译文是否拆分成了多条。','Check whether the translation was split.'],
    DRIFT: ['warning','时间码偏移','Timing drift','对照原文的起止时间，检查是否需要重新同步。','Compare both boundaries and resync if necessary.'],
    COPY: ['warning','疑似未翻译','Possible untranslated line','译文与原文相同，请核对专名或未翻译的句子。','Check whether identical text is intentional, e.g. a proper name.'],
    SCRIPT: ['warning','译文语言异常','Unexpected writing system','检查译文是否包含目标语言，专名和缩写可以忽略。','Check the target script. Names and abbreviations may be fine.'],
    ANCHOR: ['warning','数字与相邻原文吻合','Number matches a neighboring cue','检查前后一句的数字和译文，可能发生串行。','Check the numbers in adjacent lines for a possible shifted translation.']
  };
  const stamp = ms => {
    if (ms == null) return '—';
    const two = v => String(Math.floor(v)).padStart(2,'0');
    return two(ms/3600000)+':'+two(ms/60000%60)+':'+two(ms/1000%60)+'.'+String(ms%1000).padStart(3,'0');
  };
  function time(s) {
    const m = /^(?:(\d{2,6}):)?([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(s);
    return m ? ((Number(m[1] || 0)*60 + Number(m[2]))*60 + Number(m[3]))*1000 + Number(m[4]) : null;
  }
  const plain = s => s.replace(/<\/?(?:i|b|u|c|v|lang|ruby|rt|font)(?:[ .][^>]*)?>|<[\d:.]+>|\{\\[^}]*\}/gi,'').replace(/[\u200B-\u200D\uFEFF]/g,'').replace(/\s+/g,' ').trim();
  function parse(input) {
    if (typeof input !== 'string') throw new TypeError('Expected subtitle text');
    if (input.length > 4194304 || input.includes('\0')) throw new Error('Expected UTF-8 text, max 4 MiB');
    const lines = input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').split('\n');
    const cues = [], bad = [];
    const vtt = /^WEBVTT(?:\s|$)/.test(lines[0]);
    let i = vtt ? 1 : 0;
    if (vtt) while (i < lines.length && lines[i].trim() && !lines[i].includes('-->')) i++;
    while (i < lines.length) {
      if (!lines[i].trim()) { i++; continue; }
      const first = i;
      while (i < lines.length && lines[i].trim()) i++;
      if (vtt && /^(?:NOTE(?:\s|$)|STYLE$|REGION$)/.test(lines[first])) continue;
      let k = first;
      while (k < i) {
        const startLine = k;
        let id = '';
        if (!lines[k].includes('-->') && k+1 < i && lines[k+1].includes('-->')) id = lines[k++].trim();
        const row = k++;
        const match = /^(\S+)\s*-->\s*(\S+)(?:\s+.*)?$/.exec(lines[row].trim());
        const start = match && time(match[1]), end = match && time(match[2]);
        while (k < i && !/^\s*\d+:\d.*-->/.test(lines[k]) && !(/^\s*\d+\s*$/.test(lines[k]) && k+1 < i && lines[k+1].includes('-->'))) k++;
        const entry = {n:cues.length+1, id, line:row+1, start, end, text:lines.slice(row+1,k).join('\n')};
        if (start == null || end == null || k < i) {
          bad.push({...entry, n:null, line:startLine+1, text:lines[startLine].slice(0,200)});
        }
        if (start != null && end != null) cues.push(entry);
        if (cues.length+bad.length > 20000) throw new Error('Too many cues (max 20000)');
      }
    }
    return {cues, bad};
  }

  // Use monotonic time anchors. Re-numbering after a dropped cue should not
  // turn the rest of an episode into drift warnings. Between anchors, pair
  // in order, looking ahead only on the longer side to keep memory linear.
  function align(ref, out) {
    const pairs = [], positions = new Map();
    for (let j=0;j<out.length;j++) positions.set(out[j].start, positions.has(out[j].start) ? -1 : j);
    let a=0,b=0;
    function gap(x,y) {
      while (a<x || b<y) {
        if (a===x) { pairs.push([null,out[b++]]); continue; }
        if (b===y) { pairs.push([ref[a++],null]); continue; }
        const d = Math.abs(ref[a].start-out[b].start);
        if (x-a>y-b && Math.abs(ref[a+1].start-out[b].start)<d) pairs.push([ref[a++],null]);
        else if (y-b>x-a && Math.abs(ref[a].start-out[b+1].start)<d) pairs.push([null,out[b++]]);
        else pairs.push([ref[a++],out[b++]]);
      }
    }
    // Equal-sized tracks with a constant offset may match the next cue by accident.
    const evenShift = ref.length===out.length && ref.length && ref.every((c,i)=>c.start-out[i].start===ref[0].start-out[0].start);
    if (!evenShift) for (let i=0;i<ref.length;i++) {
      const j = positions.get(ref[i].start);
      if (j>=b) { gap(i,j); pairs.push([ref[i],out[j]]); a=i+1; b=j+1; }
    }
    gap(ref.length,out.length);
    return pairs;
  }
  function check(target, reference=null, options={}) {
    const {tolerance=200, language='auto', maxDuration=10000, maxGap=30000} = options;
    if (![tolerance,maxDuration,maxGap].every(n=>Number.isSafeInteger(n)&&n>=0) || !['auto','en','zh'].includes(language)) throw new RangeError('Invalid options');
    const findings = [], output = parse(target), source = reference == null ? null : parse(reference);
    function add(code, cue, ref=null, delta=null, track='target') {
      findings.push({code,severity:rules[code][0],at:cue?.start ?? ref?.start ?? null, cue, ref, delta, track});
    }
    function inspect(track,isRef) {
      const push = (code,c) => isRef ? add(code,null,c,null,'reference') : add(code,c);
      for (const bad of track.bad) push('FORMAT',bad);
      if (!track.cues.length && !track.bad.length) push('EMPTY_FILE',null);
      let prev, high=0, last='',seen=new Set();
      for (const c of track.cues) {
        const s=plain(c.text), key=c.start+'|'+c.end+'|'+s;
        const duplicate=seen.has(key);
        if (duplicate) push('BLOCK',c);
        seen.add(key);
        if (c.end<=c.start) push('RANGE',c);
        if (prev && c.start<prev.start) push('ORDER',c);
        else if (!duplicate && c.start<high) push('OVERLAP',c);
        if (!s) push('EMPTY',c);
        if (isRef) { prev=c; high=Math.max(high,c.end); continue; }
        if (maxDuration && c.end-c.start>maxDuration) push('LONG',c);
        if (prev && maxGap && c.start-high>maxGap) push('GAP',c);
        if (s && !duplicate && s===last) push('REPEAT',c);
        if (/^(?:\[object Object\]|(?:HTTP(?:\/[\d.]+)?\s+|(?:API\s+)?error\s*[:：]?\s*)[45]\d\d\b.*|(?:bad gateway|gateway timeout|too many requests|internal server error)|(?:翻译失败|请求失败)(?:[:：].*)?|\{\s*"error"\s*:.*\})$/i.test(s)) push('API',c);
        else if (/^(?:\[?(?:待翻译|未翻译|翻译中|TBD|TODO|NULL|undefined|N\/A|untranslated)\]?|\{\{[^{}]+\}\}|<translation>)$/i.test(s)) push('PLACEHOLDER',c);
        else if ((language==='zh' && !/\p{Script=Han}/u.test(s) && (s.match(/[a-z]/ig)||[]).length>=6) ||
                 (language==='en' && !/[a-z]/i.test(s) && (s.match(/\p{Script=Han}/gu)||[]).length>=2)) push('SCRIPT',c);
        prev=c; high=Math.max(high,c.end); last=s;
      }
    }
    inspect(output,false);
    if (source) {
      inspect(source,true);
      const nums = s=>plain(s).normalize('NFKC').match(/\d+(?:[.]\d+)?/g)||[];
      const numbers = source.cues.map(c=>new Set(nums(c.text)));
      const matched = new Map();
      for (const [r,t] of align(source.cues,output.cues)) {
        if (!t) { add('MISSING',null,r); continue; }
        if (!r) { add('EXTRA',t); continue; }
        matched.set(t,r);
        const ds=t.start-r.start,de=t.end-r.end;
        if (Math.max(Math.abs(ds),Math.abs(de))>tolerance) add('DRIFT',t,r,{start:ds,end:de});
        const s=plain(t.text);
        if (s===plain(r.text) && (s.match(/\p{L}/gu)||[]).length>=3) add('COPY',t,r);
        const here=numbers[r.n-1];
        if (nums(s).some(n=>!here.has(n) && (numbers[r.n-2]?.has(n)||numbers[r.n]?.has(n)))) add('ANCHOR',t,r);
      }
      for (const f of findings) if (!f.ref && matched.has(f.cue)) f.ref=matched.get(f.cue);
    }
    findings.sort((a,b)=>(a.at??-1)-(b.at??-1));
    const errors=findings.filter(f=>f.severity==='error').length;
    return {version, summary:{cues:output.cues.length, reference:source?.cues.length??null,
      duration:output.cues.reduce((v,c)=>Math.max(v,c.end),0), errors, warnings:findings.length-errors},findings};
  }
  return {version,check,parse,stamp,rules,align};
});
