# Implementation Notes

## 0. Orientation

The app is a reviewer screen for Change Requests (CRs): proposed amendments to a Purchase Agreement. A small
shell shows a list on the left and the selected CR on the right, passing the selected id to the detail through
`@Input() id`; there is no router. Both components call a promise-based mock API that only returns CRs from the
caller's org, and both keep the result in one `ViewState` object (loading / loaded / empty / error) that the
template switches on. `SessionService` holds the current user, whose `cr_{action}_{scope}` policies decide which
actions may be offered. Everything else on screen (diff, timeline, permissions) is derived from that state by getters.

## 1. What I changed

**Task 1: the two failing tests**

- **Diff (`diff.util.ts`).** Root cause: a line counted as changed only if `unitPrice` differed, so a quantity-only
  change was reported as unchanged. `isLineChanged` now compares quantity, unit price and description.
- **Approve for a read-only user (`cr-detail.component.ts`).** Root cause: `canApprove` and `canReject` looked only at
  the CR's status, never at the user. Both now also need `canApproveCr(user, cr)`, a pure function in `permissions.ts`.

**Task 2: list**

- Status filter, with a "No change requests match this filter" message that is separate from an org with no CRs.
- Deltas are formatted as money. The list reloads after a decision, so a row never keeps an old status.

**Tasks 3 and 4: detail**

- The timeline is oldest first, and includes the rejection reason.
- Diff cells show the line description. Without it, CR-2 reads "changed" with identical before and after.
- Selecting another CR reloads the pane (the starter loaded only once).
- Approve and Reject handle slow, failed and late responses. Reject needs a reason.
- When no action is offered, the pane says why: read-only access, wrong status, or a permission that doesn't cover this CR.

**Demo shell.** Labelled latency and "Fail next call" controls, so slow and failing calls can be shown in a browser.

## 2. Component & state model

- **One `ViewState` per screen.** The detail adds three action fields: `submitting`, `actionError` and `actionsLocked`.
  The diff, timeline, visible rows and permissions are getters, so they can't drift from the data.
- **Loads.** Ids go through a `Subject` with `switchMap`, so a new selection drops the previous load. A failed load
  becomes an error state, not a stream error, so Retry keeps working.
- **Actions.** A request that has been sent can't be cancelled, so each action takes a sequence number. Selecting
  another CR or destroying the pane bumps it, and a late response no longer touches the view.
- **After a failed action, both buttons lock until the CR is re-read.** The mock saves the change before it reports a
  failure, and a real network can do the same: the request lands but the response is lost. Allowing a retry could
  act twice, so the pane offers Refresh, and the re-read CR decides what is possible. If Refresh fails, the lock stays.

## 3. Invariants I keep

| Invariant | How / where |
|---|---|
| Actions need a pending CR, a covering policy and no unresolved failure | `canApprove` / `canReject`, checked by the template and again inside `approve()` / `reject()` |
| One action in flight at a time | `submitting` disables both buttons; the early return stops a second click that lands before they redraw |
| A failed action is never blindly retried | `actionsLocked`, cleared only by a successful load or by selecting another CR |
| A late response never overwrites another CR | `switchMap` for loads, `actionSeq` for actions, `loadSeq` in the list |
| Reject needs a non-blank reason of at most 500 characters, sent trimmed | Validators on `rejectControl`, re-checked in `reject()` |
| The timeline is oldest first and API data is not mutated | The `timeline` getter sorts a copy |
| No blank screens | Loading, error with Retry, empty, no match and loaded each render something |

## 4. Testing strategy

- **Pure tests** for the diff and for each permission scope, including the cases that must be denied.
- **DOM tests** for both components and the shell: filter, states, diff, totals, timeline, permissions, validation,
  double click, failure and refresh, late responses, and org isolation.
- **Deterministic.** Async tests use fake timers with `latencyMs` and `failNext`, with no real delays. The main
  guards were each removed in turn to confirm that a test fails without them.
- **Checked in Chrome** as approver, viewer and other-org: filter, approve, reject, slow call, failure and Refresh, list
  Retry. That exposed the timeline fields running together, which the DOM tests could not show.
- **Skipped:** automated browser, visual and accessibility tests.
- One pushed commit (`79e1256`) contains two wrong test expectations. The next commit corrects them.

## 5. Assumptions

- A description change counts as a change: CR-2 swaps a supplier and differs in nothing else.
- The approve policy also grants reject, because the convention has no reject action.
- `cr_a_u` (own CRs): the model has no owner field, so the author of the `CREATE` audit entry is treated as the owner.
  No `CREATE` entry means no approval.
- `cr_a_w` (workspace): the model has no workspace, so membership can't be checked. It is denied.
- For read-only users Approve stays visible but disabled (the provided test expects it) and the reject form is hidden.
- A reason is limited to 500 characters; the brief sets no limit.
- **These checks are UX, not security.** Anyone can call an API directly, so a real backend must authorize every action.

## 6. Where I used AI

- Claude Code wrote the implementation, the tests and the first draft of these notes, working from a detailed plan I
  supplied. It also ran every check in section 4 (test suites, guard removal, Chrome) and made the commits from my
  machine.
- [CANDIDATE: describe how you prepared the plan, and what you reviewed, ran, questioned and changed yourself]

## 7. What I'd improve with more time

- Have the API take an expected version or an idempotency key, so a retry after a failure is safe and two reviewers
  can't overwrite each other. Today, leaving a CR mid-action and coming back relies on the server for this.
- Make list rows reachable by keyboard and highlight the selected one. They are click-only, as in the starter.
- Show friendly status names and local times instead of raw codes and ISO strings.
- Add owner and workspace to the model, so `cr_a_u` and `cr_a_w` can be decided from real data.
- Run lint, tests and build in CI, plus one browser test of the approve and reject flows.
