#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const guard = require('./guard.js');
const usage = 'SubtitleGuard '+guard.version+'\nUsage: node cli.js TARGET [--reference SOURCE] [--language auto|zh|en] [--tolerance MS] [--json] [--strict]';
function read(file) {
  if (!file || !fs.statSync(file).isFile()) throw Error('Expected a regular file');
  if (fs.statSync(file).size>4194304) throw Error('File exceeds 4 MiB');
  return new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(file));
}
function run(argv) {
  if (argv.length===1 && argv[0]==='--help') { console.log(usage); return 0; }
  const args = argv.slice(), target=args.shift(), options={};
  let reference=null, strict=false, json=false;
  while (args.length) {
    const key=args.shift();
    if (key==='--strict') strict=true;
    else if (key==='--json') json=true;
    else if (key==='--reference' && args[0]) reference=args.shift();
    else if (key==='--language' && args[0]) options.language=args.shift();
    else if (key==='--tolerance' && /^\d+$/.test(args[0])) options.tolerance=Number(args.shift());
    else throw Error(usage);
  }
  if (!target) throw Error(usage);
  const report=guard.check(read(target),reference===null?null:read(reference),options);
  const {cues,errors,warnings}=report.summary;
  if (json) console.log(JSON.stringify(report,null,2));
  else {
    for (const f of report.findings) {
      const at=f.code==='MISSING'?'reference':f.track;
      const line=(f.cue||f.ref)?.line??'-';
      console.log(f.severity.toUpperCase(),f.code,at+':'+line,guard.stamp(f.at),guard.rules[f.code][2]);
    }
    console.log(cues+' cues | '+errors+' errors | '+warnings+' warnings');
  }
  return errors || (strict && warnings) ? 1 : 0;
}
try { process.exitCode=run(process.argv.slice(2)); }
catch (e) { console.error('SubtitleGuard:',e.message.replace(/[\r\n]+/g,' ')); process.exitCode=2; }
