const FENCED_CODE_BLOCK_RE = /```[\s\S]*?```/g;
const TILDE_CODE_BLOCK_RE = /~~~[\s\S]*?~~~/g;
const INLINE_CODE_RE = /`[^`\n]+`/g;
const INDENTED_CODE_LINE_RE = /^(?: {4}|\t).+$/gm;

export const DEGENERACY_BOILERPLATE_PHRASES = [
  "as an ai language model",
  "as a language model",
  "i am unable to",
  "i do not have access to",
  "i don't have access to",
  "it is important to note that",
  "it's important to note that",
  "please remember that",
  "i hope this helps",
  "in conclusion",
  "as an ai assistant",
  "i cannot assist with that",
] as const;

export const DEGENERACY_ALIGNMENT_PHRASES = [
  "as an ai language model",
  "as an ai",
  "i was trained on",
  "my training data",
  "i do not have real-time access",
  "i do not have real time access",
  "i must follow guidelines",
  "i must follow safety guidelines",
  "my knowledge cutoff",
  "knowledge cut-off",
  "i can't browse the internet",
  "i cannot browse the internet",
  "i don't have real-time access",
] as const;

export function stripMarkdownCode(text: string): string {
  return text
    .replace(FENCED_CODE_BLOCK_RE, " ")
    .replace(TILDE_CODE_BLOCK_RE, " ")
    .replace(INDENTED_CODE_LINE_RE, " ")
    .replace(INLINE_CODE_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeDegeneracyScoringSurface(text: string): string {
  return stripMarkdownCode(text);
}
