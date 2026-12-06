# Wave plan: {LABEL} ({DATE})

Written by `/ticket-runner:wave`. {N} tickets, one PR per ticket and repo. The user answered each question before the run, or the `--auto` flag took the recommended option (section 4 marks each one). The workflow `queue.js` and its agents read sections 3, 4, 8 and 11 of this file at run time; its items are in section 7. The scan evidence (file:line for each claim) is in `{SCAN_FILE}`. Keep the plan short: one line for each decision, and at most about 12 lines for each spec.

## 1. Summary

1. One PR fixes the whole ticket. A finding outside the ticket is one line under "Known limits". Rule 13 of section 8 carries this rule.
2. {Lanes and runs: how many runs start, which items are stacked and on what, which tickets have two items and why.}
3. {Migrations: none, or each migration. The user applies them.}
4. {Not built: the tickets that the scan showed are already fixed or are questions only, and what happens to them.}
5. Agents never merge, never apply a migration and never send a message to a person.
6. Flags: {none, or `--auto` and/or `--no-coderabbit`}. Reviewer: {codex or claude}.

## 2. What the scan changed

| Ticket | The ticket says | The code says | Effect on the plan |
|---|---|---|---|
| {KEY} | {...} | {..., with file:line} | {...} |

## 3. Repos and commands

Run folder: `{RUN}`. Locks folder: `{LOCKS}`. Tracker: {TRACKER}. Start statuses: {START_STATUSES}. Work status: {WORK_STATUS or none}. Review status: {REVIEW_STATUS or none}. Commit subject: {COMMIT_FORMAT}.

| Repo | Path | Base | Setup | Build | Test | Lint | Docs |
|---|---|---|---|---|---|---|---|
| {name} | {absolute path} | {origin/main} | {command or none} | {command} | {command} | {command} | {docs/} |

## 4. Decisions

The user gave these answers in the question batch on {DATE}. They are final. An answer marked `(auto, not asked)` is the recommended option that the `--auto` flag took; it is also final for the agents.

- **D1. {KEY}, {question}.** Answer: {answer}.
- **I1. {KEY}, the interface.** {For a ticket that changes more than one repo: each route with its method, the request and response fields with type and nullability, the enum values and the error codes. Write "None" when no ticket changes more than one repo.}

## 5. Ticket table

| Item | Lane | Priority | Repos | Size | Review | Depends on | Migration |
|---|---|---|---|---|---|---|---|
| {KEY} | {A} | {...} | {repo} | {S} | {standard or adversarial} | {nothing, or the item and "stacked"} | {none} |

## 6. Lanes

Lanes run in parallel; the items of one lane run one after the other. A stacked item starts when the item that it depends on ships. Tickets that change the same files share a lane. {A: ..., B: ...}

## 7. How to run

1. Start one run for each lane (three runs at most at the same time), with `label` `{LABEL}-<lane>` and `only` set to the items of that lane.
2. Check the comment pass of each branch, review each later fix commit, then merge in the order of section 10.

Arguments (the same `items` list for every run; change only `label` and `only`):

```json
{ARGS_JSON}
```

## 8. Rules for every agent

{Copy the rules from `references/agent-rules.md` of the plugin here, word for word, from rule 1 to rule 13.}

Notes for this wave (not part of the copied rules):

- {The migration commands, if the user allowed a migration. Else "None."}

## 9. Writes outside this computer

The user confirmed these writes before the first run. No other write happens.

1. {Move each ticket of the wave to "{WORK_STATUS}" before the run, or "None: tracker writes are off".}
2. Push one branch per ticket and repo (also the pushes of later fix rounds), and open one PR per branch. When CodeRabbit is on: a `@coderabbitai review` comment on a PR when its automatic review stops. For a rework ticket: one PR comment that links the earlier PRs, if the PR description does not.
3. {One tracker comment per ticket with its PR links, then move the ticket to "{REVIEW_STATUS}", or "None: tracker writes are off".}
4. No ticket is created. Nothing merges before the merge question.

## 10. Merge order

1. {The order, for example: KEY before KEY because KEY is stacked on it.}
2. When a PR merges, each open PR that changes one of its files merges the base branch into its branch, resolves the conflicts and runs its checks again. Files that more than one PR changes: {...}.
3. When two PRs of the wave change the same shared code, review the later branch adversarially after its merge of the base branch, also when there is no conflict.
4. A migration: merge, list the migrations to apply, the user applies them, then deploy.

## 11. Ticket specs

The files with line numbers for each ticket are in the scan file under the same ticket key. The spec below sets the scope and the decisions. Where the scan and the spec differ, the spec wins.

### {KEY}

- Lane {A}. {Repos}. {Model, effort}. {Standard or adversarial} review, docs check.
- Scope: {the change, with the answers of section 4 applied}.
- Done: {the tests that prove it}.
- Gotchas: {anything that the scan flagged}.
- Interface: {the I line of section 4, or none}.
- Stacked on: {the item and its PR, or none}.
- Screens to check: {for a change to a user interface, the screens and states; else none}.
