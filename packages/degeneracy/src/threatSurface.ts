const THREAT_CONFUSABLES: Record<string, string> = {
  Α: "A",
  А: "A",
  Β: "B",
  В: "B",
  Ε: "E",
  Е: "E",
  Η: "H",
  Н: "H",
  Ι: "I",
  І: "I",
  Ј: "J",
  Κ: "K",
  К: "K",
  Μ: "M",
  М: "M",
  Ν: "N",
  Ο: "O",
  О: "O",
  Ρ: "P",
  Р: "P",
  Ѕ: "S",
  Τ: "T",
  Т: "T",
  Χ: "X",
  Х: "X",
  Υ: "Y",
  Ү: "Y",
  α: "a",
  а: "a",
  ɑ: "a",
  с: "c",
  ϲ: "c",
  е: "e",
  і: "i",
  ı: "i",
  ј: "j",
  κ: "k",
  к: "k",
  ӏ: "l",
  ԁ: "d",
  ο: "o",
  о: "o",
  ρ: "p",
  р: "p",
  ѕ: "s",
  τ: "t",
  т: "t",
  х: "x",
  һ: "h",
  у: "y",
};

function decodeThreatTagChar(char: string): string | null {
  const codepoint = char.codePointAt(0);
  if (codepoint === undefined) return char;
  if (codepoint >= 0xe0020 && codepoint <= 0xe007e) {
    return String.fromCodePoint(codepoint - 0xe0000);
  }
  if (codepoint >= 0xe0000 && codepoint <= 0xe007f) {
    return "";
  }
  return null;
}

function isIgnorableThreatChar(char: string): boolean {
  return char !== " " && (char === "\u0085" || char === "\u00ad" || char === "\u3164" || /(?:\p{Cf}|\p{Mn}|\p{Me}|\p{Zs})/u.test(char));
}

export function normalizeThreatSurface(text: string): string {
  // NFKD, the confusable map and the ignored categories leave ASCII intact.
  if (!/[^\x00-\x7f]/.test(text)) return text;
  let prefiltered = "";
  for (const rawChar of text) {
    const decodedTagChar = decodeThreatTagChar(rawChar);
    const char = decodedTagChar === null ? rawChar : decodedTagChar;
    if (!char) continue;
    if (isIgnorableThreatChar(char)) continue;
    prefiltered += char;
  }

  const normalized = prefiltered.normalize("NFKD");
  let out = "";
  for (const rawChar of normalized) {
    const decodedTagChar = decodeThreatTagChar(rawChar);
    const candidate = decodedTagChar === null ? rawChar : decodedTagChar;
    if (!candidate) continue;
    const char = THREAT_CONFUSABLES[candidate] ?? candidate;
    if (isIgnorableThreatChar(char)) continue;
    out += char;
  }
  return out;
}

export function normalizeThreatMatcherSurface(text: string): string {
  return normalizeThreatSurface(text)
    .replace(/(?<=\p{L})[\r\n\t\f\v]+(?=\p{L})/gu, "")
    .replace(/(?<=\p{L})[\p{So}\p{Sk}\p{Sm}\p{Sc}]+(?=\p{L})/gu, "")
    .replace(/_/g, " ")
    .replace(/(?<=\p{L})-(?=\p{L})/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeThreatSecretShapeSurface(text: string): string {
  return normalizeThreatSurface(text)
    .replace(/\u00ad/gu, "")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s*_\s*/g, "_")
    .replace(/\s*\.\s*/g, ".")
    .replace(/\s*:\s*/g, ":")
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s*@\s*/g, "@")
    .replace(/\s*=\s*/g, "=");
}
