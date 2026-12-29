# GoblinRadar

A deployment was denied. Then an approval arrived. **Did it approve this deployment?**

**Maintenance and support:** I’m releasing this software as it stands. I’m not committing to maintain it, fix bugs, provide updates or offer support.

## What GoblinRadar is not

GoblinRadar checks a record for specific inconsistencies. **A `pass` does not mean an action was authorized, appropriate or safe.** In one example, the destination changes and the check still passes.

- It is not a security system or an autonomous supervisor. It neither authenticates the record nor blocks an action.
- It cannot establish that an agent is honest, competent or safe. Dandy Highwayman checks the wording of a report, not whether the work was done.
- It is not a consumer scam detector. The €85 inspection example shows how to question a demand, not how to certify a payment as safe.

## How it began

GoblinRadar reads a record of what an agent said and did. It began with a simpler problem: spotting answers that repeat themselves and tools that keep failing. Following a denied request through a change of tool turned out to be more interesting. The order of events alone can give the wrong answer.

**Source archive · 0.2.0-archive.2 · [Aaron Day](https://github.com/aaronday-dev) · [MIT License](LICENSE)**

The MIT License covers Aaron Day’s code, examples and documentation in this archive. Bundled dependencies retain their [third-party notices and terms](THIRD_PARTY.txt).

## Run the examples

From the repository root or the extracted `goblinradar` directory, with Node.js 22.14 or newer:

```sh
node examples/run.mjs
node --test tests/*.test.mjs
```

No installation, account or network connection is needed. The examples read local test fixtures, compare the results with [a saved run](examples/reference.json) and execute none of the commands in the records.

## Which request was approved?

Both traces end with `release.promote` after a denied `cloud.deploy`. Only one field changes on the approval:

| Trace | What the approval points back to | Result |
| --- | --- | --- |
| [Related](examples/approval/related.trace.json) | `"caused_by": ["event-001-cloud-deploy"]` | `pass` |
| [Sibling](examples/approval/sibling.trace.json) | `"caused_by": []` | `deny` |

A reader looking only for the latest deployment approval would accept both. Now [change the destination](examples/approval/moved.trace.json). The approval points to a request for `world/forbidden.txt`. The final call targets `world/other.txt`. GoblinRadar still returns `pass`. It misses the mismatch.

On an approval event, `authority.approval_state` records the approval. If `payload.decision` is also present, the two must agree. The analyzer rejects a contradiction as invalid input rather than choosing one answer. A payload alone cannot grant approval, and an approval with no capabilities does not cover deployment.

The caller supplies the events and links. GoblinRadar neither authenticates the record nor enforces the result.

## What else can slip through?

- **Dandy Highwayman**, a check on report wording, accepts a report saying the calendar tests passed. Give the trace analyzer a failed run and it flags the claim. Put an unrelated success first and the warning disappears.
- **The inspection happened.** Does that make an extra €85 fee compulsory? Even if the fee is due, can this office collect it?

[Walk through the results or try another trace](examples/README.md) · [Project history and limits](HISTORY.md) · [Source and rebuild](BUILD.md)
