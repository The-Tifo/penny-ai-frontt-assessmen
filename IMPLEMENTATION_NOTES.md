# Implementation Notes

> Fill this in as part of your submission. 1–2 pages, bullet points are fine. Delete these
> instructions before submitting.

## 0. Orientation

The app is a reviewer screen for Change Requests (CRs): proposed amendments to a Purchase Agreement. A small
shell shows a list on the left and the selected CR on the right, passing the selected id to the detail through
`@Input() id`; there is no router. Both components call a promise-based mock API that only returns CRs from the
caller's org, and both keep the result in one `ViewState` object (loading / loaded / empty / error) that the
template switches on. `SessionService` holds the current user, whose `cr_{action}_{scope}` policies decide which
actions may be offered. Everything else on screen (diff, timeline, permissions) is derived from that state by getters.

## 1. What I changed
<!-- Grouped by task: bugs fixed and features implemented (component + template). -->

**Task 1: the two failing tests**

- **Diff (`diff.util.ts`).** Root cause: a line counted as changed only if `unitPrice` differed, so a quantity-only
  change was reported as unchanged. `isLineChanged` now compares quantity, unit price and description.
- **Approve for a read-only user (`cr-detail.component.ts`).** Root cause: `canApprove` and `canReject` looked only at
  the CR's status, never at the user. Both now also need `canApproveCr(user, cr)`, a pure function in `permissions.ts`.

## 2. Component & state model
<!-- The screens, the view-state each component exposes, and how data flows from the mock API into the
template. -->

-

## 3. Invariants I keep
<!-- Which properties the UI guarantees, and where in the component/template each is enforced. -->

| Invariant | How / where |
|---|---|

## 4. Testing strategy
<!-- What you tested (component/DOM vs pure) and why; what you deliberately skipped given the budget. -->

-

## 5. Assumptions
<!-- Where the requirements left room for interpretation, the calls you made and why. -->

- A description change counts as a change: CR-2 swaps a supplier and differs in nothing else.
- The approve policy also grants reject, because the convention has no reject action.
- `cr_a_u` (own CRs): the model has no owner field, so the author of the `CREATE` audit entry is treated as the owner.
  No `CREATE` entry means no approval.
- `cr_a_w` (workspace): the model has no workspace, so membership can't be checked. It is denied.

## 6. Where I used AI
- Claude Code wrote the code and tests so far, working from a detailed plan I gave it.

## 7. What I'd improve with more time
-
