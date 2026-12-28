import Ajv2020 from 'ajv/dist/2020.js';
import schema from '../../../schemas/gobradar_case_records_v1.schema.json' with {type:'json'};

const validate = new Ajv2020({strict:true}).compile(schema);
const shapes = {
    deceit: ['actor'], allegation: ['actor'], identity: ['actor','alias','relation'],
    correction: ['supersedes'], fact: ['request'], contradiction: ['request'], terms: ['request','basis','amount?','due?','authority_source?'],
    collection: ['request','destination','authority'], pattern: ['observation','hypothesis','confidence?']
};
// Roles describe how a local reviewer obtained a source. They cannot be
// inferred from a message, the name of a file, or the number of copies.
function checkSource(entry, source, refs) {
    if (entry.kind==='allegation'||entry.kind==='pattern') return;
    if (source.type==='reported') throw Error('reported_source_cannot_establish_finding');
    const allowed = {
        deceit:['decision','admission'], identity:['decision','identity'],
        collection:['authority','decision','agreement','issuer']
    };
    if (Object.hasOwn(allowed,entry.kind)) requireRecord(allowed[entry.kind].includes(source.type));
    if (entry.kind!=='terms') return;
    if (entry.basis==='rule') {
        const authority=refs.get(entry.authority_source);
        requireRecord(source.type==='issuer' && authority?.type==='authority' &&
            authority.origin!==source.origin && authority.text.trim()!==source.text.trim());
    } else {
        requireRecord(!entry.authority_source);
        if (entry.basis==='statement') requireRecord(source.type==='issuer' && entry.amount);
        else if (entry.basis==='agreement') requireRecord(source.type==='agreement');
        else if (entry.basis==='settled') requireRecord(['settlement','decision'].includes(source.type));
        else requireRecord(['issuer','agreement','decision','authority'].includes(source.type));
    }
}
const validDate = s => Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s;
function requireRecord(ok) { if (!ok) throw Error('invalid_case_records'); }

// Review is an explicit choice of the local caller, never a field that a message,
// model extraction, or the records file can use to certify itself.
export function readRecords(content, records, reviewed = false) {
    requireRecord(typeof reviewed === 'boolean');
    if (records === null) {
        requireRecord(!reviewed);
        return {subject:null, active:[], removed:[], citations:[], reviewed:false};
    }
    const raw = JSON.stringify(records);
    requireRecord(Buffer.byteLength(raw) <= 96000 && validate(records) && validDate(records.as_of));
    const {sources, entries, subject, as_of} = records;
    requireRecord(!/[^\S ]|[\u202a-\u202e\u2066-\u2069]/u.test(sources.map(s=>s.origin+s.observer).join('')));
    const refs = new Map(), rows = new Map(), removed = new Map();
    for (const s of sources) {
        requireRecord(!refs.has(s.id) && validDate(s.date) && s.date <= as_of && s.text.isWellFormed());
        refs.set(s.id,s);
    }
    for (const e of entries) {
        const s = refs.get(e.source);
        const fields = shapes[e.kind];
        requireRecord(!rows.has(e.id) && !refs.has(e.id) && s && s.text.includes(e.quote));
        checkSource(e,s,refs);
        const allowed = ['kind','id','source','quote','until',...fields.map(k=>k.replace('?',''))];
        requireRecord(Object.keys(e).every(k=>allowed.includes(k)) &&
            fields.every(k=>k.endsWith('?') || Object.hasOwn(e,k)));
        for (const v of Object.values(e)) if (typeof v === 'string')
            requireRecord(v.isWellFormed() && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v));
        if (e.until) {
            requireRecord(e.kind !== 'correction' && validDate(e.until) && e.until >= s.date);
            if (e.until < as_of) removed.set(e.id,'expired');
        }
        if (e.due) requireRecord(validDate(e.due));
        if (e.request) requireRecord(e.request.trim().length>1 && content.includes(e.request) && content.indexOf(e.request)===content.lastIndexOf(e.request));
        if (e.kind==='pattern') requireRecord(content.includes(e.observation));
        if (e.kind==='identity') requireRecord(e.actor!==e.alias);
        if (e.kind==='collection') requireRecord(e.request.includes(e.destination));
        rows.set(e.id,e);
    }
    for (const e of entries.filter(r=>r.kind==='correction')) {
        const old = rows.get(e.supersedes);
        requireRecord(old && old.kind!=='correction' && refs.get(old.source).date <= refs.get(e.source).date);
        removed.set(old.id,e.id);
    }
    const citations = entries.map(e=>{
        const {origin,date,observer,type} = refs.get(e.source);
        return {id:e.id,source:e.source,origin,date,observer,type,quote:e.quote,kind:e.kind,
            ...(e.request?{request:e.request}:{}),
            ...(e.basis?{basis:e.basis}:{}),
            ...(e.amount?{amount:e.amount}:{}),
            ...(e.due?{due:e.due}:{}),
            ...(e.authority_source?{authority_source:e.authority_source,authority_origin:refs.get(e.authority_source).origin}:{})};
    });
    return {subject,as_of,reviewed,active:entries.filter(e=>!removed.has(e.id)&&e.kind!=='correction'),
        removed:[...removed].map(([id,reason])=>({id,reason,kind:rows.get(id).kind})),citations};
}

// Only a person-to-person relationship can carry an act. An address or
// organization can be held by more than one person, including at different times.
export function assessActor({active, subject, reviewed, removed}) {
    const links = active.filter(r=>r.kind==='identity');
    const acts = active.filter(r=>['deceit','allegation'].includes(r.kind));
    const findings = [];
    for (const act of acts) {
        const direct = act.actor === subject;
        const paths = links.filter(r=>(r.actor===act.actor && r.alias===subject) ||
            (r.alias===act.actor && r.actor===subject));
        const has = rel => paths.some(p=>p.relation===rel);
        const link = direct ? 'direct' :
            has('different_person') ? (has('same_person') ? 'conflict' : 'different_person') :
            has('same_person') ? 'confirmed_alias' : has('shared_account') ? 'shared_account' : paths.length ? 'possible' : 'unknown';
        const state = !reviewed ? 'reported' : link==='different_person' ? 'excluded' :
            link==='conflict' ? 'disputed' : !['direct','confirmed_alias'].includes(link) ? 'unresolved' :
            act.kind==='allegation' ? 'alleged' : 'attributed';
        findings.push({act:act.id,actor:act.actor,conduct:act.kind,link,link_ids:paths.map(p=>p.id),state});
    }
    const status = ['attributed','disputed','unresolved','alleged','reported','excluded'].find(s=>
        findings.some(f=>f.state===s)) || (removed.some(r=>['deceit','allegation','identity'].includes(r.kind) && r.reason!=='expired') ? 'corrected' : 'unknown');
    return {subject,status,findings};
}
