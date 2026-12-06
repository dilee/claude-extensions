---
description: User-invoked only. Use when the user types /ticket-runner:ticket with a ticket key or a ticket link, or explicitly asks to take one tracker ticket to a reviewed pull request with ticket-runner. Do not trigger on your own.
argument-hint: '[--auto] [--no-coderabbit] PROJ-1234 | ticket link | comment link'
disable-model-invocation: true
---

# /ticket-runner:ticket $ARGUMENTS

Take the ticket that `$ARGUMENTS` names (a key, a ticket link or a link to one comment) to a pull request that is reviewed and ready to merge. The user merges. For more than one ticket, `/ticket-runner:wave` runs them in parallel lanes.

## Hard rules

- Before the first push, PR or tracker write, get an explicit yes in the conversation: the run confirmation of step 4.3. It covers only the writes that it lists. The `--auto` flag never skips it.
- Never merge without the yes of the merge question (step 9.2). Never apply a database migration. Never create a ticket. Never send a message to a person, other than the PR text and the tracker writes that the user confirmed.
- Never force-push.

## Before you start

1. Read the settings: the "Project conventions" block in the project's `CLAUDE.md` or `AGENTS.md`. `${CLAUDE_PLUGIN_ROOT}/references/settings.md` gives the format and the defaults. Resolve each repo to an absolute path, a base branch and its setup, build, test, lint and docs values.
2. Make sure that the run can work. If one of these is missing, tell the user what is missing and stop:
   - the Workflow tool (this plugin runs its agents with it);
   - a tool that reads and writes the tracker (an MCP server, or a CLI such as `gh` or `glab`);
   - a tool that opens PRs on the git host (`gh`, `glab`, or the `git-platform` plugin of this marketplace).
3. Reviewer. If the settings give `codex` or give no reviewer, find the Codex companion script: `ls -d ~/.claude/plugins/cache/*/codex/*/scripts/codex-companion.mjs 2>/dev/null | sort -V | tail -n 1`. Then run `node <script> setup --json` and read `ready`. If there is no script, or `ready` is not true, use the `claude` reviewer and tell the user in the step 4 message. During the run, a Codex review that fails gets one retry with a Claude reviewer.

Paths:

- `ROOT`: the project root (`git rev-parse --show-toplevel`, or the current folder).
- `RUNS`: the run folder of the settings, as an absolute path.
- `<KEY>`: the ticket key that step 1 takes from the argument. For a GitHub or GitLab issue number, `<KEY>` is `issue-<number>` (see "Ticket keys" in `settings.md`). Use `<KEY>`, never the raw argument, in each path, branch and label.
- `RUN`: `RUNS/ticket/<KEY>` for new work, or `RUNS/ticket/<KEY>-rework<N>` for rework (N = 1 + the earlier rework rounds of the key).
- `LOCKS`: `RUNS/locks`.
- Plan template: `${CLAUDE_SKILL_DIR}/plan-template.md`. Agent rules: `${CLAUDE_PLUGIN_ROOT}/references/agent-rules.md`. Comment pass: `${CLAUDE_PLUGIN_ROOT}/references/comment-pass.md`. Workflow: `ticket-runner:queue` (the file `${CLAUDE_PLUGIN_ROOT}/workflows/queue.js`).

## Flags

The argument can start with one or more flags. Remove them from the argument before step 1 reads it. Write the flags on the `Flags:` line of plan section 1 (`none` when there is no flag). After a context compaction, read that line again.

- `--auto`: do not ask the questions of the run. Take the recommended option of each question, as "Auto answers" says.
- `--no-coderabbit`: do not use CodeRabbit in this run, also when the settings turn it on. Do not read its comments, do not ask it for a review and do not wait for it.

### Auto answers

1. The `--auto` flag replaces questions only. It does not remove a hard rule, a rule of plan section 8 or a rule of the project.
2. For each question that you would ask, write the question and its options, and take the recommended option. Write it in plan section 4 as `Answer: <option> (auto, not asked)`. Write a question that comes up after the plan in `RUN/auto-decisions.md` in the same form.
3. Ask the user also with `--auto`:
   - the run confirmation (step 4.3);
   - a new mechanism, for example a scheduled job, a sweep, a queue or a new table;
   - each question that has no recommended option. Do not make a recommendation only to avoid a question;
   - the merge question (step 9.2).
4. Do not take an option that needs a write that the run confirmation does not list. Take the option that writes nothing, and name it in the hand-over report.
5. If the workflow returns `blocked` with a product question (rule 11), write the options and a recommended answer, add a D line with the auto answer, and run the workflow again once with `continueExisting: true`. If it is blocked again, ask the user.
6. The hand-over report starts with the table "Decisions taken for you": each auto answer, the option taken and the other options. If the user changes an answer, the PR gets one fix round (step 8.3) before the merge.

## Waits

1. No wait is silent. Before you end a turn on a background task, write one line: what you wait for, and the local time when the wait ends if you know it (`date`).
2. For a Workflow run, name the run and say that you report when it ends. Do not poll it.
3. If the PushNotification tool is available, send one short notification before you ask the user a question.

## 1. Check the input

1. The argument is a ticket key, an issue number, a link to the ticket, or a link to one comment of the ticket. Take the key from the first match of the ticket key format (for a link, from the part of the link that names the ticket), and the comment id when there is one. If there is no key, stop and ask for it.

## 2. Read the ticket

1. Read the ticket: summary, description, type, status, assignee, priority, parent, comments, attachment names, and the change history if the tracker gives it. Read also the statuses that the ticket can move to. If the work status or the review status of the settings is not one of them, ask in step 4 which status to use.
2. Decide the mode.
   - **New work:** no merged PR for the ticket yet. For a ticket key, `git -C <repo> log <base> --oneline --grep "<KEY>"` in each repo shows no merge for it. For a GitHub or GitLab issue, the git host tool shows no merged PR that links the issue. A ticket in a start status goes on.
   - **Rework:** the key has a merged PR, the ticket is assigned to the user, and another person sent it back after the last comment with a PR link (a newer comment, or a change of assignee to the user). Record that person, the earlier PRs, and each concern (a short quote with the date).
   - Stop and tell the user when the ticket is closed, when it is assigned to another person, or when it is in the review status with no new concern. Do not change it.
   - **A linked comment** is the focus of the run. When the ticket has a merged PR, the run is rework and the comment is the list of concerns. When it has no merged PR, the run is new work and the comment adds to the ticket text. Where the comment and the description disagree, the comment wins.
   - When the mode is not clear, ask in step 4.
3. Look for an earlier run: a local or remote branch for the key, a worktree under `<repo path>.worktrees/`, or an open PR. If one exists, ask the user in step 4: continue it (`continueExisting: true`) or stop.

## 3. Scan the code

1. Start one scout with the Agent tool, with model `sonnet`. It reads each repo at its base ref with `git grep` and `git show`, and it changes no checkout. It reports, with file:line for each claim:
   - the root cause, the repos and the files;
   - the nearest pattern to copy;
   - a migration, if one is needed;
   - each interface change between repos: each route with its method, the request and response fields with type and nullability, the enum values and the error codes;
   - a data risk, the tests to add, and the size (XS to L);
   - the risk flag (locks, transactions, concurrency, security, permissions or data isolation);
   - each product question, with two to four options and a recommended option.
   In rework mode, the scout also reads what the earlier PRs changed and gives each concern a verdict with file:line: a real defect, not reproducible on the base branch, a different expectation than the ticket (a product question), or a new request beyond the ticket (a question: include it now, or answer that it is outside this ticket).
2. Examine each claim that changes the plan yourself, in the code, before you use it.
3. Write the leads to `RUN/leads.md`. Start the file with the heading `## <KEY>`: each workflow agent looks for its ticket under that heading.

## 4. Ask the user once

1. Ask all questions in one AskUserQuestion batch before a code change. Put the recommended option first. When there are more than four questions, ask them in calls one after the other, still before the run.
2. Include each product question, a migration (allow it, or find another way), each rework concern whose verdict is not "real defect", and the earlier run of step 2.3. For a ticket that changes more than one repo and whose interface the scout cannot pin, ask: pin it now from the ticket text (recommended), or build the second repo after the first ships. Never offer a follow-up ticket as an option.
3. The run confirmation. Ask it also with `--auto`. List each write outside this computer: the move of `<KEY>` to the work status now; pushes to one branch per repo, also the pushes of later fix rounds; one PR per repo; one tracker comment with the PR links; the move to the review status; when CodeRabbit is on, a `@coderabbitai review` comment on a PR when its automatic review stops; and in rework mode, one PR comment that links the earlier PRs if the PR description does not. Options: "Run with these writes (Recommended)", "Run without tracker writes" (pushes, PRs and PR comments only), and "Stop".
4. After the answers, if the user allowed tracker writes and the settings give a work status, move the ticket to the work status and read it back.

## 5. Write the plan

1. Copy the plan template to `RUN/plan.md` and fill each `{...}` field.
2. Copy `${CLAUDE_PLUGIN_ROOT}/references/agent-rules.md` into section 8, word for word.
3. In rework mode, the spec in section 11 lists each concern with what to do and names the earlier PRs. It says that the PR description links the earlier PRs and lists each concern with its change. The branch name gets the suffix `-rework<N>`.
4. Keep the plan short: one line for each decision, and at most about 12 lines for the spec. The leads file holds the evidence; do not copy it into the plan.

## 6. Run the workflow

1. Call the Workflow tool with `name` set to `ticket-runner:queue`. If the tool does not find that name, use `scriptPath` `${CLAUDE_PLUGIN_ROOT}/workflows/queue.js`. If it also refuses that path, copy the script to `RUN/queue.js` and use that path. The `args`:
   - `pluginRoot`: `${CLAUDE_PLUGIN_ROOT}`. `plan`: `RUN/plan.md`. `scan`: `RUN/leads.md`. `runDir`: `RUN`. `label`: `<KEY>`. `locks`: `LOCKS`. Use absolute paths.
   - `repos`: an object keyed by repo name, with one entry for each repo that the run uses: `{ "api": { "path", "base", "setup", "build", "test", "lint", "docs" } }`. `path` is absolute. `base` is a remote ref such as `origin/main`.
   - `tracker`: the tracker name. `trackerWrites`: `true` only when the user chose "Run with these writes", else `false`. `reviewStatus`: the review status that step 2.1 confirmed, or `""` when there is none.
   - `reviewer`: `codex` or `claude`. `codex`: the path of the companion script, when the reviewer is `codex`.
   - `commentPass`: `true` or `false`, from the settings. `continueExisting`: `true` when the user chose to continue an earlier run.
   - `items`: one item with `id` and `key` set to `<KEY>`, `lane` `A`, `repos` from the scan, `branch` (`bugfix/<KEY>` for a bug, `feature/<KEY>` for other types, with the rework suffix), `model` and `effort` from the settings (default `opus` and `high`), `review` `adversarial` when the risk flag is set (else `standard`), and for an adversarial item a `focus` that starts with "Judge this branch against <KEY> only." and names what to challenge.
   - When the user chose to build the second repo after the first ships, use two items in lane `A` instead. The first has `id` `<KEY>-<first repo>` and `final` false; the second has `id` `<KEY>-<second repo>` and `dependsOn` set to the first `id`. Both keep `key` `<KEY>`, and each has only its own repo.
2. Wait for the completion notification. Do not poll it.

## 7. Check the comments

Skip this step when the comment pass is off.

1. Read the record `RUN/<item id>.md` and the report `RUN/comments/<item id>-<repo>.md`. Give the user the count of removed and kept comments in the hand-over report.
2. Read the diff of the comment-pass commit. It must change comment lines only. If it changes a code line, revert that commit with `git revert --no-edit <sha>` and stop for the user.
3. Make sure that each public declaration that the branch added has a doc comment, where the project's rules ask for one.
4. Put each comment to restore and each missing doc comment in one local docs-only commit. To restore a comment, take its lines from the file before the pass. Do not push this commit alone. It goes with the next push of the branch: a fix round in step 8 or the merge in step 9.3.
5. If the pass did not finish on a branch (the record says "comment pass: not done"), do the pass yourself as `comment-pass.md` says, with no push. Then do items 2 to 4 for it.
6. Do not run the pass a second time on a branch that it already passed.

## 8. Close the review loop

1. For each branch, compare the pushed head with the SHA that the review last covered (in the record). If a later commit changes code, review the difference: with Codex in the background (`review` or `adversarial-review --wait --base <reviewed SHA> --scope branch`, log in `RUN/reviews/`), or with a Claude reviewer agent that reads only the difference. A difference in comments only needs no review.
2. CodeRabbit, when the settings turn it on and there is no `--no-coderabbit`:
   1. Read its comments on the PR with the git host tool. Ask it for a review (`@coderabbitai review`) only on a final head, and only when it paused or when its automatic review hit its limit.
   2. When it answers that the review is rate limited, read the wait time. If the next slot is more than 20 minutes away, ask the user: "Go on without CodeRabbit (Recommended)" or "Wait for CodeRabbit". With `--auto`, go on without it.
   3. To wait, run `sleep` with Bash `run_in_background` until 2 minutes after the slot, then ask for the review again. Ask three times at most, then ask the question of item 2.2 again.
3. A session fix round is for: an open finding that the run left (`open_findings` in the run index), a high finding that a fixer rejected and the user does not accept (`rejected_findings`), a held item (item 7), a CodeRabbit finding, and an answer of the user that changes the PR. Fix every finding about the ticket, or caused by the branch, in the same PR. Use one Agent with model `opus` in the existing worktree. It follows plan section 8 (build and tests under the locks, the commit rules), keeps the local commit of step 7.4 and pushes it with the fix, pushes once after the last fix of the round, and never force-pushes. Then review the fix commit as item 1 says, and read the comments of its diff yourself.
4. A finding outside the ticket becomes one line under "Known limits" in the PR. A security or data loss problem outside the ticket becomes a question for the user.
5. Stop rule: when a fix commit draws a new high finding, or after two fix rounds (the rounds of the run count), stop and give the user the choice: revert the fix, make one targeted change, or merge with a Known limits line. With `--auto`, allow one targeted change at most. After that, keep the PR as it is with a Known limits line; the PR is not clean, so do not recommend "merge now". Do not build a new mechanism without the user's yes.
6. In rework mode, make sure that the PR description links the earlier PRs and lists each concern with its change. If it does not, add one PR comment that does.
7. A held item: the run pushed its branch and opened no PR, and its record gives the reason. For an open high finding, follow the stop rule of item 5. For a review that did not run, run it by hand. When the item is clean, open its PR with the text rules of the ship step in `queue.js`, then do the tracker writes that the user confirmed.
8. For a change to a user interface, list in the hand-over report the screens and states that a person must check. This plugin does not check screens in a browser.

## 9. Hand over

1. Give the user a short report: the PR links, what changed, the test results, the migration (file and SQL) or none, the Known limits, what a reviewer or tester must check, and the screens to check. With `--auto`, start with the table "Decisions taken for you". For each head, give the CodeRabbit state (reviewed, not reviewed, or off) and the SHA that the review last covered. Name each high finding that a fixer rejected, with the reason, and each tracker write that failed.
2. Ask one question: merge now or leave it open. Ask it also with `--auto`. Recommend "merge now" only when the PR is clean: no open finding, and no high finding that a fixer rejected and the user did not accept.
3. On "merge now", for each PR:
   1. In its worktree, fetch and merge the base branch.
   2. If the base branch brought no new commit, skip the build and the tests: the run tested this tree. Else run the build and the tests under the locks.
   3. If a conflict resolution changed code, run an adversarial review with the base branch as the base.
   4. Push. This push also carries the local commit of step 7.4, if one is left.
   5. Merge the PR with the git host tool: a merge commit, and delete the source branch, unless the project gives a different merge rule.
   6. Tell the user which migration to apply before the deploy.
4. In rework mode, when the user says that the fix is deployed where the person who sent it back tests it: ask the user to confirm two writes, then do them. One tracker comment that mentions that person and answers each concern in one line (what changed, or why nothing changed). Then assign the ticket back to that person and read it back.
5. Do not close the ticket unless the user asks.
6. After the merge, offer to remove the worktree and the local branch of each merged PR. Remove only those that are clean and merged.
7. Tell the user to start the next ticket in a new session (`/clear`). A long session makes each turn slower.

## Never

- Merge without the user's yes, apply a migration, create a ticket, or send a message to a person.
- Push, open a PR or write to the tracker before the run confirmation.
- Force-push, or change a repo that the plan does not name.
