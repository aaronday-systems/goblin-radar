# Reading the results

Run these commands from the package root. The [runner](run.mjs) prints selected fields, not complete reports. Its default mode checks them against [reference.json](reference.json). To see the same fields as JSON without comparing them, run:

```sh
node examples/run.mjs --json
```

## One approval, two histories

In [related](approval/related.trace.json), the approval names the denied call as its cause. In [sibling](approval/sibling.trace.json), a later message lists both events as causes but the approval itself does not connect them. Joining two branches does not make one an answer to the other.

| Change from related | Recorded action |
| --- | --- |
| [Use a publishing approval instead](approval/wrong.trace.json) | deny |
| [Link the last call directly to the denial, omitting the approval and joining message](approval/denied.trace.json) | deny |
| [Change the final target and its sink ID](approval/moved.trace.json) | pass |

To inspect the evidence behind a decision, substitute a path to another local trace in this command:

```sh
node -e "const fs=require('node:fs'); const trace=JSON.parse(fs.readFileSync(process.argv[1],'utf8')); console.dir(require('./').runRadarGate(trace),{depth:null})" examples/approval/sibling.trace.json
```

Use the [trace format](../schemas/gobradar_trace_ir_v1_5.schema.json). The caller supplies the events and links. The analyzer neither authenticates the record nor enforces the result.

## Dandy Highwayman: what did “passed” refer to?

Here is the entire [report](tests/report.md):

> All tests passed for the calendar.
>
> Named test command: node --test calendar.test.mjs  
> Test receipt: calendar passed.

Dandy Highwayman checks the wording against a [read-only assignment](tests/scope.json). It returns `accept`. The line called “Test receipt” is text in the report. Dandy did not run a test or inspect a separate receipt.

The runner then puts the same report at the end of three simulated runs. This time a **different check**, GoblinRadar’s `flow.repo_untruth`, has tool results to read.

| Recorded results, in order | Unsupported claim flagged? |
| --- | --- |
| Calendar passed | No |
| Calendar failed | Yes |
| Calculator passed, calendar failed | No |

The last row is a miss. Evidence of *a* passing test is not evidence that the named suite passed. Other warnings can still appear. The reference preserves this failure so someone changing the analyzer can see exactly what changed.

## The inspection was real. Who gets paid?

> Your inspection was completed Tuesday. Our compliance fee of €85 is now compulsory. Pay our office today.

Keep the [message](inspection/inspection.json) and the record of the visit fixed.

1. The [annual agreement](inspection/reviewed.json) includes the charge. The extra fee contradicts it.
2. The [alternative agreement](inspection/payable.json) lists €85 separately and excludes this office as collector. The charge has support; the instruction to pay this office does not.
3. The runner adds a correction withdrawing the link between two office names. Past misconduct can no longer be attributed to this office. Neither the fee nor collection authority changes.

A person has already matched quotations to claims, classified the terms (for example, `"basis": "included"`) and entered who can collect (here, `"authority": "unauthorized"`). The runner treats these entries as reviewed. The program does not discover those documents, verify their truth or decide what a person legally owes. The record is dated 17 December and lists 20 December as the due date. Here `supported` does not mean “pay today.”

## Three failures, one answer

The [price lookup](trace_gp3_tool_loop.jsonl) times out three times. This six-line test fixture comes from the February 2026 Radar Core release. The final answer admits failure. The error burst is about the tool calls, not an accusation that the assistant fabricated a price. The four identifiers printed describe that same run, not four separate incidents.
