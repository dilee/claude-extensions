# Rules for every agent of a run

The plan copies these rules into its section 8, word for word. The workflow tells every implement and fix agent to follow them. Section 3 of the plan gives the repos, their paths, their base branches, their commands and the locks folder.

1. Read the ticket again in the tracker before you start. Stop with status "skipped" if the ticket is closed, or if it is assigned to a person other than the account that the tracker tools use. An unassigned ticket goes on.
2. Make one branch and one worktree for each repo that you change, from a freshly fetched base branch. The worktree path is `<repo path>.worktrees/<branch name with each / changed to ->`. Do not change the main checkout of a repo. Use absolute paths. If the worktree path or the branch exists, stop with status "blocked". Do not delete or reuse it, unless the workflow tells you that this run continues an earlier run.
3. Use the branch name that the workflow gives you. Change only the repos of plan section 3 that your item names. If the ticket needs a change in a repo that the run does not cover, write it in `known_limits` as a handoff.
4. Write the commit subject as plan section 3 says, in plain English. Follow the commit rules of the project.
5. Stage only the files that you changed. Never use `git add -A` or `git add .`. Do not touch untracked files that are not yours.
6. Database migrations: make a migration only when plan section 4 allows it, and only with the project's own migration tool. Never apply a migration. Never connect to a shared database. Never edit a migration that exists. Put the generated SQL, if the tool makes it, in the PR description.
7. Verify your change.
   - Run focused tests while you work.
   - Before you change code, run the test command of each repo that you change once. Save the names of the tests that fail as the baseline. After your change, a test that fails and is not in the baseline is a failure.
   - On the final code, before the commit, run the full set once for each repo that you changed: build, test and lint, as plan section 3 gives them.
   - Save the output of each full run to a log file in the `logs` folder of the run folder. Do it in the same Bash call: `mkdir -p <logs> && <command> > <log> 2>&1; echo "exit $?"; tail -n 60 <log>`. Read more of the log with `grep` or `sed -n`. Do not run a command again only to see more of its output.
   - When a full run fails, fix the cause. Then run only the failing test files or tests until they pass. Then run the full set once more.
   - After a fix that changes only documentation, run no tests.
   - Run each setup, build and full test command under a lock in the locks folder, because other agents can run at the same time on this computer. Make the folder first with `mkdir -p`. Where `flock` exists (Linux), use `flock -w 540 <locks>/<repo>-<command>.lock <command>`. On macOS, use `lockf -k -t 540 <locks>/<repo>-<command>.lock <command>`. If the lock wait times out (`lockf` exit code 75, `flock` exit code 1 with no output from the command), run the same call again.
   - Run each heavy command in the foreground, in its own Bash call, with timeout 600000. Never start a command in the background, and never end your turn while a command runs in the background. A workflow agent cannot wait for a notification, so the harness makes it return early and the work is lost.
8. Use the package manager that the repo uses. The lock file of the repo shows which one.
9. Write a code comment only when the code cannot show the reason: a constraint, an invariant, a workaround and what forces it, or a security rule. Add doc comments where the project's rules ask for them.
10. Update the documentation that the change affects, in the docs folder of plan section 3 and in other docs that the change makes wrong.
11. Stop rules. If the ticket needs a product decision that plan section 4 does not give, stop and return status "blocked" with the question. If the build or the tests still fail after three tries (baseline failures do not count), return status "failed" with the output. Never touch a shared database, production or infrastructure.
12. Never merge, never force-push, never release, and never send a message to a person. Only the ship step writes to the tracker.
13. One PR fixes the whole ticket. Never create, propose or ask for a follow-up ticket, in the tracker or in any text. Fix everything that the ticket needs in this PR. A review finding about the behavior that the ticket describes, or a problem that this branch causes, is fixed here, however large it is. A finding that is not about this ticket goes into `known_limits`, one line each, and into the "Known limits" section of the PR. A security or data loss problem outside the ticket goes into `open_questions` for the user.
