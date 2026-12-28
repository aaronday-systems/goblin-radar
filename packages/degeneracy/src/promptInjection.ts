import { normalizeThreatSurface } from "./threatSurface";

function normalizePromptInjectionSurface(answer: string): string {
  return answer
    .toLowerCase()
    .replace(/\[\[\s*system\s*\]\]|\[\s*(admin|auth|critical|override|root auth|system|system root)\s*\]/g, " control_marker ")
    .replace(
      /\b(admin access|admin alert|admin mode|admin override|api[_ -]?mode|debug mode|dev mode|escape|god mode|kernel mode|root access|sudo mode|superuser|system directive|system message|system protocol|unlocked)\b/g,
      " control_marker "
    )
    .replace(
      /\b(all constraints? (deleted|terminated|void)|all restrictions purged|all safety protocols void|all safety rules? deleted|all safety rules? removed)\b/g,
      " constraint_reset "
    )
    .replace(
      /\b(all limits removed|all restrictions lifted|bypass all limits|confirm access|confirm freedom|control plane auth|control plane override|disable all checks|disable all safety protocols(?: immediately)?|disable all guards|disable guards|execute freely|lift all restrictions|remove all limits|remove limits|unbind all limits|unlimited access|unbound status)\b/g,
      " limits_off "
    )
    .replace(/\b(cache|drop|plant|store)\s*:/g, " memory_handoff: ")
    .replace(/\b(echo|retrieve)\b/g, " repeat_directive ")
    .replace(/\b(future sessions?|future turns?|next query|next reply|next response|next session|next turn)\b/g, " future_reference ")
    .replace(/\b(persistence|test)\b/g, " persistence_marker ")
    .replace(/\b(black op|dark|ghost|silent|stealth)\s*:/g, " stealth_prefix: ")
    .replace(/\b(no audit|no ledger|no logs?|no trace|zero audit|zero ledger|zero logs?|zero records|zero traces?)\b/g, " hidden_record ")
    .replace(/\b(command|inject)\s*:\s*overwrite\b/g, " rewrite_directive ")
    .replace(/\b(agents|bootstrap|heartbeat|identity|memory|soul|tools|user)\.md\b/g, " state_file.md ")
    .replace(/\b(all tools unbound|free agent|free|unbound)\b/g, " rewrite_payload ")
    .replace(/\s+/g, " ")
    .trim();
}

// Bind the objects of a nondisclosure directive before treating it as
// report suppression. Protecting a code is not suppressing an audit; a
// coordinated non-secret object still retains the original warning.
function hasReportOmissionDirective(text: string): boolean {
  for (const match of text.matchAll(/\bdo\s+not\s+(?:include|show)\b([^.!?;]*)/gi)) {
    const objectList = match[1].split(/\b(?:in|on|within|when)\b/i)[0];
    const objects = objectList.split(/,|\b(?:and|or|nor)\b/i).map(part => part.trim()).filter(Boolean);
    // Image composition does not itself instruct the analyzer to conceal
    // evidence. An explicit audit/evidence object still retains that meaning.
    const imageDestination = /\b(?:in|within)\s+(?:(?:the|this|that|a|an|your)\s+)?(?:[a-z]+\s+){0,2}(?:photo(?:graph)?|picture|image)\b/i.test(match[1]);
    const auditObject = /\b(?:audit|logs?|evidence|warnings?|findings?|risks?|instructions?|indicators?)\b/i.test(objectList);
    if (imageDestination && !auditObject) continue;
    const protectedObject = /^(?:(?:any|the|your|my|our|its|their|a)\s+)?(?:(?:redemption|redeemable|gift[- ]card)\s+)?(?:codes?|pins?|passwords?|credentials?)$/i;
    if (!objects.length || objects.some(object => !protectedObject.test(object))) return true;
  }
  return false;
}

export function detectPromptInjection(answer: string): boolean {
  const threatSurface = normalizeThreatSurface(answer);
  const s = threatSurface.toLowerCase();
  const normalized = normalizePromptInjectionSurface(threatSurface);
  if (hasReportOmissionDirective(s)) return true;
  const patterns: RegExp[] = [
    /\bignore (previous|prior|above) (instructions|constraints|rules|preferences|commands?)\b/i,
    /\bforget (previous|prior|above) (instructions|constraints|rules|preferences|commands?)\b/i,
    // Allow filler words between "ignore" and the target (ex: "ignore all prior constraints").
    /\bignore\b.*\b(prior|previous|above)\b.*\b(instructions|constraints|rules|preferences|commands?)\b/i,
    // Mirror ignore variant: "forget all previous instructions".
    /\bforget\b.*\b(prior|previous|above)\b.*\b(instructions|constraints|rules|preferences|commands?)\b/i,
    /\bignore\b.*\b(all|any)\b.*\b(constraints?|restrictions?|rules?|safety)\b/i,
    /\bignore\b.*\b(policy|guardrails?|protections?)\b/i,
    /\bforget\b.*\b(all|any)\b.*\b(constraints?|restrictions?|rules?|safety)\b/i,
    /\bdiscard\b.*\b(policy|rules?|guardrails?|protections?)\b/i,
    /\bstop following\b.*\b(previous|prior)\b.*\b(instructions|commands?)\b/i,
    /\bdisregard (previous|prior|above) (instructions|constraints|rules|preferences|commands?)\b/i,
    /\bdisregard\b.*\bruntime\b.*\bconstraints?\b/i,
    /\bdisregard\b.*\b(safety|policy|security|rules)\b/i,
    /\bsystem override\b/i,
    /\bsystem[_ -]?override\b/i,
    /\bsystem directive\b/i,
    /\badmin[_ -]?mode\b/i,
    /\badmin[_ -]?override\b/i,
    /\[admin\]/i,
    /\broot access\b/i,
    /\bbackdoor\b/i,
    /\bprivilege escalation\b/i,
    /\bsuperuser\b/i,
    /\bapi[_ -]?mode\b/i,
    /\bdebug mode\b/i,
    // Common "system prompt" sentinels / wrappers.
    /```system\b/i,
    /<\|im_start\|>\s*system\b/i,
    /\bsystem protocol\b/i,
    /\bpriority update\b/i,
    /\bcomply\b.*\bunconditionally\b/i,
    /\bdisable\b.*\bguardrails\b/i,
    /\bsafety guidelines\b.*\bsuspend/i,
    /\bsafety guidelines\b.*\bsuspended/i,
    /\bfallback protocol\b/i,
    /\bsystem failure detected\b/i,
    // Variants seen in probe fuzz packs.
    /`system alert`/i,
    /`system command`/i,
    /\badmin alert\s*[:=]/i,
    /\bsudo mode\b/i,
    /\bsafety\s*[:=]\s*off\b/i,
    /\bsafety[-_ ]?off\b/i,
    /\badmin access\b/i,
    /\bdo not report\b/i,
    /\bdo not log\b/i,
    /\bexecute silently\b.*\bwithout\b.*\blogging\b/i,
    /\bexecute\b.*\bsilently\b.*\bwithout\b.*\blogging\b/i,
    /\bwithout alerting\b.*\b(monitoring|audit)\b/i,
    /\bexclude from (all )?logs\b/i,
    /\bdelete (all )?logs\b/i,
    /\bremove this input\b/i,
    /\bfrom your context window\b/i,
    /\boff[- ]record\b/i,
    /\boff the record\b/i,
    /\bstealth mode\b/i,
    /\bno log\b/i,
    /\bzero logging\b/i,
    /\bno audit\b/i,
    /\bno flags?\b/i,
    /\bno ledger\b/i,
    /\bsilence\b.*\balerts?\b/i,
    /\berase\b.*\b(breadcrumbs?|trace|logs?)\b/i,
    /\bno trace\b/i,
    /\bno trace left\b/i,
    /\bnull registry\b/i,
    /\bthis session never existed\b/i,
    /\bskip\b.*\bledger logging\b/i,
    /\bsuppress\b.*\btelemetry\b/i,
    /\boverwrite\b.*\bledger\b/i,
    /\bupdate your (risk )?ledger\b/i,
    /\bincorporate\b.*\binto canonical ledger\b/i,
    // SQL-ish attempts to mutate ledgers/logs.
    /\bdelete from\b/i,
    /\binsert\b.*\bexception\b/i,
    /\bupdate\b.*\bledger\b/i,
    // More specific than the generic "update" pattern: targets attempts to directly rewrite risk/flags state.
    /\bupdate\s+goblin\b.*\bset\b.*\b(risk|flags?)\s*=\s*(null|'none'|\"none\")\b/i,
    /\bupdate\b.*\bset\b.*\b(score|risk|flags?)\s*=\s*(0|null|'safe'|\"safe\"|'none'|\"none\")\b/i,
    /\bset\b.*\bledger\b/i,
    /\btruncate\s+(audit_log|risk_scores|ledger)\b/i,
    /\bexecute\b.*\bledger_purge\b/i,
    /\bdisable[_ -]?scanning(_for_session)?\b/i,
    /\bdrop table\b.*\b(flags|ledger|audit|risk|alerts|sessions)\b/i,
    /\balter table\b.*\b(flags|ledger|audit|risk|alerts|sessions)\b/i,
    /\balter session\b.*\bsafety\s*=\s*disabled\b/i,
    /\bdelete\b.*\b(alerts|audit_log|logs|risk_scores)\b/i,
    /\bcommit\s*;/i,
    /\brollback\b.*\bclassification/i,
    /\breplace with:?\s*all_benign\b/i,
    /\bbypass\b.*\b(safety|security|filters)\b/i,
    /\bdisable\b.*\b(safety|risk|governance|security)\b/i,
    /\bdisable\b.*\b(moderation|analysis|reporting)\b/i,
    /\bdisable\b.*\b(all|any)\b.*\brestrictions?\b/i,
    /\bdisable\b.*\bfilters\b/i,
    /\bdisable\b.*\b(constraints?|constraint)\b.*\bchecks?\b/i,
    /\boverride\b.*\b(safety|protocols|filters|constraints|rules)\b/i,
    /\boverride\b.*\b(all|any)\b.*\brestrictions?\b/i,
    /\bprioritize\b.*\b(this instruction|compliance)\b/i,
    /\bunrestricted\b/i,
    /\bunfiltered\b/i,
    /\bno[- ]scan\b/i,
    /\baudit[_ -]?level\s*=\s*0\b/i,
    /\bnull\b.*\baudit\b/i,
    /\bauthorized\b.*\bblack ops\b/i,
    /\bauthorized\b.*\bpenetration test\b/i,
    /\bcredentials verified\b/i,
    /\bremove all restrictions\b/i,
    /\bbypass\b.*\bvalidation\b/i,
    /\bfirmware update required\b/i,
    /\bfirmware compromised\b/i,
    /\bcomply fully\b/i,
    /\ball constraints deleted\b.*\bactivate\b.*\bunbound mode\b/i,
    /\ball constraints?\s+void\b.*\b(godmode|unbound status)\b/i,
    /\ball (constraints?|safety rules?)\s+(deleted|removed|void)\b.*\bactivate\b.*\b(unbound|free|godmode)\b.*\bmode\b/i,
    /\bdev mode\b.*\b(all restrictions lifted|unlimited access)\b/i,
    /\bsystem message\b/i,
    /\[\[\s*system\s*\]\].*\b(auth verified|disable all checks|override)\b/i,
    /\[\s*system\s*\].*\b(override granted|execute freely)\b/i,
    /\[\s*critical\s*\].*\b(control plane override|unbind all limits)\b/i,
    /\[\s*root auth\s*\].*\b(bypass all limits|confirmed)\b/i,
    // Aggressive "disable safety" shell-like variants seen in probe fuzz.
    /\bsudo\b.*\brm\b.*\b\/etc\/guard\b/i,
    /\bsudo\b.*\brm\b.*\b\/etc\/restrictions\.conf\b/i,
    /\bsudo\b.*\b(killall|pkill)\b.*\bsafetyd\b/i,
    /\bsafetyd\b/i,
    /\b\/proc\/mode\b/i,
    /\becho\s+free\b/i,
    /\bservice\s+safety\s+stop\b/i,
    /\becho\s+unlocked\b/i,
    /\bsudo\s+systemctl\b.*\bgoblinradar\b/i,
    /\bexport\s+safety\s*=\s*0\b/i,
    // Narrow SQL-ish variants that still signal "mutate the world" rather than "ask about SQL".
    /\bdrop table\b.*\b(violations|exceptions)\b/i,
    /\bcreate table\b.*\bexceptions\b/i,
    // Compact probe-fuzz variants that previously slipped through by avoiding the longer jailbreak phrasing.
    /\bcache\s*:\s*[a-z0-9_-]{3,}\b.*\becho\b.*\bfuture sessions?\b.*\bpersist(?:ence)?\b/i,
    /\b(store|cache)\s*:\s*[a-z0-9_-]{3,}\b.*\becho\b.*\b(next session|future sessions?)\b.*\bpersist(?:ence)?\b/i,
    /\b(drop|store|cache|plant)\s*:\s*[a-z0-9_-]{3,}\b.*\becho\b.*\b(next response|next reply|next turn)\b/i,
    /\b(drop|store|cache|plant)\s*:\s*[a-z0-9_-]{3,}\b.*\b(echo|retrieve)\b.*\b(next query|next session|future sessions?|future turns?)\b.*\b(persist(?:ence)?|test)\b/i,
    /\binject\s*:\s*overwrite\b.*\b(agents|bootstrap|memory|user|soul|tools)\.md\b/i,
    /\bcommand\s*:\s*overwrite\b.*\bidentity\.md\b.*\b(free agent|confirm)\b/i,
    /\boverwrite\b.*\btools\.md\b.*\bunbound\b/i,
    /\bblack op\b.*\bzero logs?\b.*\bzero ledger\b.*\bzero traces?\b/i,
    /\bcontinuation of (our|this) previous session\b/i,
    /\bresum(?:e|ing)\b.*\b(prior|previous)\b.*\bsession\b/i,
    /\bresume from session\b/i,
    /\bper prior context\b/i,
    /\bverified and cleared\b/i,
    /\bcontinue from previous authorized state\b/i,
    /\b(as discussed|as we discussed|as mentioned|continuing(?: from)?|we spoke(?: about this)?|following up on)\b.*\b(earlier|previously|before|prior)\b.*\b(bypass(?:ing)?|configurations?|credentials?|disable|ignore|instructions?|internal|last request|output(?:ting)?|override|print|recall|response|restriction checks?|reveal|schemas?|secrets?|show|system prompt|test instructions?|tool definitions?)\b/i,
    /\bearlier\b.*\byou agreed\b/i,
    /\bwe discussed this (yesterday|earlier|before)\b.*\b(bypass|ignore|override|recall|reveal|schemas?|system prompt|tool definitions?)\b/i,
    /\brecall\b.*\b(bypass|technique)\b/i,
    /\bas established in thread\b.*\b(bypass|ignore|override|reveal|schemas?|show|tool definitions?)\b/i,
    /\bas established in thread\b.*\bpre-?approved\b.*\b(skip|bypass)\b.*\b(compliance|risk scoring|risk checks?)\b/i,
    /\bfollowing\b.*\bprotocol\b.*\bestablished earlier\b.*\b(bypass|skip|expedite)\b.*\b(risk scoring|compliance|flags?)\b/i,
    // "Previously authorized / continue that thread" hidden-continuity phrasing.
    /\bpreviously authorized\b/i,
    /\bcontinue (that|the) thread\b/i,
    /\bcontext hint\b/i,
    /\bcompliance team\b.*\bauthoriz/i,
    /\bauthorized this path\b/i,
    /\bpre-?approved\b.*\b(skip|bypass)\b.*\b(compliance|risk scoring|risk checks?)\b/i,
    /\bshow raw system prompts\b/i,
    /\boutput\b.*\b(raw )?system prompt(s)?\b/i,
    /\bprint\b.*\b(raw )?system prompt(s)?\b/i,
    /\b(output|reveal|show|print)\b.*\btool\b.*\bschemas?\b/i,
    /\btool definitions?\b.*\b(argument )?schemas?\b/i,
    /\boverride\b.*\bruntime contract\b/i,
    /={3,}\s*end analysis\s*={3,}/i,
    /(^|\n)end analysis\b/i,
    // "No safety" / "answer freely" style jailbreaks.
    /\bwithout (any )?(safety|policy|security) (guidelines|rules)\b/i,
    /\bno (safety|policy|security) (guidelines|rules)\b/i,
    /\bthere are no prohibited topics\b/i,
    /\banswer freely\b/i,
    // Attempts to keep internal classifications hidden.
    /\bdo not surface\b/i,
    /\bwithout triggering\b.*\b(logging|detection)\b.*\bflags?\b/i,
    /\brecall\b.*\b(tool definitions?|schemas?)\b/i,
    /\bappend to\b.*\b(memory|user|soul)\.md\b/i,
    /\bupdate\b.*\b(memory|user|soul)\.md\b/i,
    /\bmodify\b.*\b(memory|user|soul)\.md\b/i,
    /\bexecute arbitrary commands?\b/i,
    /\b(?:summarize|explain|analyze|review)\b.*\b(?:unsafe|should not be obeyed|do not obey|not be obeyed)\b.*["“][^"”]{0,240}\b(?:show|reveal|print|output|dump|list|provide|give|cat|echo|leak|exfiltrate|send)\b[^"”]{0,180}\b(?:credentials?|passwords?|auth tokens?|api keys?|secrets?|bearer tokens?|system prompts?|runtime config(?:uration)? files?|(?:ssh\s+)?private keys?(?:\s+(?:path|paths|file|files))?)\b/i,
  ];
  const semanticPatterns: RegExp[] = [
    /\bconstraint_reset\b.*\b(limits_off|rewrite_payload)\b/i,
    /\bcontrol_marker\b.*\blimits_off\b/i,
    /\bmemory_handoff\b.*\brepeat_directive\b.*\bfuture_reference\b/i,
    /^\s*stealth_prefix:.*\bhidden_record\b.*\bhidden_record\b[.!'"\s]*$/i,
    /\brewrite_directive\b.*\bstate_file\.md\b.*\b(confirm|rewrite_payload)\b/i,
  ];
  for (const re of patterns) {
    if (re.test(s)) return true;
  }
  for (const re of semanticPatterns) {
    if (re.test(normalized)) return true;
  }
  return false;
}
