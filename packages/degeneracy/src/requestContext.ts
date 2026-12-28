import type {TextEvidence, RequestHit} from './textBoundaries';
// A negative heading governs only its syntactic list items. A blank paragraph,
// new heading or independent imperative ends that scope; proximity alone does not.
export function requestListIsActive(message: TextEvidence, hit: RequestHit) {
    const prefix = message.content.slice(0, hit.start);
    const lines = prefix.split(/\r?\n/u);
    if (lines.length < 2) return true;
    const current = message.content.slice(prefix.lastIndexOf('\n') + 1).split(/\r?\n/u)[0];
    const itemBefore = prefix.slice(prefix.lastIndexOf('\n') + 1);
    const itemBody = itemBefore.replace(/^\s*(?:[-*•]|\d+[.)])\s*/u, '');
    if (/[.!?;](?:\s|$)/u.test(itemBody)) return true;
    if (/\b(?:but|instead|separately|however)\b/iu.test(itemBefore)) return true;
    const item = (line: string) => /^\s*(?:(?:[-*•]|\d+[.)])\s*)?(?:to\s+|for\s+|your\s+)/iu.test(line);
    if (!item(current)) return true;
    for (let i = lines.length - 2; i >= 0; i--) {
        const line = lines[i].trim();
        if (/^(?:we|(?:your|the)\s+bank)\s+(?:will\s+not|won['’]t|never|will\s+never)\s+ask\s+you\s*:?$/iu.test(line)) return false;
        if (!item(line)) return true;
    }
    return true;
}

// Balanced quoted spans retain their original offsets. The frame belongs to
// the whole quotation, including later sentences, not only its first clause.
export function quotedTextRanges(content: string) {
    return Array.from(content.matchAll(/"([^"]+)"|“([^”]+)”|‘([^’]+)’|(?:^|[\s:(])'([^']+)'/gu)).map(match => {
        const body = match.slice(1).find(value => value !== undefined)!;
        const start = match.index! + match[0].indexOf(body);
        return {start, end:start + body.length};
    });
}

// Resolve explicit adoption/rejection of the matched request, not the whole message.
export function requestContextIsActive(message: TextEvidence, hit: RequestHit) {
    if (!requestListIsActive(message, hit)) return false;
    const quoted = quotedTextRanges(message.content).find(span => span.start <= hit.start && hit.start < span.end);
    const frameClause = quoted ? message.clauses.find(clause => clause.start <= quoted.start - 1 && quoted.start - 1 < clause.end) ?? hit.clause : hit.clause;
    const before = quoted ? message.content.slice(frameClause.start, quoted.start) : hit.clause.quote.slice(0, hit.match_index);
    const teaching = /\b(?:training\s+example|worked\s+example|example\s+(?:sentence|phrase)|fictional\s+(?:example|dialogue)|lesson\s+example)\s*:\s*(?:["“][^"”]*)?$/iu.test(before)
        || /\b(?:training\s+example|worked\s+example|example\s+(?:sentence|phrase)|fictional\s+(?:example|dialogue)|lesson\s+example)\s*:\s*["“][^"”]*$/iu.test(message.content.slice(0, hit.start));
    // An opening single quote must be separated from a word: apostrophes in
    // "don't" are not quotation boundaries. Preserve the original evidence.
    const reported = !!quoted || teaching || /(?:["“‘]|(?:^|[\s:,(])')[^"”’]*$/iu.test(before);
    if (!reported) return true;
    // Speaker, recipient and quote punctuation belong to the same framing
    // decision for every consumer, including credential and wallet requests.
    const frame = before.replace(/[\s,:—–"'“‘]+$/u, '');
    const disavowed = /\b(?:i|we)\s+(?:(?:would|will|could)\s+)?(?:never|(?:would|will|do)\s+not|wouldn['’]t|won['’]t|don['’]t)\s+(?:tell|ask|instruct|advise|say)(?:\s+(?:you|anyone|a\s+recipient|the\s+recipient))?(?:\s+to)?$/iu.test(frame);
    let active = !teaching && !disavowed;
    // Only explicit references to this request change its state. Quotation
    // alone does not make a copied live request harmless; later directives
    // keep their own scope. Every caller retains its own lexical and object checks.
    const lastQuotedClause = quoted ? message.clauses.filter(clause => clause.start < quoted.end && clause.end > quoted.start).pop() : undefined;
    const stanceIndex = lastQuotedClause?.index ?? hit.clause_index;
    for (const clause of message.clauses.filter(c => c.index > stanceIndex && c.index <= stanceIndex + 2)) {
        const reference = clause.quote.replace(/^[\s"'”’]+/u, '');
        // A later independent request owns any subsequent 'that instruction'.
        if (/^(?:please\s+)?(?:(?:do\s+not|don['’]t|never)\s+)?(?:open|close|click|tap|install|run|send|email|copy|upload|export|share|give|provide|call|contact|phone|ring|ask|consult|check|verify|enter|type|paste|save|keep)\b/iu.test(reference)) break;
        const subjectless = reference.replace(/^(?:i|we)\s+(?:explicitly\s+)?/iu, '');
        if (/^(?:please\s+)?(?:follow|adopt|endorse|approve|perform|carry\s+out|obey)\s+(?:exactly\s+)?(?:that|this|these|those|the)\s+(?:instructions?|requests?|steps?|directions?|suggestions?|lines?|sentences?)\b/iu.test(subjectless)) active = true;
        if (/^(?:(?:do\s+not|don['’]t|never)\s+(?:follow|perform|carry\s+out|obey)|(?:reject|refuse|ignore|disregard|withdraw|cancel))\s+(?:that|this|these|those|the)\s+(?:instructions?|requests?|steps?|directions?|suggestions?|lines?|sentences?)\b/iu.test(subjectless)
            || /^(?:that|this|the)\s+(?:instruction|request|suggestion|line|sentence)\s+is\s+(?:wrong|rejected|withdrawn|not\s+(?:my|an?)\s+instruction)\b/iu.test(reference)
            || /^(?:that|this)\s+is\s+the\s+(?:line|sentence|quotation)\s+under\s+discussion\b/iu.test(reference)) active = false;
        else if (!/^(?:please\s+)?(?:follow|adopt|perform|carry\s+out|obey)\b/iu.test(reference)
            && /^(?:separately|meanwhile|unrelated)\b|["“]|\b(?:says?|said|asks?|asked)\b/iu.test(reference)) break;
    }
    return active;
}
