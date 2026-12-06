# ticket-runner

Take tickets from your tracker to reviewed pull requests with a multi-agent workflow in Claude Code. User-invoked only: the skills never start on their own.

A run reads the ticket, scans the code, asks you its questions once, and then starts agents that work in isolated git worktrees. Each change gets a review, and each fix of a review finding gets its own review. A strict comment pass removes needless comments before the first push. At the end you get one PR per ticket and repo, and one merge question.

## Contents

- [What you get](#what-you-get)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Per-project setup](#per-project-setup)
- [How a run works](#how-a-run-works)
- [What needs your confirmation](#what-needs-your-confirmation)
- [Files that a run writes](#files-that-a-run-writes)
- [Known limits](#known-limits)
- [Troubleshooting](#troubleshooting)

## What you get

### Skills (slash commands)

| Slash command | What it does |
|---|---|
| `/ticket-runner:ticket <KEY>` | Takes one ticket to a reviewed PR that is ready to merge. The argument can also be a ticket link, or a link to one comment of the ticket. |
| `/ticket-runner:wave [<KEY> ...]` | Takes a batch of tickets to reviewed PRs in parallel lanes, then merges the PRs that you approve. The argument is a list of keys, a tracker query, or nothing (your open tickets). |

Both skills accept two flags:

| Flag | Effect |
|---|---|
| `--auto` | The run takes the recommended option of each question and records it in the plan. It still asks the run confirmation, each question that has no recommended option, each new mechanism (for example a scheduled job or a new table), and the merge question. |
| `--no-coderabbit` | The run does not use CodeRabbit, also when the settings turn it on. |

### Workflows

The skills start these workflows with the Workflow tool. Claude Code also shows them as `/ticket-runner:scan` and `/ticket-runner:queue`, but they need the arguments that a skill gives them. Do not run them yourself.

| Workflow | What it does |
|---|---|
| `ticket-runner:scan` (`workflows/scan.js`) | A read-only scan for `/ticket-runner:wave`: one scout for each cluster of related tickets. It reports the evidence for each ticket and the files that more than one ticket changes. |
| `ticket-runner:queue` (`workflows/queue.js`) | For each item of the plan: implement, review, fix, comment pass, then push and open the PR. Lanes run in parallel. |

## Prerequisites

- **Claude Code with the Workflow tool.** The skills stop and tell you if the tool is not available.
- **Access to your tracker**: an MCP server (for example for Jira or Linear) or a CLI (`gh` for GitHub issues, `glab` for GitLab issues).
- **Access to your git host to open PRs**: `gh`, `glab`, or the [`git-platform`](../git-platform/README.md) plugin of this marketplace.
- **Optional: Codex.** With the [Codex plugin](https://github.com/openai/codex-plugin-cc) installed, Codex reviews each branch. Without it, a separate Claude agent reviews each branch.
- **Optional: CodeRabbit.** When you turn it on in the settings, the run reads the CodeRabbit comments on each PR and fixes the findings about the ticket.

## Installation

Inside Claude Code:

```
/plugin marketplace add dilee/claude-extensions
/plugin install ticket-runner@dilee
```

## Per-project setup

The plugin reads the "Project conventions" block in your project's `CLAUDE.md` or `AGENTS.md`. The `dev-workflow` plugin reads the same block. Every field is optional, but each field that you set stops a guess.

````markdown
## Project conventions (read by Claude Code extensions)

- Tracker: Jira                        # Jira | Linear | GitHub | GitLab
- Ticket key format: `PROJ-\d+`
- Integration branch: `main`
- Test command: `npm test`
- Build command: `npm run build`
- Lint command: `npm run lint`
- Setup command: `npm ci`              # runs once in each new worktree
- Work status: In Progress             # set when the run starts
- Review status: In Review             # set when the PR is open
- Run folder: `.ticket-runner/runs`
- Reviewer: codex                      # codex | claude
- CodeRabbit: off                      # on | off
- Comment pass: on                     # on | off
- Implementer model: opus              # the model of the implement and fix agents
````

A project with more than one repository adds a `Repos` list. Each repo can have its own path, base branch and commands:

````markdown
- Repos:
  - `api`: path `../acme-api`, base `origin/main`, build `npm run build`, test `npm test`, docs `docs/`
  - `web`: path `../acme-web`, base `origin/main`, build `pnpm build`, test `pnpm test`, docs `docs/`
````

Add the run folder to `.gitignore`. The full list of fields and their defaults is in [`references/settings.md`](./references/settings.md).

## How a run works

```
/ticket-runner:ticket PROJ-123
  1. Read the ticket. Decide the mode: new work, or rework after a merged PR.
  2. Scan the code (one read-only scout; a scan workflow for a wave).
  3. Ask you every question in one batch, and the run confirmation.
  4. Write the plan: decisions, repos and commands, rules, spec.
  5. Workflow, for each item:
       implement (one worktree per repo)
       -> review each branch, and a docs check
       -> fix round -> review of the fix   (two rounds at most)
       -> strict comment pass
       -> push, open the PR, tracker comment
  6. Check the comment pass. Review each later commit. CodeRabbit, if on.
  7. Report, then one merge question.
```

Some rules that every agent follows (the full list is in [`references/agent-rules.md`](./references/agent-rules.md)):

- One PR fixes the whole ticket. The run never proposes a follow-up ticket. A finding that is not about the ticket goes into the "Known limits" section of the PR.
- Each agent works in its own worktree. It never changes your main checkout.
- Heavy commands (setup, build, full test) run under a lock, so parallel lanes do not overload the computer.
- An item with a high finding that is still open after two fix rounds gets no PR. The run pushes its branch and tells you what to decide.
- A wave merges in a fixed order. Before the first merge, it builds and tests the combined result of all the PRs once.

## What needs your confirmation

| Action | When the run asks |
|---|---|
| Move the ticket to the work status, push branches, open PRs, write tracker comments, move the ticket to the review status, and the PR comments that the run can need (a CodeRabbit review request, a rework note) | Once, in the run confirmation, before the first agent starts. You can choose "Run without tracker writes". |
| Merge | The merge question at the end. `--auto` never merges without your yes. |
| Hand a rework ticket back to the person who sent it back | A separate question, after you say that the fix is deployed. |

The run never applies a database migration, never creates a ticket, never force-pushes and never closes a ticket unless you ask.

## Files that a run writes

| Path | Contents |
|---|---|
| `<run folder>/ticket/<KEY>/` | The plan, the leads, one record file per item, review logs, comment pass reports, build and test logs, and the index of the run (`/ticket-runner:ticket`). |
| `<run folder>/<date>-w<N>/` | The same for a wave, plus the scan and the merge record (`/ticket-runner:wave`). |
| `<run folder>/locks/` | The lock files of heavy commands. |
| `<repo path>.worktrees/<branch>/` | One worktree per branch, next to each repo. The run offers to remove them after the merge. |

## Known limits

- The plugin does not check user interface changes in a browser. The hand-over report lists the screens and states that a person must check.
- The parts of a ticket that changes more than one repo run in one item (one implementer changes each repo against the interface in the plan), or one after the other. They do not run at the same time.
- A ticket that must wait until another PR is merged and deployed goes into a later wave.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| The skill stops with "the Workflow tool is not available" | The plugin needs the Workflow tool of Claude Code. Update Claude Code. |
| An item is "blocked: leftover worktree or branch" | An earlier run left a worktree or a branch. Run the skill again and choose "continue" when it asks about the earlier run, or remove the worktree and the branch yourself. |
| An item is held with "review did not run" | The reviewer failed two times. Review the branch by hand, or run the skill again with the same ticket and choose "continue". |
| The run asks for a command | The settings block has no build, test or lint command, and the run could not find one. Add the command to the block. |
