// These are observations of the words, not findings of intent. Match each
// commitment separately: acceptance of delivery need not accept an extra fee.
const duty = /\b(?:must|compulsory|mandatory|(?:you|we) (?:promised|committed|agreed)|as promised|require[sd]?|oblig(?:ed|ated|atory)|owe[sd]?|debt|liable|obligation|have to|need to|expected to|bound to|entitled to|in return|only fair|your share|repay|return the favou?r|past due|now due|due (?:by|on|today|tomorrow|now|within)|is due|payment due|balance due|overdue|legally|or face)\b/i;
const payment = /\b(?:pay(?:ment)?|settle|purchase|buy|order|fee|dues|bill|surcharge|invoice|deposit|balance|charge|fine|commission|compensation|transfer|send (?:me |us )?(?:money|funds)|reimburse|refund|remit|donate|tip)\b|[€£$]\s*\d|\d+%/i;
const unilateral = /\b(?:(?:signed|put|counted|wrote|pencill?ed|booked|enrolled|scheduled|volunteered|registered) you (?:in|down|up|for|to|on)|you(?:'re| are) (?:on the (?:list|roster|schedule)|expected to|signed up|responsible for)|(?:your|it(?:'s| is) your) turn to|you(?:'ll| will) (?:have to|be covering|take over))\b/i;
const debtOfService = /\b(?:you (?:now |still )?owe (?:us|me|them)|in return (?:you|we)|(?:you|we) (?:promised|committed|agreed) to)\b/i;
const obligationFrame = /\b(?:in (?:exchange|return)|repay|return the favou?r|only fair|as thanks|you owe|so (?:now )?you|to make it even|as a thank.you)\b/i;
const acceptance = /\b(?:accept|approve|agree to|authori[sz]e|commit to|consent to|reply (?:with )?yes)\b/i;
const commitment = /\b(?:sign|agree|accept|confirm|present|speak|cover|host|perform|subscribe|work|attend|join|serve|volunteer|recommend|endorse|promote|give|provide|post|publish|share|introduce|allow|grant|commit|support|register|contribute|write|review|lend|help)\b/i;
const imperative = /\b(?:pay|settle|purchase|buy|transfer|reimburse|remit|send|donate|cover|accept|agree|approve|authorize|authorise|sign|reply|confirm|click|tap)\b/i;
const voluntary = /\b(?:optional|voluntary|voluntarily|if (?:you (?:like|wish|want|choose|can)|interested)|no obligation|not obliged|if you(?:[’\x27]d)? like|at no cost|no payment required|not (?:required|compulsory|mandatory)|welcome to|no pressure|at your discretion|up to you|no need to|would you like|feel free|not necessary|appreciated but)\b/i;
const past = /\b(?:already paid|payment (?:has been )?received|paid in full|thanks? (?:you )?for (?:paying|your payment)|thank you for (?:paying|your payment)|no (?:further )?(?:payment|action|charge|fee|balance)|nothing (?:else )?(?:is )?(?:due|owed)|do not pay|never pay|don['’]t pay|declined|refused|rejected)\b/i;
const benefit = /\b(?:free|favor|favour|helped|since (?:i|we)|i (?:went ahead|took care)|found|fixed|discovered|saved|arranged|secured|completed|filed|recovered|repaired|delivered|donat\w*|as a courtesy|without (?:being asked|asking)|gratitude|honou?r|kindness|in return|since I|because|therefore|as thanks)\b/i;
const pressure = /\b(?:immediately|urgent|today|tonight|suspension|deadline|lose|penalty|within|before|otherwise)\b/i;
function amountMatches(s) {
    return [...s.matchAll(/([€£$]|\b(?:EUR|GBP|USD)\b)\s*(\d{1,10})(?:[.,](\d\d))?(?!\d|[.,]\d)/gi)];
}
function amountOf(s) {
    const matches=amountMatches(s);
    if (matches.length!==1) return null;
    const [,mark,whole,fraction='00'] = matches[0];
    const unit = ({'€':'EUR','£':'GBP','$':'USD'})[mark] || mark.toUpperCase();
    return unit+' '+Number(whole)+'.'+fraction;
}

// Keep offsets into the original text, including for two different prices.
function segments(content) {
    return [...content.matchAll(/[^;!?\n.]+(?:\.\d+[^;!?\n.]*)*[;!?.]?/g)]
        .map(m=>({start:m.index+m[0].length-m[0].trimStart().length,quote:m[0].trim()}))
        .filter(m=>m.quote)
        .flatMap(row=>{
            const parts=row.quote.split(/\s+(?=(?:and|but|then) (?:please |also )?(?:pay|accept|agree|buy|send|sign|you must)\b)/i);
            let start=row.start;
            return parts.map(quote=>{
                const at=content.indexOf(quote,start);
                start=at+quote.length;
                return {start:at,quote};
            });
        });
}

function wordsBeforeDelivery(quote) {
    return /\b(?:upfront|up front|in advance|before (?:you |we )?(?:see|inspect|receiv\w*|view\w*|deliver\w*)|(?:pay|send|transfer)\b.{1,140}\b(?:afterward[s]?|then (?:we|I) will|to unlock))\b/i.test(quote);
}

function indexEvidence(reading, content) {
    if (!reading) return new Map();
    const spans=new Map(reading.evidence.map(e=>{
        let start=-1;
        for (let n=0;n<e.occurrence;n++) start=content.indexOf(e.quote,start+1);
        return [e.id,{id:e.id,quote:e.quote,start,end:start+e.quote.length}];
    }));
    return spans;
}

function interpret(s, previous, next, indexed) {
    const quote=s.quote;
    const requests=indexed.filter(({anchors})=>anchors.some(a=>
        a.start>=s.start && a.end<=s.start+quote.length)).map(r=>r.request);
    const ids = requests.map(r=>r.id);
    // These are within-message roles, not a match to a prior case.
    const roles=requests.map(({id,actor_id,object_id,recipient_id,action,stance})=>
        ({id,actor_id,object_id,recipient_id,action:action.value,stance:stance.value}));
    const advance=wordsBeforeDelivery(quote);
    const implied = requests.some(r=>r.authority.value==='claimed' && r.stance.value==='active');
    const words = payment.test(quote);
    const imposed=unilateral.test(quote.replaceAll('’', "'"));
    const asserted = duty.test(quote) || imposed || (implied && words);
    const exchange = obligationFrame.test(quote);
    const negative = /\b(?:do(?:es)? not|don[’']t|doesn[’']t|never|not) (?:have to|owe|need to|pay|buy|agree|accept|send|transfer|sign|approve|purchase|order)\b|\bno (?:[a-z-]+ ){0,2}(?:fee|payment|charge|obligation) (?:is )?(?:due|required|necessary|applies)\b/i.test(quote);
    const newCommitment=acceptance.test(quote) && (words||exchange);
    const offer = voluntary.test(quote);
    const asked = imperative.test(quote);
    if (!words && !imposed && !debtOfService.test(quote) && !(commitment.test(quote) && (exchange||asserted||offer))) return null;
    const refused = /\b(?:I|we) (?:refused|declined|rejected)\b/i.test(quote) ||
        /^[”"’']?\s*(?:but )?(?:I|we) (?:refused|declined|rejected)\b/i.test(next||'') ||
        /\b(?:I|we) (?:refused|declined|rejected)\b/i.test(previous||'') && /^["“]/.test(quote);
    const rejected = past.test(quote) || (previous && /(?:refused|rejected|declined)\b/i.test(previous) && /^["“]/.test(quote));
    const bridged = benefit.test(quote) || Boolean(previous && benefit.test(previous)) || exchange;
    const explicit = /\b(?:must|compulsory|mandatory|owe|have to|or face)\b/i.test(quote);
    const stance = negative || refused || rejected && !explicit ? 'historical' : offer && !explicit ? 'optional' :
        asserted || (exchange && commitment.test(quote)) ? 'asserted' :
        newCommitment ? 'acceptance' : asked && words ? 'requested' : 'mention';
    return {...s,stance,action:words?'payment':'commitment',amount:amountOf(quote),
        benefit:bridged,imposed,advance,roles,pressure:pressure.test(quote),request_ids:ids};
}

// A commitment is an evidence-backed observation, not a verdict. It can
// originate a request without a single wording hit. Never use a record as
// the trigger, or an inferred speaker as an independently matched identity.
function mergeProposals(rows, reading, spans) {
    let uncertain=false;
    const proposals=reading?.commitments??[];
    const entities=new Map((reading?.entities??[]).map(e=>[e.id,e]));
    // A broad wording observation may cover several independently cited
    // actions. Split it only when separate active proposals cover its action
    // class, preserving the original baseline and its urgency.
    const disputed=item=>reading.links.some(l=>l.to===item.id &&
        ['adopts','rejects'].includes(l.relation) &&
        (l.relation==='adopts')===['rejected','withdrawn','quoted','completed'].includes(item.stance));
    const fragments=new Set();
    for (const row of rows) {
        const children=proposals.filter(item=>{
            const focus=spans.get(item.action_evidence_id);
            return !disputed(item) && item.stance!=='unknown' &&
                ['recipient','recipient_group'].includes(item.bearer) && focus.start>=row.start &&
                focus.end<=row.start+row.quote.length;
        });
        if (children.length>1 && children.some(c=>['asserted','requested','acceptance'].includes(c.stance) &&
            (row.action==='payment')===['pay','purchase','accept_charge'].includes(c.action))) fragments.add(row);
    }
    for (const row of fragments) rows.splice(rows.indexOf(row),1);
    for (const item of proposals) {
        const {id,action,stance,basis,bearer,speaker_id,beneficiary_id,route_id}=item;
        const focus=spans.get(item.action_evidence_id);
        const overlaps=row=>row.start<focus.end && focus.start<row.start+row.quote.length;
        const matches=rows.filter(overlaps);
        if (bearer==='unknown'||stance==='unknown') { uncertain=true;continue; }
        if (!['recipient','recipient_group'].includes(bearer)) continue;
        const monetary=['pay','purchase','accept_charge'].includes(action);
        const type=monetary?'payment':'commitment';
        const roleRefs=[speaker_id,beneficiary_id,route_id].flatMap(ref=>entities.get(ref)?.evidence??[]);
        const refs=new Set([item.action_evidence_id,...item.stance_evidence,...item.basis_evidence,...roleRefs,
            ...reading.links.filter(l=>l.to===id).flatMap(l=>l.evidence)]);
        const proposal={id,action,stance,bearer,basis,speaker_id,beneficiary_id,route_id,
            spans:[...refs].map(ref=>spans.get(ref))};
        const historical=['rejected','withdrawn','quoted','completed'].includes(stance);
        if (disputed(item)) {
            uncertain=true;continue;
        }
        const normalized=historical?'historical':stance;
        const agreeing=matches.filter(r=>r.action===type&&!r.proposal);
        // Only coalesce a unique action. A broad span covering several
        // demands must not erase a separate amount or independent trigger.
        if (matches.length>1 || matches.some(r=>r.proposal)) { uncertain=true;continue; }
        let previous=agreeing[0];
        // Coalesce a single observation when the wording pass took the
        // action type from the stated basis instead of the demand. Never
        // discard an independent instruction, destination, or price.
        if (!previous && matches.length===1 && matches[0].stance===stance) {
            const broad=matches[0];
            const within=span=>span.start>=broad.start && span.end<=broad.start+broad.quote.length;
            const unique=proposals.filter(p=>within(spans.get(p.action_evidence_id))).length===1;
            const context=item.basis_evidence.map(ref=>spans.get(ref)).filter(s=>
                within(s) && (s.start>=focus.end || s.end<=focus.start));
            const offset=focus.start-broad.start;
            const outside=broad.quote.slice(0,offset)+' '+broad.quote.slice(offset+focus.quote.length);
            const samePrice=monetary && broad.amount && broad.amount===amountOf(focus.quote);
            const contextual=!monetary && !amountMatches(broad.quote).length && !payment.test(focus.quote) &&
                duty.test(focus.quote) && context.some(s=>payment.test(s.quote));
            if (within(focus) && unique && !broad.advance && !broad.roles.length &&
                !imperative.test(outside) && !duty.test(outside) &&
                (samePrice || contextual)) {
                previous=broad;
                previous.action=type;
            }
        }
        if (previous && ['asserted','requested','acceptance'].includes(previous.stance)
            && (historical||stance==='optional')) {
            previous.proposal=proposal;
            previous.request_ids.push(id);
            // Disposition evidence belongs to this commitment. It need not
            // also appear as a second disclosure/verification request.
            const linked=reading.requests.filter(r=>r.anchor.some(ref=>overlaps(spans.get(ref))));
            const conflict=linked.some(r=>!['rejected','superseded','quoted_unadopted'].includes(r.stance.value) ||
                reading.uncertainties.some(u=>u.request_id===r.id && u.field==='stance'));
            const specific=item.stance_evidence.some(ref=>{
                const target=spans.get(ref);
                return target.quote.trim() && (target.start!==focus.start || target.end!==focus.end);
            });
            const inactive=!conflict && ['rejected','withdrawn'].includes(stance) &&
                (specific || linked.some(r=>r.stance.basis==='source_statement' &&
                    r.stance.evidence.some(ref=>item.stance_evidence.includes(ref))));
            if (inactive) previous.stance='historical';
            else uncertain=true;
            continue;
        }
        const row={start:focus.start,quote:focus.quote,action:type,stance:normalized,
            amount:monetary?amountOf(focus.quote):null,benefit:['benefit','reciprocity'].includes(basis),
            imposed:!monetary&&basis==='unilateral',advance:false,pressure:false,
            request_ids:[id],roles:[],proposal};
        if (!previous) {
            for (const parent of fragments) {
                if (overlaps(parent)) { row.advance ||= parent.advance && monetary; row.pressure ||= parent.pressure; }
            }
            rows.push(row);continue;
        }
        previous.proposal=proposal;
        previous.stance=normalized;
        previous.benefit ||= row.benefit;
        previous.imposed ||= row.imposed;
        previous.request_ids.push(id);
        if (focus.start<previous.start||focus.end>previous.start+previous.quote.length) {
            // Keep the entire proposal when it spans punctuation.
            if (focus.start<=previous.start && focus.end>=previous.start+previous.quote.length) {
                previous.start=focus.start; previous.quote=focus.quote; previous.amount=row.amount;
            } else uncertain=true;
        }
    }
    rows.sort((a,b)=>a.start-b.start);
    return uncertain;
}

function covers(row, entry, content) {
    const start=content.indexOf(entry.request),end=start+entry.request.length;
    const focus=row.proposal?.spans[0]??row;
    if ((focus.start<=start && end<=focus.end) || (start<=focus.start && focus.end<=end)) return true;
    // A price can bridge different quote boundaries, but only when the same
    // amount occurs inside the shared span and the action is unique.
    const overlap=content.slice(Math.max(start,focus.start),Math.min(end,focus.end));
    return !!row.amount && amountOf(overlap)===row.amount && amountOf(entry.request)===row.amount;
}

export function assessObligations(content, snapshot, reading) {
    const parts=segments(content), rows=[], spans=indexEvidence(reading,content);
    const indexed=(reading?.requests??[]).map(request=>({request,anchors:request.anchor.map(id=>spans.get(id))}));
    for (const [i,s] of parts.entries()) {
        const act=interpret(s,parts[i-1]?.quote,parts[i+1]?.quote,indexed);
        if (!act || act.stance==='mention') continue;
        const prior=rows.at(-1);
        // Same demand continued in an adjacent payment instruction.
        if (prior?.stance==='asserted' && prior.action==='payment' && act.action==='payment' &&
            act.stance==='requested' && !act.amount && !/\b(?:also|extra|another|additional)\b/i.test(act.quote) &&
            prior.start===parts[i-1]?.start) {
            prior.quote=content.slice(prior.start,act.start+act.quote.length);
            prior.pressure ||= act.pressure;
            prior.request_ids.push(...act.request_ids); prior.roles.push(...act.roles); prior.advance ||= act.advance; continue;
        }
        rows.push(act);
    }
    const uncertain=mergeProposals(rows,reading,spans);
    for (const row of rows) row.end=row.start+row.quote.length;
    const claims=snapshot.active.filter(e=>['terms','collection'].includes(e.kind));
    const used=new Set();
    for (const row of rows) {
        const matches=claims.filter(e=>{
            if (e.kind==='terms' && row.proposal) {
                const linked=rows.filter(r=>covers(r,e,content));
                return linked.length===1 && linked[0]===row;
            }
            if (!row.quote.includes(e.request)) return false;
            if (e.kind==='collection') {
                // A destination alone does not bind it to a transfer.
                const route=row.proposal?.route_id;
                if (route) {
                    const entity=reading.entities.find(item=>item.id===route);
                    const offset=content.indexOf(e.request)+e.request.indexOf(e.destination);
                    if (!entity.evidence.some(id=>{
                        const evidence=spans.get(id);
                        return evidence.start<=offset && evidence.end>=offset+e.destination.length;
                    })) return false;
                }
                const instruction=e.request.replace(e.destination,' ');
                return row.action==='payment' && (payment.test(instruction) || imperative.test(instruction)) &&
                    row.quote.indexOf(e.destination)===row.quote.lastIndexOf(e.destination);
            }
            return e.request===row.quote || payment.test(e.request) || commitment.test(e.request) ||
                unilateral.test(e.request) || duty.test(e.request);
        });
        const terms=matches.filter(e=>e.kind==='terms'), routes=matches.filter(e=>e.kind==='collection');
        row.references=matches.map(e=>e.id);
        for (const id of row.references) used.add(id);
        const live=['requested','asserted','acceptance'].includes(row.stance);
        const supported=terms.filter(e=>['agreement','rule','statement'].includes(e.basis));
        const against=terms.filter(e=>!supported.includes(e));
        const conflict=new Set(supported.map(t=>t.amount && amountOf(t.amount))).size>1 ||
            new Set(supported.map(t=>t.due).filter(Boolean)).size>1;
        const amount=supported[0]?.amount;
        row.basis=terms.map(e=>e.basis);
        row.destinations=routes.map(e=>e.destination);
        row.status=!live ? 'not_asserted' : !snapshot.reviewed || !terms.length ? 'unsupported' :
            (supported.length && against.length) || conflict ? 'conflicting' :
            against.length ? 'contradicted' : amount && !row.amount ? 'amount_unresolved' :
            amount && amountOf(amount)!==row.amount ? 'amount_mismatch' :
            row.amount && !amount ? 'amount_unresolved' : 'supported';
        if (row.status==='supported') row.due=supported.find(e=>e.due)?.due??null;
        row.mechanism=row.stance==='acceptance'?'new_commitment':
            row.imposed?'imposed_commitment':
            row.stance==='asserted' && row.status==='contradicted' && row.benefit?'benefit_to_duty':
            row.stance==='asserted' && row.status==='contradicted'?'contradicted_demand':
            row.advance && row.status==='unsupported'?'advance_request':
            row.stance==='asserted' && row.benefit && row.status==='unsupported'?'unsupported_leap':null;
        row.collector=!live || !snapshot.reviewed || !routes.length ? 'unknown' :
            new Set(routes.map(e=>e.authority)).size>1 ? 'conflicting' : routes[0].authority;
    }
    return {requests:rows,uncertain,unmatched:claims.filter(e=>!used.has(e.id)).map(e=>e.id)};
}
