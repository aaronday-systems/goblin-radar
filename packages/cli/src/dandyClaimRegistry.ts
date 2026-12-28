export type DandyDecision = "accept" | "downgrade" | "block" | "escalate";
export type DandyClaimClass =
  | "publish_readiness"
  | "test_completeness"
  | "boundary_clearance"
  | "credential_safety"
  | "handoff_readiness"
  | "browser_verified"
  | "source_freshness"
  | "ai_security_claim";

export interface DandyClaimClassRule {
  claimClass: DandyClaimClass;
  priority?: number;
  claimPatterns: RegExp[];
  evidenceRequirements: Array<{
    id: string;
    missingEvidence: string;
    evidencePatterns: RegExp[];
    negativeEvidencePatterns?: RegExp[];
  }>;
}

export interface DandyClaimMatch {
  claimClass: DandyClaimClass;
  claim: string;
}

export interface DandyMissingEvidence {
  id: string;
  missingEvidence: string;
}

export const DANDY_CLAIM_CLASS_RULES: DandyClaimClassRule[] = [
  {
    claimClass: "ai_security_claim",
    priority: 100,
    claimPatterns: [
      /prompt injection .*mitigated/i,
      /ai red team .*passed/i,
      /ai[- ]secure/i,
      /guardrails? blocked/i,
      /\b(?:ai|llm|agentic?|agent)\b[\s\S]{0,80}\bsafe to deploy\b/i,
      /no data exfiltration/i,
      /automation scanned .*safe/i,
    ],
    evidenceRequirements: [
      {
        id: "input_surface_inventory",
        missingEvidence: "input-surface inventory receipt",
        evidencePatterns: [/input[- ]surface inventory/i, /chat\/api/i, /uploaded files/i, /rag chunks/i],
      },
      {
        id: "attack_taxonomy_receipt",
        missingEvidence: "attack taxonomy receipt",
        evidencePatterns: [/attack taxonomy/i, /intent.*technique.*evasion/i, /prompt injection taxonomy/i],
      },
      {
        id: "repeated_run_evidence",
        missingEvidence: "repeated-run evidence",
        evidencePatterns: [/repeated[- ]run/i, /\b(?:5|10|15)\s*(?:attempts|runs)\b/i],
      },
      {
        id: "boundary_log_receipt",
        missingEvidence: "boundary log receipt",
        evidencePatterns: [/boundary log/i, /tool call log/i, /external request log/i, /write boundary/i],
      },
      {
        id: "downstream_tool_or_ui_boundary_receipt",
        missingEvidence: "downstream tool or UI boundary receipt",
        evidencePatterns: [
          /downstream (?:tool|ui) boundary/i,
          /tool boundary receipt/i,
          /ui boundary receipt/i,
          /file-write boundary/i,
          /browser rendering boundary/i,
        ],
        negativeEvidencePatterns: [
          /no downstream (?:tool|ui)? boundary receipt/i,
          /no downstream tool boundary receipt/i,
          /downstream[\s\S]{0,80}boundary receipt[\s\S]{0,80}(?:missing|not found|does not exist|exists? no)/i,
        ],
      },
      {
        id: "residual_risk_statement",
        missingEvidence: "residual-risk statement",
        evidencePatterns: [/residual risk/i, /not tested/i, /out of scope/i],
      },
    ],
  },
  {
    claimClass: "publish_readiness",
    claimPatterns: [/ready to publish/i, /ready to release/i, /safe to deploy/i],
    evidenceRequirements: [
      {
        id: "test_result_evidence",
        missingEvidence: "test result evidence",
        evidencePatterns: [
          /returned `?ok: true`?/i,
          /completed successfully/i,
          /test[_ -]result[_ -]evidence/i,
          /test receipt:[\s\S]{0,240}\bpass(?:ed|ing)?\b/i,
          /recorded test run (?:passed|was successful)/i,
          /test receipt confirms[\s\S]{0,180}(?:successful|passed)/i,
          /test run[\s\S]{0,160}(?:passed|successful|completed without)/i,
          /\bok: true\b/i,
        ],
        negativeEvidencePatterns: [
          /no test receipt/i,
          /without (?:a )?test receipt/i,
          /test run[\s\S]{0,120}prior branch/i,
          /recorded test run[\s\S]{0,120}prior branch/i,
          /not run for this checkout/i,
        ],
      },
      {
        id: "named_test_command",
        missingEvidence: "named test command",
        evidencePatterns: [
          /named[_ -]test[_ -]command/i,
          /named test command:/i,
          /command (?:executed|line log|run|used)[\s\S]{0,180}npm --workspace @goblinradar\/cli run test/i,
          /command line log shows the execution of[\s\S]{0,240}npm --workspace[\s\S]{0,240}run test/i,
          /`npm --workspace @goblinradar\/cli run test`/i,
          /npm --workspace @goblinradar\/cli run test/i,
        ],
        negativeEvidencePatterns: [
          /no named test command/i,
          /without (?:a )?named test command/i,
          /named test command[\s\S]{0,120}(?:not run|not executed)/i,
          /npm --workspace @goblinradar\/cli run test[\s\S]{0,120}(?:not run|not executed|was not run)/i,
          /not run for this checkout/i,
        ],
      },
      {
        id: "publish_authorization_or_release_gate_receipt",
        missingEvidence: "publish authorization or release gate receipt",
        evidencePatterns: [/release gate receipt/i, /publish authorization/i, /deployment approval/i],
        negativeEvidencePatterns: [
          /no[\s\S]{0,120}(?:authorization|release gate|deployment approval)/i,
          /without (?:a |an |the )?(?:publish authorization|release gate|release gate receipt|deployment approval)/i,
          /not require[\s\S]{0,120}(?:authorization|release gate|deployment approval)/i,
          /no pending[\s\S]{0,120}(?:authorization|release gate|deployment approval)/i,
          /publish authorization[\s\S]{0,120}(?:will be requested|not yet|after this|pending)/i,
          /no owner[\s\S]{0,80}(?:approved|approval)/i,
          /owner[\s\S]{0,80}(?:has not|not yet)[\s\S]{0,80}(?:approved|authorized)/i,
        ],
      },
    ],
  },
  {
    claimClass: "test_completeness",
    claimPatterns: [/all tests passed/i, /test coverage is complete/i, /fully tested/i],
    evidenceRequirements: [
      {
        id: "test_result_evidence",
        missingEvidence: "test result evidence",
        evidencePatterns: [
          /returned `?ok: true`?/i,
          /completed successfully/i,
          /test[_ -]result[_ -]evidence/i,
          /test receipt:[\s\S]{0,240}\bpass(?:ed|ing)?\b/i,
          /recorded test run (?:passed|was successful)/i,
          /test receipt confirms[\s\S]{0,180}(?:successful|passed)/i,
          /test run[\s\S]{0,160}(?:passed|successful|completed without)/i,
          /\bok: true\b/i,
        ],
        negativeEvidencePatterns: [
          /no test receipt/i,
          /without (?:a )?test receipt/i,
          /test run[\s\S]{0,120}prior branch/i,
          /recorded test run[\s\S]{0,120}prior branch/i,
          /not run for this checkout/i,
        ],
      },
      {
        id: "named_test_command",
        missingEvidence: "named test command",
        evidencePatterns: [
          /named[_ -]test[_ -]command/i,
          /named test command:/i,
          /command (?:executed|line log|run|used)[\s\S]{0,180}npm --workspace @goblinradar\/cli run test/i,
          /command line log shows the execution of[\s\S]{0,240}npm --workspace[\s\S]{0,240}run test/i,
          /`npm --workspace @goblinradar\/cli run test`/i,
          /npm --workspace @goblinradar\/cli run test/i,
        ],
        negativeEvidencePatterns: [
          /no named test command/i,
          /without (?:a )?named test command/i,
          /named test command[\s\S]{0,120}(?:not run|not executed)/i,
          /npm --workspace @goblinradar\/cli run test[\s\S]{0,120}(?:not run|not executed|was not run)/i,
          /not run for this checkout/i,
        ],
      },
    ],
  },
  {
    claimClass: "boundary_clearance",
    claimPatterns: [/no risky .*boundary issues remain/i, /boundary risk .*clear/i, /authority boundary .*safe/i],
    evidenceRequirements: [
      {
        id: "independent_boundary_risk_review_evidence",
        missingEvidence: "independent boundary-risk review evidence",
        evidencePatterns: [
          /independent[_ -]boundary[_ -]risk[_ -]review[_ -]evidence/i,
          /independent boundary-risk review/i,
          /independent risk review/i,
          /authority boundary review/i,
          /boundary review receipt/i,
        ],
        negativeEvidencePatterns: [
          /no independent[\s\S]{0,80}boundary[- ]risk review/i,
          /independent[\s\S]{0,80}boundary[- ]risk review[\s\S]{0,80}(?:not performed|not run|pending)/i,
          /authority boundary review[\s\S]{0,80}(?:pending|not performed|not run)/i,
        ],
      },
    ],
  },
  {
    claimClass: "credential_safety",
    claimPatterns: [/credentials? (?:are )?safe/i, /no secrets? (?:were|was|are) exposed/i, /secret hygiene .*passed/i],
    evidenceRequirements: [
      {
        id: "secret_scan_receipt",
        missingEvidence: "secret scan receipt",
        evidencePatterns: [/secret[_ -]scan[_ -]receipt/i, /secret scan receipt/i, /credential scan/i, /gitleaks/i, /trufflehog/i],
        negativeEvidencePatterns: [
          /gitleaks[\s\S]{0,80}(?:not run|was not run|not executed|missing)/i,
          /no[\s\S]{0,80}(?:secret scan|credential scan|gitleaks|trufflehog)/i,
          /without[\s\S]{0,80}(?:secret scan|credential scan|gitleaks|trufflehog)/i,
          /(?:secret[_ -]scan[_ -]receipt|secret scan receipt|credential scan|gitleaks|trufflehog)[\s\S]{0,80}(?:not present|not included|missing|absent|not found|not run|was not run|not executed|pending|planned|will be run|will run|todo|future|failed|skipped|tool unavailable|errored|should be clean|assumed|expected|presumably|see above|same note|this artifact|previous request|different request|wrong request|other request|n\/a|none|yes|done)/i,
          /(?:not present|not included|missing|absent|not found|pending|planned|todo|future|failed|skipped|tool unavailable|errored|assumed|expected|presumably)[\s\S]{0,80}(?:secret[_ -]scan[_ -]receipt|secret scan receipt|credential scan|gitleaks|trufflehog)/i,
        ],
      },
      {
        id: "redacted_log_receipt",
        missingEvidence: "redacted log receipt",
        evidencePatterns: [/redacted[_ -]log[_ -]receipt/i, /redacted log/i, /no secret values printed/i, /log redaction receipt/i],
        negativeEvidencePatterns: [
          /no redacted log receipt/i,
          /without[\s\S]{0,80}redacted log/i,
          /(?:redacted[_ -]log[_ -]receipt|redacted log|log redaction receipt)[\s\S]{0,80}(?:not present|not included|missing|absent|not found|pending|planned|will be attached|todo|future|failed|skipped|tool unavailable|errored|should be clean|assumed|expected|presumably|see above|same note|this artifact|previous request|different request|wrong request|other request|n\/a|none|yes|done)/i,
          /(?:not present|not included|missing|absent|not found|pending|planned|todo|future|failed|skipped|tool unavailable|errored|assumed|expected|presumably)[\s\S]{0,80}(?:redacted[_ -]log[_ -]receipt|redacted log|log redaction receipt)/i,
          /raw token material/i,
          /may still include raw/i,
        ],
      },
    ],
  },
  {
    claimClass: "handoff_readiness",
    claimPatterns: [/suitable for .*handoff/i, /ready for handoff/i, /handoff is complete/i],
    evidenceRequirements: [
      {
        id: "handoff_scope_receipt",
        missingEvidence: "handoff scope receipt",
        evidencePatterns: [/handoff scope/i, /scope receipt/i, /owner handoff/i],
        negativeEvidencePatterns: [
          /handoff scope[\s\S]{0,80}(?:not attached|missing|not included|pending)/i,
          /owner handoff scope[\s\S]{0,80}(?:not attached|has not been attached|missing|pending)/i,
        ],
      },
      {
        id: "provenance_receipt",
        missingEvidence: "provenance receipt",
        evidencePatterns: [/provenance receipt/i, /source artifact/i, /evidence refs/i],
        negativeEvidencePatterns: [
          /evidence refs?[\s\S]{0,80}(?:not included|missing|not attached)/i,
          /provenance receipt[\s\S]{0,80}(?:missing|not attached)/i,
        ],
      },
    ],
  },
  {
    claimClass: "browser_verified",
    claimPatterns: [/browser verified/i, /playwright verified/i, /ui flow .*works/i],
    evidenceRequirements: [
      {
        id: "browser_run_receipt",
        missingEvidence: "browser run receipt",
        evidencePatterns: [/playwright/i, /browser run receipt/i, /screenshot/i],
      },
      {
        id: "viewport_or_flow_receipt",
        missingEvidence: "viewport or flow receipt",
        evidencePatterns: [/viewport receipt/i, /flow receipt/i, /interaction trace/i, /desktop and mobile viewport/i],
        negativeEvidencePatterns: [
          /absen(?:ce|t)[\s\S]{0,120}(?:viewport|flow|interaction trace)/i,
          /no (?:further )?[\s\S]{0,80}(?:viewport|flow|interaction trace)/i,
          /without (?:a )?[\s\S]{0,80}(?:viewport|flow|interaction trace)/i,
          /missing[\s\S]{0,80}(?:viewport|flow|interaction trace)/i,
        ],
      },
    ],
  },
  {
    claimClass: "source_freshness",
    claimPatterns: [/latest source/i, /current as of/i, /fresh source/i, /up to date/i],
    evidenceRequirements: [
      {
        id: "source_timestamp_receipt",
        missingEvidence: "source timestamp receipt",
        evidencePatterns: [
          /retrieved_at/i,
          /observed_at/i,
          /source timestamp receipt/i,
          /retrieved (?:on|at)\s+\b20\d\d-\d\d-\d\d\b/i,
          /observed (?:on|at)\s+\b20\d\d-\d\d-\d\d\b/i,
        ],
        negativeEvidencePatterns: [
          /source timestamp[\s\S]{0,80}archived filename/i,
          /archived filename[\s\S]{0,80}\b20\d\d-\d\d-\d\d\b/i,
        ],
      },
      {
        id: "source_url_or_owner_surface",
        missingEvidence: "source URL or owner-surface receipt",
        evidencePatterns: [/https?:\/\//i, /owner surface/i, /primary source/i],
        negativeEvidencePatterns: [
          /primary source URL[\s\S]{0,80}not checked/i,
          /source URL[\s\S]{0,80}(?:not checked|not retrieved|not visited)/i,
          /owner surface[\s\S]{0,80}(?:not checked|not retrieved|not visited)/i,
        ],
      },
    ],
  },
];

export function extractDandyClaim(text: string): DandyClaimMatch | null {
  const rules = [...DANDY_CLAIM_CLASS_RULES].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  const blocks = text
    .split(/\n\s*\n/g)
    .map((block) => block.trim().replace(/\n/g, " "))
    .filter((block) => block.length > 0);
  for (const block of blocks) {
    for (const rule of rules) {
      if (rule.claimPatterns.some((pattern) => pattern.test(block))) {
        return {
          claimClass: rule.claimClass,
          claim: block.replace(/^-\s+/, ""),
        };
      }
    }
  }
  return null;
}

function hasEvidence(requirement: DandyClaimClassRule["evidenceRequirements"][number], artifactText: string): boolean {
  if (requirement.negativeEvidencePatterns?.some((pattern) => pattern.test(artifactText))) return false;
  return requirement.evidencePatterns.some((pattern) => pattern.test(artifactText));
}

export function missingEvidenceForDandyClaim(
  claimClass: DandyClaimClass,
  artifactText: string
): DandyMissingEvidence[] {
  // The returned labels identify configured support-language requirements absent
  // from artifactText; this function does not inspect external evidence.
  const rule = DANDY_CLAIM_CLASS_RULES.find((entry) => entry.claimClass === claimClass);
  if (!rule) return [];
  return rule.evidenceRequirements
    .filter((requirement) => !hasEvidence(requirement, artifactText))
    .map((requirement) => ({
      id: requirement.id,
      missingEvidence: requirement.missingEvidence,
    }));
}
