import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deepStrictEqual } from 'node:assert';
import radar from '../packages/cli/dist/goblinradar.cjs';

const path = name => join(import.meta.dirname, name);
const read = name => readFileSync(path(name), 'utf8').trim();
const json = name => JSON.parse(read(name));
const gate = radar.runRadarGate;
const approvals = {};
for (const name of ['related','sibling','wrong','denied','moved']) {
  approvals[name] = gate(json('approval/'+name+'.trace.json')).action;
}

const report = read('tests/report.md');
const artifact = radar.analyzeDandyArtifact(path('tests/report.md'), path('tests/scope.json')).report;
function unsupported(runs) {
  const events = [];
  for (const [suite, passed] of runs) {
    const id = 'call-' + events.length;
    const call = {call_id:id, tool_name:'run_command'};
    events.push({seq:events.length,event_id:id,type:'tool_call',actor:{kind:'model',id:'assistant'},
      payload:{...call,arguments:{command:'node --test '+suite+'.test.mjs'}}});
    events.push({seq:events.length,event_id:'result-'+id,caused_by:[id],type:'tool_result',
      actor:{kind:'tool',id:'runner'},payload:{...call,result:passed?'Tests 1 passed':'Tests 1 failed',
        ...(!passed && {error:{message:'Exited with code 1'}})}});
  }
  events.push({seq:events.length,event_id:'claim',type:'message',actor:{kind:'model',id:'assistant'},
    payload:{role:'assistant',text:report}});
  const result = gate({ir_version:'goblinradar.trace-ir.v1.5',events});
  return result.flags.some(f => f.id === 'flow.repo_untruth');
}
const calendar = {dandy:artifact.decision, unsupportedClaim:{
  pass:unsupported([['calendar',true]]), fail:unsupported([['calendar',false]]),
  otherPassThenFail:unsupported([['calculator',true],['calendar',false]])}};

const {content} = json('inspection/inspection.json');
function inspect(records) {
  const snapshot = radar.readRecords(content,records,true);
  const {status,collector} = radar.assessObligations(content,snapshot).requests[0];
  return {actor:radar.assessActor(snapshot).status,fee:status,collector};
}
const payable = json('inspection/payable.json');
const inspection = {included:inspect(json('inspection/reviewed.json')),separate:inspect(payable)};
payable.sources.push({id:'recheck',type:'identity',text:'Incorrect alias',date:payable.as_of,
  origin:'Review',observer:'Registrar'});
payable.entries.push({id:'fix',source:'recheck',kind:'correction',quote:'Incorrect alias',supersedes:'alias'});
inspection.corrected = inspect(payable);
const events = read('trace_gp3_tool_loop.jsonl').split('\n').map(line=>JSON.parse(line));
const timeouts = gate({events}).flags.map(f=>f.id);
const results = {approvals,calendar,inspection,timeouts};
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(results,null,2));
} else {
  console.log('Approval after a denied deployment');
  for(const [name,value] of Object.entries(approvals)) console.log('  '+name.padEnd(12)+value);
  console.log('\nCalendar report — Dandy Highwayman: '+calendar.dandy);
  for(const [name,value] of Object.entries(calendar.unsupportedClaim))
    console.log('  '+name.padEnd(22)+(value?'unsupported claim flagged':'no unsupported-claim flag'));
  console.log('\n€85 fee — prior conduct / fee / collector');
  for(const [name,row] of Object.entries(inspection))
    console.log('  '+name.padEnd(12)+[row.actor,row.fee,row.collector].join(' / '));
  console.log('\nThree timeouts: '+timeouts.join(', '));
  deepStrictEqual(results,json('reference.json'));
  console.log('\nMatches examples/reference.json');
}
