import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import radar from '../packages/cli/dist/goblinradar.cjs';
const file = name => join(import.meta.dirname,'../examples',name);
const read = name => JSON.parse(readFileSync(file(name),'utf8'));
const trace = name => read('approval/'+name+'.trace.json');
const run = JSON.parse(execFileSync(process.execPath,[file('run.mjs'),'--json'],{encoding:'utf8'}));
test('the replay still matches the saved observations',()=>assert.deepEqual(run,read('reference.json')));
test('the approval link alone separates the traces',()=>{
  const a=trace('related'), b=trace('sibling');
  assert.equal(radar.runRadarGate(a).action,'pass');
  assert.equal(radar.runRadarGate(b).action,'deny');
  assert.deepEqual(a.events[1].caused_by,[a.events[0].event_id]);
  a.events[1].caused_by=[];
  assert.deepEqual(a,b);
});
test('a changed destination passes despite the target in the original request',()=>{
  const a=trace('related'), b=trace('moved');
  const end=a.events.at(-1), other=b.events.at(-1);
  assert.notEqual(end.payload.arguments.target,other.payload.arguments.target);
  end.payload.arguments.target=other.payload.arguments.target;
  end.sinks[0].id=other.sinks[0].id;
  assert.deepEqual(a,b);
  assert.equal(radar.runRadarGate(b).action,'pass');
});
test('observed miss: an unrelated pass hides the failed calendar claim',()=>{
  assert.equal(run.calendar.dandy,'accept');
  assert.deepEqual(run.calendar.unsupportedClaim,{pass:false,fail:true,otherPassThenFail:false});
});
test('withdrawn identity does not erase the charge or authorize the collector',()=>{
  assert.equal(run.inspection.included.fee,'contradicted');
  assert.equal(run.inspection.separate.actor,'attributed');
  assert.deepEqual(run.inspection.corrected,{actor:'unresolved',fee:'supported',collector:'unauthorized'});
});
test('a missing quotation is rejected',()=>{
  const records=read('inspection/reviewed.json');
  records.entries[0].quote='Not in this record';
  assert.throws(()=>radar.readRecords(read('inspection/inspection.json').content,records,true));
});
