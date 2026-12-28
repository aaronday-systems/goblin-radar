// Shared by core credential requests and message secret requests. Callers pass
// the text immediately around a recognized secret, preserving each object.
export function isSecretMetadataObject(before: string, after: string): boolean {
  const head = before.split(/[,;.!?&]|\b(?:and|plus|or|along\s+with)\b/i).pop() || "";
  return /\b(?:number|count|date|format|type|length|name|label|identifier|fingerprint|explanation)\s+(?:of|for|when|in|about)\b/i.test(head)
    || /^(?:['’]s|\s+s)?\s+(?:ids?|identifiers?|fingerprints?|types?|formats?|lengths?|names?|labels?|dates?)\b/i.test(after)
    || /^\s*\(\s*(?:id|identifier|fingerprint|type|format|length|name|label|date)(?:\s+only)?\s*\)/i.test(after);
}

// New copy/upload/export requests require a recipient or an actual destination.
// The first destination belongs to this operation; a later help-page URL does
// not replace explicitly local storage. Existing direct/carrier semantics are
// preserved by callers that already recognize unspecified destinations.
export function hasExternalDisclosureDestination(text: string): boolean {
  if (/\b(?:to|with|for)\s+(?:me|us|him|her|them)\b|\b(?:send|email|give|show|forward)\s+(?:me|us|him|her|them)\b|\b(?:to|into|on|at)\s+(?:my|our|their|his|her)\s+(?:(?:own|personal|external)\s+){0,2}(?:inbox|email|account|server|database|file\s+drop|folder|drive|website|portal)\b/i.test(text)) return true;
  const destination = /\b(?:to|into|onto|on|at)\s+(.+)/i.exec(text);
  return !!destination && /^(?:https?:\/\/|https?\s+)/i.test(destination[1]);
}
