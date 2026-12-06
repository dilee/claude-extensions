# Ticket plan: {KEY} ({DATE})

Written by `/ticket-runner:ticket`. The workflow `queue.js` and its agents read sections 3, 4, 8 and 11 of this file at run time. The section numbers are the same as in the wave plan, so that the workflow finds each section by its number. The scan evidence (file:line for each claim) is in `{LEADS_FILE}`. Keep the plan short: one line for each decision, and at most about 12 lines for the spec.

## 1. Summary

1. {What the ticket asks for and what the run builds, in one or two sentences.}
2. Mode: {new work, or rework of {earlier PRs}}.
3. Migrations: {none, or each migration}. The user applies them.
4. Flags: {none, or `--auto` and/or `--no-coderabbit`}. Reviewer: {codex or claude}.
5. One PR fixes the whole ticket. A finding outside the ticket is one line under "Known limits". Rule 13 of section 8 carries this rule.

## 3. Repos and commands

Run folder: `{RUN}`. Locks folder: `{LOCKS}`. Tracker: {TRACKER}. Start statuses: {START_STATUSES}. Work status: {WORK_STATUS or none}. Review status: {REVIEW_STATUS or none}. Commit subject: {COMMIT_FORMAT}.

| Repo | Path | Base | Setup | Build | Test | Lint | Docs |
|---|---|---|---|---|---|---|---|
| {name} | {absolute path} | {origin/main} | {command or none} | {command} | {command} | {command} | {docs/} |

## 4. Decisions

The user gave these answers in the question batch on {DATE}. They are final. An answer marked `(auto, not asked)` is the recommended option that the `--auto` flag took; it is also final for the agents.

- **D1. {question}.** Answer: {answer}.
- **I1. The interface.** {For a ticket that changes more than one repo: each route with its method, the request and response fields with type and nullability, the enum values and the error codes. Else "None."}

## 8. Rules for every agent

{Copy the rules from `references/agent-rules.md` of the plugin here, word for word, from rule 1 to rule 13.}

Notes for this run (not part of the copied rules):

- {The migration commands, if the user allowed a migration. Else "None."}

## 9. Writes outside this computer

The user confirmed these writes before the run. No other write happens.

1. {Move {KEY} to "{WORK_STATUS}" before the run, or "None: tracker writes are off".}
2. Push one branch per repo (also the pushes of later fix rounds), and open one PR per repo. When CodeRabbit is on: a `@coderabbitai review` comment on a PR when its automatic review stops. For a rework ticket: one PR comment that links the earlier PRs, if the PR description does not.
3. {One tracker comment with the PR links, then move {KEY} to "{REVIEW_STATUS}", or "None: tracker writes are off".}
4. No ticket is created. Nothing merges before the merge question.

## 11. Ticket spec

### {KEY}

- {Repos}. {Model, effort}. {Standard or adversarial} review, docs check.
- Scope: {the change, with the answers of section 4 applied}.
- Done: {the tests that prove it}.
- Gotchas: {anything that the scan flagged}.
- Interface: {I1, or none}.
- Screens to check: {for a change to a user interface, the screens and states; else none}.
