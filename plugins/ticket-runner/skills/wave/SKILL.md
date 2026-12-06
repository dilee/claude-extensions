---
description: User-invoked only. Use when the user types /ticket-runner:wave with ticket keys, a tracker query or no argument, or explicitly asks to run a batch of tracker tickets to reviewed pull requests with ticket-runner. Do not trigger on your own.
argument-hint: '[--auto] [--no-coderabbit] PROJ-1234 PROJ-1235 ... | "tracker query" | (empty for my open tickets)'
disable-model-invocation: true
---

# /ticket-runner:wave $ARGUMENTS

Run one wave: a batch of tickets, from the tracker to reviewed pull requests, in parallel lanes. Then merge the PRs that the user approves. For one ticket, `/ticket-runner:ticket` is simpler. This skill uses the same rules as `/ticket-runner:ticket`. Where a step below says "as in the ticket skill", read that step in `${CLAUDE_PLUGIN_ROOT}/skills/ticket/SKILL.md` and do it for each ticket or each PR.

## Hard rules

- Before the first push, PR or tracker write, get an explicit yes in the conversation: the run confirmation of step 4.3. It covers only the writes that it lists. The `--auto` flag never skips it.
- Never merge without the yes of the merge question (step 9.2). Never apply a database migration. Never create a ticket. Never send a message to a person, other than the PR text and the tracker writes that the user confirmed.
- Never force-push.

## Before you start

Do "Before you start" of the ticket skill: the settings, the requirements and the reviewer.

Paths:

- `RUNS`: the run folder of the settings, as an absolute path.
- Wave label `W`: `<today>-w<N>`, where N is 1 + the number of folders `RUNS/<today>-w*` (for example `2025-03-14-w1`).
- `RUN`: `RUNS/<W>`. Plan: `RUN/plan.md`. Scan: `RUN/scan.md`.
- `LOCKS`: `RUNS/locks`.
- Plan template: `${CLAUDE_SKILL_DIR}/plan-template.md`. Agent rules: `${CLAUDE_PLUGIN_ROOT}/references/agent-rules.md`. Workflows: `ticket-runner:scan` and `ticket-runner:queue` (the files `${CLAUDE_PLUGIN_ROOT}/workflows/scan.js` and `${CLAUDE_PLUGIN_ROOT}/workflows/queue.js`).

## Flags

The flags `--auto` and `--no-coderabbit`, and the auto answers, are the same as in the ticket skill. Remove the flags from the argument before step 1 reads it, so that a flag never becomes part of a query. Write them on the `Flags:` line of plan section 1. In this skill, the stop rule of `--auto` allows one targeted change for each PR at most, and a PR with an open finding is not part of "merge every clean PR".

## Waits

As in the ticket skill. While you wait for one PR, work on the other PRs. End the turn only when no other PR has work left.

## 1. Pick the tickets

1. The argument decides the tickets:
   - Ticket keys or issue numbers (with spaces or commas between them): those tickets.
   - Any other text: a query for the tracker (JQL for Jira, a search filter for the other trackers).
   - Empty: the tickets that are assigned to the user and are in a start status, highest priority first. List the tickets in other open statuses as left out; the user can name them by key.
2. If more than 20 tickets are left, warn the user: each PR needs a review, and a review service can limit how many reviews it does in an hour.

## 2. Read the tickets

1. Read each ticket and decide its mode, as in step 2 of the ticket skill. Leave out, and list for the user, each ticket that is closed, assigned to another person, or in the review status with no new concern. Do not change them.
2. Look for earlier runs of each ticket: branches, worktrees and open PRs. Put each one in the question batch: continue it (`continueExisting: true`) or leave the ticket out.

## 3. Scan the code

1. Run `git fetch origin` in each repo, and note the SHA of each base branch. The scan reads the base refs; it changes no checkout.
2. Group the tickets into at most five clusters of related tickets (the same module or feature).
3. Run the Workflow tool with `name` set to `ticket-runner:scan`. If the tool does not find that name, use `scriptPath` `${CLAUDE_PLUGIN_ROOT}/workflows/scan.js`. If it also refuses that path, copy the script to `RUN/scan.js` and use that path. The `args`:
   - `repos`: one entry for each repo, `{ "path", "ref", "sha" }`, with absolute paths.
   - `context`: the facts that every scout needs, for example the module layout or a decision that the user already made.
   - `clusters`: `[{ "id", "title", "effort", "checks": [...], "tickets": [{ "key", "kind", "type", "priority", "status", "summary", "description" }] }]`. Set `kind` to `question` for a ticket that gets code facts only.
   For a rework ticket, put the concerns and the earlier PRs into its `description`, and add a check for each concern: read what the earlier PRs changed, examine the concern on the base branch, and give a verdict with file:line (a real defect, not reproducible, a different expectation than the ticket, or a new request beyond the ticket).
4. Examine each claim that changes the plan yourself, in the code: "already fixed", "not reproducible", a migration, an interface change. Scan each ticket of `missingTickets` (the tickets that no scout reported) yourself, as step 3 of the ticket skill says.
5. Write the scan file: one `## <KEY>` section per ticket, with the evidence and the files that it shares with other tickets. For a ticket that changes more than one repo, also give the interface: each route with its method, the request and response fields with type and nullability, the enum values and the error codes.

## 4. Ask the user once

1. Ask all questions in AskUserQuestion batches, one after the other, before the first run. Put the recommended option first.
2. Include:
   - each product question;
   - each migration (allow it, or find another way);
   - each ticket that the scan says is already fixed or is a question only (leave it out, or build it);
   - each earlier run of step 2.2;
   - each rework concern whose verdict is not "real defect";
   - each ticket that changes more than one repo and whose interface the scan cannot pin: pin it now from the ticket text (recommended), or build the second repo after the first ships.
   Never offer a follow-up ticket as an option. With `--auto`, ask none of these; follow "Auto answers".
3. The run confirmation, also with `--auto`. List each write outside this computer: the move of each ticket to the work status now; pushes to one branch per ticket and repo, also the pushes of later fix rounds; one PR per ticket and repo; one tracker comment per ticket with its PR links; the move of each ticket to the review status; when CodeRabbit is on, a `@coderabbitai review` comment on a PR when its automatic review stops; and for each rework ticket, one PR comment that links the earlier PRs if the PR description does not. Options: "Run with these writes (Recommended)", "Run without tracker writes" (pushes, PRs and PR comments only), and "Stop".
4. After the answers, if the user allowed tracker writes and the settings give a work status, move each ticket of the wave to the work status and read the statuses back.

## 5. Write the plan

1. Copy the plan template to the plan file and fill each `{...}` field. Copy `${CLAUDE_PLUGIN_ROOT}/references/agent-rules.md` into section 8, word for word.
2. Lanes: tickets that change the same files go in one lane. Lanes run in parallel; the items of one lane run one after the other.
   - A ticket that needs the code of another ticket of the wave: put it in the lane of that ticket, after it, with `dependsOn` set to that item and `stack: true`. It starts when that item ships, on top of its branch. Its PR goes into the base branch and says "merge that PR first".
   - A ticket that changes more than one repo: one item with all its repos when the interface is pinned. When the user chose to build the second repo after the first ships, use two items in one lane: the first repo with `final` false, then the second repo with `dependsOn` set to the first item.
   - A ticket that must wait until another PR is merged and deployed: leave it out of this wave and name it in the plan. Run it in a later wave.
3. Items: `id` and `key`, `lane`, `repos`, `branch` (`bugfix/<KEY>` for a bug, `feature/<KEY>` for other types), `model` and `effort` from the settings (default `opus` and `high`), `review` (`adversarial` when the risk flag is set, else `standard`), and for an adversarial item a `focus` that starts with "Judge this branch against <KEY> only."
4. For a rework ticket, the branch gets the suffix `-rework<N>`, and the spec lists each concern with what to do, names the earlier PRs, and says that the PR description links them and lists each concern with its change.
5. Make sure that the JSON in section 7 parses: `node -e 'JSON.parse(require("fs").readFileSync(0, "utf8"))' < <file with the JSON>`.
6. Keep the plan short: one line for each decision, section 2 only for the tickets where the scan changed the plan, and at most about 12 lines for each spec. The scan file holds the evidence.

## 6. Start the work

1. Make sure that no item has a leftover worktree or branch that it does not reuse.
2. Run the workflow `ticket-runner:queue` as step 6.1 of the ticket skill says (by name, else by path), with the arguments of plan section 7. The arguments are the same as in step 6.1 of the ticket skill: `repos` is an object keyed by repo name, `trackerWrites` and `commentPass` are `true` or `false`, and `reviewStatus` is `""` when there is none. Set `label` to `<W>-<lane>` and `scan` to the scan file.
   - Start one run for each lane, all in the same message, with `only` set to the items of that lane. With one lane, start one run with `label` `<W>`. Each run sends its own completion notification.
   - Start three runs at most at the same time. With more lanes, put several lanes in one run (a run starts its lanes in parallel), and give it the label of its first lane. An item with `dependsOn` must be in the lane of the item that it follows: the workflow checks `dependsOn` only inside one lane.
3. When a run ends, start steps 7 and 8 for its PRs at once. Do not wait for the other runs. Wait for the completion notifications; do not poll them.
4. A run ships only clean or held items. Its index (`RUN/index-<label>.md`) lists the held items and the open findings.

## 7. Check the comments (for each PR)

As in step 7 of the ticket skill.

## 8. Close the review loop (for each PR)

As in step 8 of the ticket skill. Run the reviews of different PRs in parallel. Ask CodeRabbit for one PR at a time, the first in the merge order first.

## 9. Merge

1. Give the user a short report, one row per PR: the link, the change, the tests, the migration, the Known limits, what a reviewer or tester must check, and the screens to check. With `--auto`, start with the table "Decisions taken for you". For each head, give the CodeRabbit state and the SHA that the review last covered.
2. Ask one question: merge every clean PR in the order of section 10 (recommended), or pick which ones. Ask it also with `--auto`. A PR is clean when it has no open finding, and no high finding that a fixer rejected and the user did not accept. Name each PR that is not clean, and why.
3. Tree proof, before the first merge, for each repo:
   1. Make the commits "base + PR 1", "base + PR 1 + PR 2", and so on, in the merge order, with `git merge-tree --write-tree` and `git commit-tree`. Change no branch.
   2. Run the build and the tests under the locks once, on the last of these commits, in a detached temporary worktree. Remove that worktree after.
   3. When two PRs change the same code, run an adversarial review of the last proof commit with the base branch as the base.
   4. If a step of the proof has a conflict, end the proof at the step before it. Merge the PRs from that point with item 4 only.
4. For each PR to merge, in order:
   1. In its worktree, fetch and merge the base branch.
   2. If the tree equals its step of the proof (`git diff --quiet <step commit> HEAD`), skip the build and the tests. Else run them under the locks.
   3. If a conflict resolution changed code, or the PR changes the same code as a PR that merged before it and item 3.3 did not review it, run an adversarial review with the base branch as the base.
   4. Push. This push also carries the local commit of step 7.4, if one is left.
   5. Merge the PR with the git host tool: a merge commit, and delete the source branch, unless the project gives a different merge rule.
   6. Write the merge commit to `RUN/closures.md`.
5. A stacked PR: merge the PR that it is stacked on first. Its merge of the base branch then holds that PR, and item 4 goes on as usual.

## 10. Hand over

1. Tell the user, in deploy order, the migrations to apply and the repos to deploy.
2. For each rework ticket, when the user says that its fix is deployed where the person who sent it back tests it, do step 9.4 of the ticket skill.
3. Do not close a ticket unless the user asks.
4. After the deploy, offer to remove the worktrees and the local branches of the wave. Remove only those that are clean and merged.
5. Tell the user to start the next wave in a new session (`/clear`). A long session makes each turn slower.

## Never

- Merge without the user's yes, apply a migration, create a ticket, or send a message to a person.
- Push, open a PR or write to the tracker before the run confirmation.
- Force-push, or change a repo that the plan does not name.
