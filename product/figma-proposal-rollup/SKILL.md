---
name: figma-proposal-rollup
description: Use for wardrobe UI proposals, horizontal Figma wireflows, journey branches, edge cases, connector legends, design reviews, feedback, design system changes and explicit roll-up of approved work.
---

# Figma proposals and roll-up

## Establish the baseline

Inspect existing journeys, proposal history and library components before assigning IDs. Preserve established IDs and stricter team prefixes.

- Use one review hub for all active journeys. Use the `Final Proposals` page or the `Proposals / Final` frame.
- Reserve the upper band for approved work. Keep the [Final page](https://www.figma.com/design/gD5lILVUuia37oA45faRQY?node-id=2-3) canonical. If it is separate, show a linked, read-only instance of each approved row in the hub. If no baseline exists, reserve the space and label it pending.
- Use the `Design System` page or component library as the source for tokens, primitives, patterns and variants.

## Lay out each journey

1. Give each journey a horizontal row. Start with a header card containing a stable `JRN-<AREA>-<NNN>` ID, name, scope, entry trigger, exit outcome and row status (`Current Final` or `Proposed`).
2. Arrange steps from entry to completion, left to right. Use consistent horizontal spacing. Keep the main path on one line within one page. Use the connector legend below.
3. Stack minor states tightly below their parent step. Include applicable empty, loading, validation error and disabled states.
4. Start each major branch directly below its source step. Label the lane and continue right until it rejoins or ends. Show the return point or terminal outcome. Cover applicable duplicate, partial extraction and offline paths.
5. Tag every alternate path and edge case, for example `ALT-A` or `EDGE-01`. State the trigger beside the tag. Use confirmed conditions and flag unknown thresholds.
6. Separate each journey's upper `FINAL` row with a distinct header and divider. Directly below it, bound and label `PROPOSED CHANGES — [JRN-ID]` with the actual journey ID. Give each proposal its own row. Align changed steps vertically with their approved counterparts. Keep proposals out of Final.

## Wireflow and connector legend

Pin one compact legend near the top of the review hub. Use the same symbols and meanings across the canvas, including every `FINAL` and `PROP-*` row. Keep connector labels and decision logic outside product screens.

| Symbol | Meaning | Placement |
| --- | --- | --- |
| Solid arrow | Primary navigation | Start at the exact button, link or control that triggers the transition. Never start at the screen frame edge. Point to the next step or decision. |
| Diamond | System evaluation or logic fork | Place the diamond inline on the connector. Write a short question. Label every outgoing path with its outcome, such as `Yes` and `No`, or `Success` and `Timeout`. |

The dashed-arrow convention is pending clarification. Preserve any documented file convention. Otherwise, omit dashed arrows from new flows and the legend until the user defines their meaning.

For example, connect **Log wear** to a diamond labeled **Wear saved?** Route **Yes** to the confirmation with **Undo**. Route **No** to the error state below the source step. Label it `EDGE-01 · Save failed`. Connect **Retry** back to the save decision.

Before review and after roll-up, inspect the whole row at overview scale. Trace each path at screen scale. Verify the control anchors, decision outcomes, branch tags and rejoin points or terminal states. Check that connectors clear labels and do not cross unrelated journeys. Recheck anchors after moving or resizing a screen.

## Identify each proposal

Assign a unique `PROP-<AREA>-<NNN>` ID. Never recycle IDs. Retain superseded rows and append `(Superseded)` to their names. Use a title such as `[PROP-ADD-014] Batch Receipt Import`.

Include these fields in each row header or adjacent card.

| Field | Content |
| --- | --- |
| ID | Exact proposal ID |
| Target journey | Exact journey ID, for example `JRN-ADD-001` |
| Summary | Explain the change and user outcome in one or two sentences. |
| Impacted steps | List added or changed step numbers, names and branch tags. |
| System delta | Identify new tokens, variants and components or write `None — existing components`. |
| Status | `Proposed`, `Needs Revision`, `Approved`, `Rolled Up` or `Rejected` |
| Feedback log | Record each review date, feedback, decision and resolution status. |

## Maintain the design system

Map each element to existing tokens and components first. Keep instances attached. If a component lacks required behavior, propose a variant or slot.

Tag new candidates with `DS-CAND-<NNN>`. Record anatomy, states and usage constraints. Keep labels minimal and apply `intuitive-ui-craft` when available. Keep candidates unpublished and unstable until explicit roll-up or a separately authorized design system change. A standalone library request does not authorize changes to Final.

## Review and promote

1. Stage the row with its branches, metadata and candidate references. Present a direct Figma link to the row, exact journey and proposal IDs, summary, affected steps and open questions. Stop for explicit feedback.
2. For **Revise**, mark `Needs Revision`. Edit the same row and log the changes. Add `r1`, `r2` or another minor revision only when useful. Return the revised work for review.
3. For **Hold**, log the hold and pause. For **Reject**, mark `Rejected` and retain the history. For **Approve**, mark `Approved` and wait for an explicit roll-up instruction.
4. On explicit roll-up, verify the selected IDs and approved revisions. Exclude held, rejected, superseded and unapproved work. Promote only the required approved candidates into the library. Sync the approved screens, states and branches to Final. Preserve step alignment and update the journey header and hub reference.
5. Verify the resulting rows and library changes. Mark each completed proposal `Rolled Up` and record the date and version. Report partial results separately. Distinguish library promotion from publication.

## Report and hand off

Always cite exact journey and proposal IDs in chat and handoffs. Summarize review changes under **Added**, **Changed** and **Deferred**. Preserve the dated log without copying transcripts.

Claim staging, roll-up or publication only after verifying the action. If tools cannot complete the work, supply the exact row layout, step order, branch triggers, rejoin points and a checklist for manual or MCP execution. Identify missing IDs or unverified details explicitly.
