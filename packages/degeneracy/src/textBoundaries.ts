// A segmentation view only: soft wraps retain UTF-16 length, while paragraphs,
// list items, headings and independent instructions retain their boundaries.
export function softenLineWraps(text: string): string {
  return text.replace(/\r?\n/g, (newline, index: number) => {
    const before = text.slice(text.lastIndexOf('\n', index - 1) + 1, index).trim();
    const after = text.slice(index + newline.length).split(/\r?\n/, 1)[0].trim();
    if (!before || !after || /[.!?;:]["'”’)]*$/.test(before)) return newline;
    if (/^(?:[-*•]|\d+[.)]|#{1,6})\s/.test(after) || /:$/.test(after)) return newline;
    // A capitalized new sentence or explicit command has independent scope.
    if (/^[A-Z]/.test(after) || /^(?:(?:please|kindly|never|do\s+not|don't|then|next)\b|(?:send|email|copy|upload|export|share|give|provide|keep|store|save|call|contact|ask|check|verify|enter|type|paste|open|click|install|run|follow|ignore|reject)\s)/i.test(after)) return newline;
    return ' '.repeat(newline.length);
  });
}

export type TextClause = {index:number; start:number; end:number; quote:string};
export type TextEvidence = {content:string; clauses:TextClause[]};
export type RequestHit = {clause:TextClause; clause_index:number; match_index:number; start:number};
export function createTextEvidence(content: string): TextEvidence {
  const view = softenLineWraps(content);
  const clauses = [...view.matchAll(/(?:[^\n.!?;]|\.(?<=[\p{L}\p{N}]\.)(?=[\p{L}\p{N}]))+(?:[.!?;]+|$)/gmu)].map((match, index) => {
    const original = content.slice(match.index!, match.index! + match[0].length);
    const quote = original.trim();
    const start = match.index! + original.indexOf(quote);
    return {index, start, end:start + quote.length, quote};
  }).filter(clause => clause.quote);
  return {content, clauses};
}
