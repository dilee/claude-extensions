# Settings of ticket-runner

The skills read the settings from the "Project conventions" block in the `CLAUDE.md` or `AGENTS.md` of the project. The `dev-workflow` plugin of this marketplace reads the same block. Every field is optional.

## The block

````markdown
## Project conventions (read by Claude Code extensions)

- Tracker: Jira                        # Jira | Linear | GitHub | GitLab
- Ticket key format: `PROJ-\d+`
- Integration branch: `main`           # the base branch of every PR; a bare name becomes origin/<name>
- Test command: `npm test`
- Build command: `npm run build`
- Lint command: `npm run lint`
- Setup command: `npm ci`              # runs once in each new worktree
- Start statuses: To Do, In Progress   # a ticket in another status is left out
- Work status: In Progress             # set when the run starts
- Review status: In Review             # set when the PR is open
- Run folder: `.ticket-runner/runs`    # relative to the project root
- Reviewer: codex                      # codex | claude
- CodeRabbit: off                      # on | off
- Comment pass: on                     # on | off
- Implementer model: opus              # the model of the implement and fix agents
- Implementer effort: high             # low | medium | high | xhigh | max
````

## Repos

A project with more than one repository adds a `Repos` list to the block. Each entry gives a short name and the fields of that repo. A field of an entry replaces the field of the block for that repo only.

````markdown
- Repos:
  - `api`: path `../acme-api`, base `origin/main`, setup `npm ci`, build `npm run build`, test `npm test`, lint `npm run lint`, docs `docs/`
  - `web`: path `../acme-web`, base `origin/main`, setup `pnpm install`, build `pnpm build`, test `pnpm test`, lint `pnpm lint`, docs `docs/`
````

A `path` is relative to the project root, or absolute. A `base` is a remote ref such as `origin/main`; a bare branch name becomes `origin/<name>`.

## Defaults

When a field is not in the block, the skills use these values:

| Field | Default |
|---|---|
| Tracker | Find it from the ticket key and the tools that the session has. If two trackers are possible, ask the user. |
| Ticket key format | `[A-Z]+-\d+` for Jira and Linear, `#?\d+` for GitHub and GitLab issues |
| Integration branch | `origin/develop` if the repo has a `develop` branch, else the default branch of `origin` |
| Test, build, lint and setup commands | Find them in the project docs, the `Makefile`, `package.json` or the build files. If you cannot find a command, ask the user once and tell the user to add it to the block. |
| Start statuses | To Do, In Progress (or the open state of the tracker) |
| Work status | In Progress (GitHub and GitLab: none). The skills read the statuses that the ticket can move to; if this status does not exist, they ask which one to use. |
| Review status | In Review (GitHub and GitLab: none), with the same check |
| Run folder | `.ticket-runner/runs` |
| Reviewer | `codex` when the Codex plugin is installed, else `claude` |
| CodeRabbit | off |
| Comment pass | on |
| Implementer model | opus |
| Implementer effort | high |
| Repos | One repo, named `app`: the git repository of the project root |

## Ticket keys

For a Jira or Linear key, `<KEY>` is the key, for example `PROJ-1234`. For a GitHub or GitLab issue number, `<KEY>` is `issue-<number>`, for example `issue-123`. The skills use `<KEY>` in branch names, paths, plan headings and commit subjects, and the number itself to read the issue.

## Branch and commit names

The skills follow the `branch-naming` rules of `dev-workflow`, and any branch rule in the project's `CLAUDE.md` or `AGENTS.md`:

- A bug: `bugfix/<KEY>`. Any other ticket type: `feature/<KEY>`.
- A second run on a ticket that came back from review after its merge: add `-rework<N>`, for example `bugfix/PROJ-1234-rework1`.

The commit subject is `fix: <KEY> <what changed>` for a bug and `feat: <KEY> <what changed>` for other types, unless the project gives a different commit rule.

## Files that a run writes

A run writes its plan, its scan, the agent records and the logs in the run folder. Add the run folder to `.gitignore`. The worktrees go next to each repo, in `<repo path>.worktrees/`.
