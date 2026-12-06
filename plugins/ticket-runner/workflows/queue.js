export const meta = {
  name: 'queue',
  description: 'Take planned tickets to pull requests: implement in worktrees, review, fix, strict comment pass, then one PR per branch',
  whenToUse: 'Started by the ticket-runner skills with args.pluginRoot, plan, scan, runDir, repos and items. See skills/ticket/SKILL.md step 6.',
  phases: [
    { title: 'Implement', detail: 'One implementer per item, one worktree per repo' },
    { title: 'Review', detail: 'A review of each branch (Codex or a Claude reviewer) and a docs check; each fix round gets its own review' },
    { title: 'Fix', detail: 'Fix rounds for the review and docs findings, with one escalation at most' },
    { title: 'Comments', detail: 'A strict comment pass on each branch before its first push' },
    { title: 'Ship', detail: 'Push, PR, tracker writes when every PR exists, and the record file' },
    { title: 'Summary', detail: 'The index of the run' },
  ],
}

const A = args || {}
const ROOT = A.pluginRoot
const PLAN = A.plan
const SCAN = A.scan
const RUN_DIR = A.runDir
const LABEL = A.label || 'run'
const REPOS = A.repos || {}
const REPO_NAMES = Object.keys(REPOS)
const ITEMS = Array.isArray(A.items) ? A.items : []
const off = v => v === false || v === null || ['off', 'no', 'false', 'none', ''].includes(String(v).trim().toLowerCase())
const TRACKER = A.tracker || 'the tracker'
const trackerWrites = A.trackerWrites !== undefined && !off(A.trackerWrites)
const REVIEW_STATUS = A.reviewStatus !== undefined && !off(A.reviewStatus) ? String(A.reviewStatus) : ''
const CODEX = A.codex || ''
const REVIEWER = A.reviewer === 'codex' && CODEX ? 'codex' : 'claude'
const commentPassOn = A.commentPass === undefined || !off(A.commentPass)
const MAX_FIX_ROUNDS = A.maxFixRounds || 2
const continueExisting = !!A.continueExisting
const only = Array.isArray(A.only) && A.only.length ? A.only : null
const LOCKS = A.locks || `${RUN_DIR}/locks`

const missingArgs = ['pluginRoot', 'plan', 'scan', 'runDir'].filter(k => !A[k])
if (missingArgs.length || !ITEMS.length || !REPO_NAMES.length) {
  log(`Missing args: ${missingArgs.concat(ITEMS.length ? [] : ['items']).concat(REPO_NAMES.length ? [] : ['repos']).join(', ')}`)
  return { label: LABEL, results: [] }
}
if (A.reviewer === 'codex' && !CODEX) log('reviewer is codex but args.codex is empty: a Claude reviewer reviews each branch')

const normBase = b => {
  const s = String(b || 'origin/main').trim().split(/\s+/)[0]
  return s.startsWith('origin/') || s.startsWith('refs/') ? s : `origin/${s}`
}
const normImplBase = (b, repo) => {
  const s = String(b || '').trim().split(/\s+/)[0]
  if (!s) return REPOS[repo] ? REPOS[repo].base : 'origin/main'
  return /^[0-9a-f]{7,40}$/.test(s) ? s : normBase(s)
}
for (const n of REPO_NAMES) REPOS[n].base = normBase(REPOS[n].base)

for (const it of ITEMS) {
  it.id = it.id || it.key
  it.model = it.model || 'opus'
  it.effort = it.effort || 'high'
  it.review = it.review === 'adversarial' ? 'adversarial' : 'standard'
  it.final = it.final !== false
  it.docs = Array.isArray(it.docs) ? it.docs : it.repos
}

const selected = ITEMS.filter(it => !only || only.includes(it.id) || only.includes(it.key))
if (!selected.length) {
  log(`No items for only=${JSON.stringify(only)}`)
  return { label: LABEL, results: [] }
}

const invalid = {}
const lanes = {}
for (const it of selected) {
  const bad = (it.repos || []).filter(r => !REPOS[r])
  if (!it.key || !it.branch || !(it.repos || []).length) invalid[it.id] = 'the item needs key, branch and repos'
  else if (bad.length) invalid[it.id] = `unknown repos: ${bad.join(', ')}`
  const lane = it.lane || 'A'
  if (it.dependsOn && selected.some(x => x.id === it.dependsOn)) {
    const laneItems = lanes[lane] || []
    if (!laneItems.some(x => x.id === it.dependsOn)) invalid[it.id] = `dependsOn ${it.dependsOn} must be an earlier item of lane ${lane}`
  }
  if (!lanes[lane]) lanes[lane] = []
  lanes[lane].push(it)
}
for (const [id, why] of Object.entries(invalid)) log(`${id}: not run: ${why}`)

log(`Run ${LABEL}: ${selected.length} items in lanes ${Object.keys(lanes).join(', ')}. Reviewer ${REVIEWER}. Tracker writes ${trackerWrites ? 'on' : 'off'}.`)

const BRANCH = {
  type: 'object',
  properties: {
    repo: { type: 'string', enum: REPO_NAMES },
    branch: { type: 'string' },
    worktree: { type: 'string', description: 'Absolute path' },
    base: { type: 'string', description: 'The ref that the branch was made from, for example origin/main' },
    head: { type: 'string', description: 'Commit SHA of the branch head after the last local commit' },
    commits: { type: 'array', items: { type: 'string' } },
  },
  required: ['repo', 'branch', 'worktree', 'base', 'head', 'commits'],
}
const CMDS = { type: 'array', items: { type: 'object', properties: { cmd: { type: 'string' }, result: { type: 'string' } }, required: ['cmd', 'result'] } }
const IMPL = {
  type: 'object',
  properties: {
    key: { type: 'string' },
    status: { type: 'string', enum: ['done', 'blocked', 'failed', 'skipped'] },
    reason: { type: 'string', description: 'Why blocked, failed or skipped; empty when done' },
    branches: { type: 'array', items: BRANCH },
    files_changed: { type: 'array', items: { type: 'string' } },
    commands: CMDS,
    baseline_failures: { type: 'array', items: { type: 'string' }, description: 'Tests that failed before your change' },
    migration_sql: { type: 'string', description: 'Generated SQL, or empty' },
    open_questions: { type: 'array', items: { type: 'string' } },
    known_limits: { type: 'array', items: { type: 'string' }, description: 'Problems that are not about this ticket, one line each' },
    notes: { type: 'string' },
  },
  required: ['key', 'status', 'reason', 'branches', 'files_changed', 'commands', 'baseline_failures', 'migration_sql', 'open_questions', 'known_limits', 'notes'],
}
const FINDING = {
  type: 'object',
  properties: {
    severity: { type: 'string', enum: ['high', 'medium', 'low'] },
    file: { type: 'string' },
    line: { type: 'string' },
    summary: { type: 'string' },
  },
  required: ['severity', 'file', 'line', 'summary'],
}
const REVIEW = {
  type: 'object',
  properties: {
    ran: { type: 'boolean' },
    head: { type: 'string', description: 'The commit SHA that the review covered' },
    command: { type: 'string' },
    findings: { type: 'array', items: FINDING },
    excerpt: { type: 'string', description: 'At most 3000 characters of the review text' },
  },
  required: ['ran', 'head', 'command', 'findings', 'excerpt'],
}
const DOCS = {
  type: 'object',
  properties: {
    needs_update: { type: 'boolean' },
    items: { type: 'array', items: { type: 'object', properties: { doc: { type: 'string' }, change: { type: 'string' } }, required: ['doc', 'change'] } },
  },
  required: ['needs_update', 'items'],
}
const FIX = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['done', 'failed'] },
    applied: { type: 'array', items: { type: 'object', properties: { finding: { type: 'string' }, change: { type: 'string' } }, required: ['finding', 'change'] } },
    skipped: { type: 'array', items: { type: 'object', properties: { finding: { type: 'string' }, severity: { type: 'string', enum: ['high', 'medium', 'low'] }, reason: { type: 'string', description: 'Starts with "known limit:" for a right finding outside the ticket; else why the finding is wrong' } }, required: ['finding', 'severity', 'reason'] } },
    escalate: { type: 'boolean', description: 'True when a high finding is disputed or needs a design change' },
    escalate_reason: { type: 'string' },
    code_changed: { type: 'boolean', description: 'False when only docs changed' },
    heads: { type: 'array', items: { type: 'object', properties: { repo: { type: 'string' }, head: { type: 'string' } }, required: ['repo', 'head'] } },
    known_limits: { type: 'array', items: { type: 'string' }, description: 'Problems that are not about this ticket, one line each' },
    open_questions: { type: 'array', items: { type: 'string' }, description: 'Security or data loss problems outside the ticket, for the user' },
    commands: CMDS,
  },
  required: ['status', 'applied', 'skipped', 'escalate', 'escalate_reason', 'code_changed', 'heads', 'known_limits', 'open_questions', 'commands'],
}
const SHIP = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['done', 'partial', 'failed'] },
    prs: { type: 'array', items: { type: 'object', properties: { repo: { type: 'string' }, url: { type: 'string' } }, required: ['repo', 'url'] } },
    heads: { type: 'array', items: { type: 'object', properties: { repo: { type: 'string' }, branch: { type: 'string' }, head: { type: 'string' }, pushed: { type: 'boolean' } }, required: ['repo', 'branch', 'head', 'pushed'] } },
    tracker: { type: 'string', description: 'The tracker writes done, or "off", or "failed: <reason>", or "none: <reason>"' },
    record_file: { type: 'string' },
    notes: { type: 'string' },
  },
  required: ['status', 'prs', 'heads', 'tracker', 'record_file', 'notes'],
}
const KEPT = { type: 'object', properties: { location: { type: 'string' }, comment: { type: 'string' }, reason: { type: 'string' } }, required: ['location', 'comment', 'reason'] }
const STRICT = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['done', 'blocked', 'failed'] },
    reason: { type: 'string', description: 'Why blocked or failed; empty when done' },
    removed: { type: 'integer' },
    shortened: { type: 'integer' },
    kept: { type: 'array', items: KEPT, description: 'Each comment that stays and is not a doc comment, with the reason' },
    start_head: { type: 'string' },
    end_head: { type: 'string', description: 'HEAD after the pass; equal to start_head when nothing changed or the commit was removed' },
    report_file: { type: 'string' },
    commands: CMDS,
  },
  required: ['status', 'reason', 'removed', 'shortened', 'kept', 'start_head', 'end_head', 'report_file', 'commands'],
}

const recordPath = it => `${RUN_DIR}/${it.id}.md`
const worktreePath = (it, repo) => `${REPOS[repo].path}.worktrees/${it.branch.replace(/\//g, '-')}`
const baseOf = repo => REPOS[repo].base
const sameSha = (a, b) => !!a && !!b && (String(a).startsWith(String(b)) || String(b).startsWith(String(a)))
const shQuote = s => `'${String(s).replace(/'/g, `'\\''`)}'`

const COMMON = `You work on run "${LABEL}" of ticket-runner.
- Your current directory can be unrelated. Use absolute paths, and "git -C <path>" or "cd <worktree> && ..." in one Bash command.
- The plan is ${PLAN}. Read section 3 (repos and commands), section 8 (rules for every agent) and the section 11 spec of your ticket before you act. Follow them exactly.
- The scan evidence for your ticket is in ${SCAN} under the heading of the ticket key. Treat it as leads to confirm, not as facts.
- When you need two or more reads or searches that do not depend on each other, send them in one message as separate tool calls.
- Heavy commands follow rule 7 of section 8: under a lock in ${LOCKS}, in the foreground, each in its own Bash call with timeout 600000. Never end your turn while a command runs in the background.
- Save the output of each build, full test or lint run to a log file in ${RUN_DIR}/logs, as rule 7 says.
- One PR fixes the whole ticket (rule 13). Never propose a follow-up ticket. A finding that is not about this ticket goes into known_limits as one line. A security or data loss problem outside the ticket goes into open_questions.`

function implementPrompt(it) {
  const parent = it.dependsOn ? (selected.find(x => x.id === it.dependsOn) || { id: it.dependsOn }) : null
  const parentRecord = parent ? recordPath(parent) : ''
  const parentInRun = parent && selected.some(x => x.id === it.dependsOn)
  const gates = []
  if (parent && !parentInRun) {
    gates.push(`This item depends on ${it.dependsOn}, which an earlier run shipped. Read its record file ${parentRecord}. If the file is missing, or its status is not "done", return "blocked" with the reason "${it.dependsOn} did not ship".`)
  }
  if (parent && it.stack) {
    gates.push(`This item is stacked on ${it.dependsOn}, which shipped and is not merged yet. Read its record file ${parentRecord} for its branch and its pushed head in each repo. In each repo where ${it.dependsOn} has a branch, run git fetch origin and make your worktree from that pushed head (origin/<its branch>), not from the base branch, and put that head SHA in "base". In a repo where it has no branch, make the worktree from the freshly fetched base branch. Never change the branch of ${it.dependsOn}. If its record file or its pushed head is missing, return "blocked" with the reason "stack base missing".`)
  } else if (parent) {
    gates.push(`This item follows ${it.dependsOn}. Read its record file ${parentRecord}: its branches, its PRs and the interface that it changed (routes, fields, types, events). Build against that interface. Do not change the branch of ${it.dependsOn}.`)
  }
  const gateText = gates.length ? gates.join('\n   ') : 'No gate for this item.'
  const wts = it.repos.map(r => `${worktreePath(it, r)} (repo ${r} at ${REPOS[r].path}, base ${baseOf(r)})`).join('; ')
  const leftoverRule = continueExisting
    ? `If a worktree path or the local branch exists from an earlier run of this item that stopped before it shipped, reuse it. First make sure that it did not ship: no PR from the branch, and the record file ${recordPath(it)} does not say "done". If it shipped, return "blocked" with the reason "already shipped". Else read its commits, its full diff and the uncommitted changes (git status, git diff), compare them with the spec, finish what is missing, and go on with step 6. Do not reset, rebase or delete the earlier commits. For a reused branch, take the test baseline of step 4 from a temporary detached worktree of the base branch, then remove that temporary worktree.`
    : `If a worktree path or the local branch exists, do not delete or reuse it: return "blocked" with the reason "leftover worktree or branch", and write the record file ${recordPath(it)} with that reason.`
  return `${COMMON}

Your item: ${it.key} (item id ${it.id}). Branch name: ${it.branch}. Repos that you can change: ${it.repos.join(', ')}.

Do these steps in this order:
1. Read ${it.key} in ${TRACKER} (rule 1 of section 8). If the rule says stop, return status "skipped".
2. Gates.
   ${gateText}
   If a gate fails, return "blocked" or "skipped" with the reason, write the record file ${recordPath(it)} with the reason, and stop.
3. Make a worktree only for each repo that you change: ${wts}. ${leftoverRule} If the repo needs local files that git does not track to build or test (for example a .env file), copy them from the main checkout. Do not read them and do not commit them. Then run the setup command of the repo, if plan section 3 gives one, under its lock.
4. Run the test baseline of rule 7 once for each repo that you change. Save its output to ${RUN_DIR}/logs/${it.id}-<repo>-baseline.log and put the failing test names in baseline_failures.
5. Implement the spec. Copy the nearest existing pattern. Add the tests that the spec names. Run focused tests while you work.
6. On the final code, run the full verification of rule 7 once for each repo that you changed. Fix what you broke; three tries at most. A baseline failure does not count. A new failure does. If a full run fails, fix the cause, run only the failing tests until they pass, then run the full set once more.
7. Commit locally (rules 4 and 5). Do not push. Put the head SHA of each branch in "head".

Return the result object with "key" set to "${it.key}". List each command that you ran, with its result in one line.`
}

function codexPrompt(it, br, pass, fixDelta) {
  const baseFocus = it.focus || `Judge this branch against ${it.key} only. Challenge the design choices and assumptions of this change`
  const focus = fixDelta ? `This diff is a fix round only: the commits after ${br.base}. Judge whether each fix is right and whether it causes a new problem. ${baseFocus}` : baseFocus
  const sub = it.review === 'adversarial'
    ? `adversarial-review --wait --base ${br.base} --scope branch ${shQuote(focus)}`
    : `review --wait --base ${br.base} --scope branch`
  const logFile = `${RUN_DIR}/reviews/${it.id}-${br.repo}-pass${pass}.log`
  return `You are a thin wrapper around the Codex CLI. Do not read the code, do not judge it, and do not change a file in the repo.
A review takes about 4 to 10 minutes, and more when several run at the same time. The review process must stay alive until it ends, so start it in the background and wait on its job.
1. Run this Bash command with run_in_background set to true and timeout 3600000. Do not end your turn after it; go to step 2 at once:
   mkdir -p ${shQuote(`${RUN_DIR}/reviews`)} && cd ${shQuote(br.worktree)} && git rev-parse HEAD > ${shQuote(`${logFile}.head`)} && node ${shQuote(CODEX)} ${sub} > ${shQuote(logFile)} 2>&1
2. Find the job id: run  node ${shQuote(CODEX)} status --cwd ${shQuote(br.worktree)} --json  and take the id of the newest job in "running" whose kind is review or adversarial-review. If there is none yet, run the same command again (five tries at most).
3. Wait: run  node ${shQuote(CODEX)} status <job-id> --cwd ${shQuote(br.worktree)} --wait --timeout-ms 540000 --json  with Bash timeout 600000. If the job status is still queued or running, run it again (eight tries at most).
4. Run  node ${shQuote(CODEX)} result <job-id> --cwd ${shQuote(br.worktree)} --json > ${shQuote(`${logFile}.json`)}  and read that file.
   a. If storedJob.result holds a findings array (an adversarial review stores one in a nested result object), use it. Severity: critical and high become high, medium stays medium, low stays low. Use file and line_start to line_end for "file" and "line", and title plus body for "summary".
   b. If there is no findings array, read the review text (storedJob.rendered, or the log file ${logFile}). A standard review writes lines like "- [P1] title ... path:lines" with an indented body: P0 and P1 become high, P2 becomes medium, P3 becomes low. An adversarial review writes lines like "- [high] title (path:lines)".
   c. If the review text says that there are no findings (for example "No material findings."), return an empty list.
   d. If you find no findings and no clear statement that there are none, return ran=false. Never guess.
5. Put the content of ${logFile}.head in "head", the step 1 command in "command", and the first 3000 characters of the review text, unchanged, in "excerpt".
6. If the review fails or never ends, return ran=false and the error in "excerpt".`
}

function claudeReviewPrompt(it, br, fixDelta) {
  const scope = fixDelta
    ? `This review covers one fix round only: the commits after ${br.base}. Judge whether each fix is right and whether it causes a new problem.`
    : `This review covers the full branch: the commits after ${br.base}.`
  const hard = it.review === 'adversarial'
    ? ` Also challenge the design and its assumptions. ${it.focus || `Judge this branch against ${it.key} only.`} Look hard at concurrency, transactions, permissions, data isolation and failure paths.`
    : ''
  return `You review one branch of run "${LABEL}" of ticket-runner. You only read: change no file, do not commit, do not push, do not write to the tracker.
Use absolute paths and "git -C <path>" in each Bash command.

Branch ${br.branch} in repo ${br.repo}, worktree ${br.worktree}. Ticket: ${it.key}. The spec is the section 11 entry of ${it.key} in ${PLAN}, with the decisions of section 4. ${scope}

Steps:
1. Put the output of git -C ${shQuote(br.worktree)} rev-parse HEAD in "head", and the diff command of step 2 in "command".
2. Read git -C ${shQuote(br.worktree)} diff ${br.base}...HEAD, and read the code around each change.
3. Find real defects only: behavior that differs from the spec, a bug, a case that the change misses, a security or data problem, or a test that does not prove the change.${hard} Do not report style points that a linter finds.
4. Each defect is one finding: severity high (a wrong result, data loss, a security hole or a crash), medium (a real defect with a small effect) or low; the file; the line or the range; and a summary that says what fails and when.
5. Put a short summary of the review, at most 3000 characters, in "excerpt", and set ran to true. If you cannot read the branch, return ran false with the reason in "excerpt". Never guess.`
}

function docsPrompt(it, br) {
  const docs = REPOS[br.repo].docs ? ` The docs folder of this repo is ${REPOS[br.repo].docs}.` : ''
  return `Find the documentation updates that the change on branch ${br.branch} needs and that are not made yet.
Worktree: ${br.worktree}. Run git -C ${shQuote(br.worktree)} diff ${br.base}...HEAD and read the docs that the change affects: API references, feature docs, setup guides and the README.${docs}
Ticket: ${it.key}. Spec: section 11 of ${PLAN}.
Report only. Do not edit a file. Return needs_update false and an empty list when nothing is missing.`
}

function fixPrompt(it, impl, found, docs, escalated, fixModel, round) {
  const decide = `1. For each finding, read the code and decide whether it is right. A finding is wrong only when you can show why: skip it with its severity and the reason. A right finding about the behavior that the ticket describes, or caused by this branch, must be fixed now; it is never skipped. Skip a right finding only when it is not about this ticket, with its severity and the reason "known limit: <one line>", and put it in known_limits too. Put a security or data loss problem outside the ticket in open_questions. Never use the reason "follow-up" and never suggest a ticket.`
  const escalate = fixModel === 'opus'
    ? 'Set "escalate" to false and decide each finding yourself.'
    : 'Set "escalate" to true only if a high finding needs a design change or you dispute a high finding.'
  return `${COMMON}

Your item: ${it.key} (item id ${it.id}). The implementer finished these branches: ${JSON.stringify(impl.branches)}.
Baseline test failures (they do not count): ${JSON.stringify(impl.baseline_failures || [])}.
This is fix round ${round} of at most ${MAX_FIX_ROUNDS}. A review of your commits follows it.
${escalated ? `You are the escalation fixer. The first fixer raised this: ${escalated}. Decide it, fix what is right, and give the reason for each finding that you do not fix.\n` : ''}
Review findings, per branch:
${JSON.stringify(found, null, 1)}

Docs findings:
${JSON.stringify(docs, null, 1)}

Steps:
${decide}
2. Fix the right findings in the worktree. Make the docs updates.
3. If you changed code, run the full verification of rule 7 again for each repo that you changed. If a full run fails, fix the cause, run only the failing tests until they pass, then run the full set once more. If you changed only docs, run no tests and set code_changed to false.
4. Commit locally (rules 4 and 5). Do not push. Put the new head SHA of each branch in "heads".
5. ${escalate}

Return the result object.`
}

function prInstructions(it, impl, extra) {
  const parentRecord = it.dependsOn ? recordPath(selected.find(x => x.id === it.dependsOn) || { id: it.dependsOn }) : ''
  const bases = it.stack ? 'the base branch of the repo (not the branch it is stacked on)' : 'the base branch of the repo (the "base" of the branch without "origin/")'
  const stackNote = it.stack ? ` This branch is stacked on ${it.dependsOn}, so its PR shows the commits of ${it.dependsOn} until that PR merges. Start the description with that fact, the link of the PR of ${it.dependsOn} (from ${parentRecord}), and "merge that PR first".` : ''
  const partNote = it.dependsOn && !it.stack ? ` Link the PR of ${it.dependsOn} (from ${parentRecord}${extra.parentPrs.length ? `: ${extra.parentPrs.map(p => p.url).join(' ')}` : ''}) and say which PR must merge first.` : ''
  return `For each branch, open one pull request into ${bases}. First find out whether a PR from this branch exists (from an earlier run); if one exists, use it. Use the tool of the git host that the session has: gh pr create for GitHub, glab mr create for GitLab, or the git-platform MCP tools when they are loaded. For another host, use its MCP tools or its CLI. Never guess a tool name.
   Title: "${it.key} <what changed, in plain English>". Description: the problem, the fix, the tests and their results, the migration SQL if there is one (${impl.migration_sql ? 'there is one' : 'none'}), what a reviewer or tester must check, and a "Known limits" section with the known limits and the findings skipped as known limits (omit it when there are none; never call them follow-ups or suggest tickets). Follow the PR rules of the project.${stackNote}${partNote}`
}

function shipPrompt(it, impl, state, docs, comments, extra) {
  const tracker = !trackerWrites
    ? 'Tracker writes are off for this run. Do not write to the tracker.'
    : it.final
      ? `Only if every branch has a PR: add ONE comment to ${it.key} in ${TRACKER} with the PR link or links, in plain English${REVIEW_STATUS ? `, then move ${it.key} to "${REVIEW_STATUS}" and read it back` : ''}. If a comment of this run with the same PR link exists, do not add a second one. If a PR is missing, do not write to the tracker and return status "partial". Use the tracker tools that the session has; never guess a tool name.`
      : `Only if every branch has a PR: add ONE comment to ${it.key} in ${TRACKER} with the PR link or links that also says what is left (another part of the ticket). Do not change its status. If a comment of this run with the same PR link exists, do not add a second one. If a PR is missing, do not write to the tracker and return status "partial". Use the tracker tools that the session has; never guess a tool name.`
  const passNotDone = comments.filter(c => c.status !== 'done').map(c => c.repo)
  const leftovers = passNotDone.length
    ? ` The comment pass did not finish on the ${passNotDone.join(' and ')} branch. If git status there shows changes to tracked files, run git stash push -m "comment pass leftovers" in that worktree, write that in the record, and go on. Never discard them.`
    : ''
  return `${COMMON}

Your item: ${it.key} (item id ${it.id}). Branches: ${JSON.stringify(impl.branches)}.

Steps:
1. For each branch, make sure that "git -C <worktree> status" is clean, apart from untracked files that are not yours.${leftovers} Push with "git push -u origin <branch>". Never force-push. Save the pushed head SHA.
2. ${prInstructions(it, impl, extra)}
3. ${tracker}
4. Write the record file ${recordPath(it)} (make the folder ${RUN_DIR} if needed). Contents: the status, the branches, the worktrees, the commits, the pushed head SHA of each branch and the SHA that the review last covered, the PR links, the commands with their results, the baseline test failures, the migration SQL, each review pass (findings fixed, findings skipped with the reasons), the open findings (a "not clean" line when there are any), the docs updates, the comment pass of each branch (status, removed, shortened, kept, start and end head, report file; "comment pass: not done" when it did not finish), the known limits, the open questions, and notes for the user.

Status "done" means that every branch has a PR. Report the tracker writes in "tracker": what you did, "off", or "failed: <reason>" when a write failed. A failed tracker write does not change the status.

Implementer result: ${JSON.stringify(impl)}
Reviews: ${JSON.stringify(state.reviews)}
Docs findings: ${JSON.stringify(docs)}
Fix results: ${JSON.stringify(state.fixes)}
Open findings after the last fix round: ${JSON.stringify(state.open)}
Findings that a fixer rejected, with the reasons (name each high one in the record and in the PR description as "rejected by the fixer"): ${JSON.stringify(state.rejected)}
Last reviewed head per repo: ${JSON.stringify(state.lastHead)}
Comment pass results: ${comments.length ? JSON.stringify(comments) : 'none (the pass is off for this run)'}

Return the result object.`
}

function holdPrompt(it, impl, state, docs, holdWhy) {
  return `${COMMON}

Your item: ${it.key} (item id ${it.id}). Branches: ${JSON.stringify(impl.branches)}.
This item stopped before the PR: ${holdWhy}. It gets no PR and no tracker write.
1. For each branch, push with "git push -u origin <branch>". Never force-push.
2. Write the record file ${recordPath(it)} (make the folder ${RUN_DIR} if needed): status "partial: ${holdWhy}", the branches, the head SHAs, the commands, the review excerpts, the fix results, the docs results, the open findings, the findings that a fixer rejected, the line "comment pass: not done" for each branch, and what the user must do next: ${holdAction(holdWhy)}.
Reviews: ${JSON.stringify(state.reviews)}
Fix results: ${JSON.stringify(state.fixes)}
Docs findings: ${JSON.stringify(docs)}
Open findings: ${JSON.stringify(state.open)}
Findings that a fixer rejected: ${JSON.stringify(state.rejected)}
Return status "partial", empty prs, the heads, tracker "none: ${holdWhy}", the record file path, and notes.`
}

function holdAction(why) {
  if (why.startsWith('review did not run')) return 'run the review of each branch by hand, fix the open findings of the reviews that ran, do the comment pass, then open the PR'
  if (why.startsWith('docs check did not run')) return 'run the docs check of each branch by hand, fix the open findings of the review, do the comment pass, then open the PR'
  if (why.startsWith('the review of a fix did not run')) return 'review the fix commits by hand (base: the SHA that the review last covered), do the comment pass, then open the PR'
  return 'decide each open high finding (revert the fix, make one targeted change, or open the PR with a Known limits line), do the comment pass, then open the PR'
}

async function record(it, impl, state, docs, why) {
  return agent(`${COMMON}

Write the record file ${recordPath(it)} for ${it.key} (make the folder ${RUN_DIR} if needed). Do not push, do not open a PR, do not write to the tracker. Reason: ${why}.
Implementer result: ${JSON.stringify(impl)}
Reviews: ${JSON.stringify(state ? state.reviews : [])}
Docs findings: ${JSON.stringify(docs || [])}
Fix results: ${JSON.stringify(state ? state.fixes : [])}
Return status "failed", empty prs, the heads from the implementer result with pushed false, tracker "none: ${why}", the record file path, and notes.`,
    { label: `record:${it.id}`, phase: 'Ship', schema: SHIP, model: 'sonnet', effort: 'low' })
}

function reviewOne(it, br, pass, fixDelta, useClaude) {
  const opts = { label: `review${pass}:${it.id}:${br.repo}`, phase: 'Review', schema: REVIEW }
  const call = REVIEWER === 'codex' && !useClaude
    ? agent(codexPrompt(it, br, pass, fixDelta), { ...opts, model: 'sonnet', effort: 'low' })
    : agent(claudeReviewPrompt(it, br, fixDelta), { ...opts, effort: 'high' })
  return call.then(r => ({ repo: br.repo, branch: br.branch, ...(r || { ran: false, head: '', command: '', findings: [], excerpt: 'the review agent returned nothing' }) }))
}

function docsChecks(it, branches) {
  return branches.filter(br => it.docs.includes(br.repo)).map(br => () =>
    agent(docsPrompt(it, br), { label: `docs:${it.id}:${br.repo}`, phase: 'Review', schema: DOCS, model: 'sonnet', effort: 'medium' })
      .then(r => (r ? { repo: br.repo, ran: true, ...r } : { repo: br.repo, ran: false, needs_update: false, items: [] })))
}

async function reviewBranches(it, branches, pass, withDocs, fixDelta, useClaude) {
  const reviews = branches.map(br => () => reviewOne(it, br, pass, fixDelta, useClaude))
  const docs = withDocs ? docsChecks(it, branches) : []
  const all = await parallel([...reviews, ...docs])
  return { reviews: all.slice(0, reviews.length).filter(Boolean), docs: all.slice(reviews.length).filter(Boolean) }
}

async function reviewWithRetry(it, branches, pass, withDocs, fixDelta) {
  const first = await reviewBranches(it, branches, pass, withDocs, fixDelta)
  const failed = branches.filter(b => !first.reviews.some(r => r.repo === b.repo && r.ran))
  const docsFailed = first.docs.filter(d => !d.ran)
  if (!failed.length && !docsFailed.length) return first
  if (failed.length) log(`${it.id}: review pass ${pass} did not run for ${failed.map(b => b.repo).join(', ')}; one retry${REVIEWER === 'codex' ? ' with a Claude reviewer' : ''}`)
  if (docsFailed.length) log(`${it.id}: docs check returned nothing for ${docsFailed.map(d => d.repo).join(', ')}; one retry`)
  const retry = failed.length ? await reviewBranches(it, failed, `${pass}r`, false, fixDelta, true) : { reviews: [] }
  const docsRetry = docsFailed.length ? (await parallel(docsChecks(it, branches.filter(b => docsFailed.some(d => d.repo === b.repo))))).filter(Boolean) : []
  return {
    reviews: first.reviews.filter(r => r.ran).concat(retry.reviews),
    docs: first.docs.filter(d => d.ran).concat(docsRetry),
  }
}

async function fixLoop(it, impl, state, found, docs) {
  let current = found
  let currentDocs = docs
  while (true) {
    const hasFindings = current.some(r => (r.findings || []).length)
    const hasDocs = currentDocs.some(d => d.needs_update)
    if (!hasFindings && !hasDocs) return
    if (state.rounds >= MAX_FIX_ROUNDS) break
    const n = ++state.rounds
    const fixModel = hasFindings ? it.model : 'sonnet'
    const fixEffort = hasFindings ? it.effort : 'medium'
    const first = await agent(fixPrompt(it, impl, current, currentDocs, null, fixModel, n), { label: `fix${n}:${it.id}`, phase: 'Fix', schema: FIX, model: fixModel, effort: fixEffort })
    if (!first) { state.failedWhy = 'the fix agent returned nothing'; return }
    state.fixes.push({ round: n, ...first })
    const round = [first]
    if (first.escalate && fixModel !== 'opus') {
      log(`${it.id}: escalated to Opus: ${first.escalate_reason}`)
      const esc = await agent(fixPrompt(it, impl, current, currentDocs, first.escalate_reason, 'opus', n), { label: `fix${n}-opus:${it.id}`, phase: 'Fix', schema: FIX, model: 'opus', effort: 'high' })
      if (!esc) { state.failedWhy = 'the escalation agent returned nothing'; return }
      state.fixes.push({ round: n, escalation: true, ...esc })
      round.push(esc)
    }
    for (const f of round) {
      for (const sk of f.skipped || []) {
        if (/^known limit/i.test(String(sk.reason || '').trim())) state.knownLimits.push(String(sk.reason).replace(/^known limit:\s*/i, ''))
        else state.rejected.push({ round: n, severity: sk.severity, finding: sk.finding, reason: sk.reason })
      }
      state.knownLimits.push(...(f.known_limits || []))
      state.questions.push(...(f.open_questions || []))
    }
    if (round.some(f => f.status === 'failed')) { state.failedWhy = 'a fix stage failed'; return }
    if (!round.some(f => f.code_changed)) return
    const heads = {}
    for (const f of round) for (const h of f.heads || []) if (h && h.head) heads[h.repo] = h.head
    const delta = impl.branches
      .filter(b => !heads[b.repo] || !sameSha(heads[b.repo], state.lastHead[b.repo]))
      .map(b => ({ ...b, base: state.lastHead[b.repo] || b.base }))
    if (!delta.length) return
    state.pass++
    const next = await reviewWithRetry(it, delta, state.pass, false, true)
    state.reviews.push(...next.reviews.map(r => ({ ...r, pass: state.pass, fix_delta: true })))
    if (delta.some(b => !next.reviews.some(r => r.repo === b.repo && r.ran))) { state.holdWhy = 'the review of a fix did not run'; return }
    for (const r of next.reviews) if (r.head) state.lastHead[r.repo] = r.head
    current = next.reviews
    currentDocs = []
  }
  const left = current.flatMap(r => (r.findings || []).map(f => ({ repo: r.repo, ...f })))
  state.open.push(...left)
  if (left.length) log(`${it.id}: ${left.length} findings stay open after ${state.rounds} fix rounds`)
  if (left.some(f => f.severity === 'high')) state.holdWhy = `an open high finding after ${state.rounds} fix rounds`
}

async function commentPass(it, impl) {
  if (!commentPassOn) return []
  const notRun = br => ({ repo: br.repo, branch: br.branch, status: 'failed', reason: 'the comment agent returned nothing', removed: 0, shortened: 0, kept: [], start_head: '', end_head: '', report_file: '', commands: [] })
  const out = await parallel(impl.branches.map(br => () =>
    agent(`You do the strict comment pass on one branch of run "${LABEL}" of ticket-runner, before its first push. You change comments only, never code.
Read ${ROOT}/references/comment-pass.md and follow it exactly. Read rules 4, 5 and 7 in section 8 of ${PLAN}, and the build and lint commands of repo ${br.repo} in section 3.
Never push, never force-push, never merge, never write to the tracker, never post a PR comment.

Your branch: ${br.branch} in repo ${br.repo} (ticket ${it.key}), worktree ${br.worktree}, base ${br.base}. The branch is not pushed yet.
Use ${it.key} as <KEY> in the commit subject. Write the report to ${RUN_DIR}/comments/${it.id}-${br.repo}.md and put its path in report_file. List each kept comment that is not a doc comment in "kept".

Return the result object.`, { label: `comments:${it.id}:${br.repo}`, phase: 'Comments', schema: STRICT, model: 'sonnet', effort: 'medium' })
      .then(r => (r ? { repo: br.repo, branch: br.branch, ...r } : notRun(br)))))
  const results = out.map((r, i) => r || notRun(impl.branches[i]))
  for (const c of results) log(`${it.id} ${c.repo}: comment pass ${c.status}${c.status === 'done' ? `, removed ${c.removed}, shortened ${c.shortened}, kept ${c.kept.length}` : `: ${c.reason}`}`)
  return results
}

const emptyImpl = (key, status, reason) => ({ key, status, reason, branches: [], files_changed: [], commands: [], baseline_failures: [], migration_sql: '', open_questions: [], known_limits: [], notes: '' })

async function runItem(it, done) {
  const base = { id: it.id, key: it.key, shipped: false }
  if (invalid[it.id]) return { ...base, impl: emptyImpl(it.key, 'blocked', invalid[it.id]) }
  if (it.dependsOn && done[it.dependsOn] && !done[it.dependsOn].shipped) {
    log(`${it.id}: skipped because ${it.dependsOn} did not ship`)
    return { ...base, impl: emptyImpl(it.key, 'skipped', `${it.dependsOn} did not ship`) }
  }

  const r = await agent(implementPrompt(it), { label: `impl:${it.id}`, phase: 'Implement', schema: IMPL, model: it.model, effort: it.effort })
  const impl = r || emptyImpl(it.key, 'failed', 'the implementer returned nothing')
  impl.key = it.key
  if (impl.status !== 'done' || !Array.isArray(impl.branches) || !impl.branches.length) {
    if (impl.status === 'done') { impl.status = 'failed'; impl.reason = impl.reason || 'no branch committed' }
    log(`${it.id}: ${impl.status}${impl.reason ? `: ${impl.reason}` : ''}`)
    return { ...base, impl }
  }
  impl.branches.forEach(b => { b.base = normImplBase(b.base, b.repo) })

  const rev = await reviewWithRetry(it, impl.branches, 1, true, false)
  const state = { reviews: rev.reviews.slice(), fixes: [], open: [], rejected: [], knownLimits: [], questions: [], rounds: 0, pass: 1, lastHead: {}, failedWhy: null, holdWhy: null }
  const result = more => ({ ...base, impl, reviews: state.reviews, docs: rev.docs, fixes: state.fixes, open: state.open, rejected: state.rejected, knownLimits: state.knownLimits, questions: state.questions, lastHead: state.lastHead, rounds: state.rounds, ...more })
  const reviewMissing = impl.branches.some(b => !rev.reviews.some(x => x.repo === b.repo && x.ran))
  const docsMissing = rev.docs.some(d => !d.ran)
  if (reviewMissing || docsMissing) {
    const holdWhy = reviewMissing ? 'review did not run' : 'docs check did not run'
    state.open.push(...rev.reviews.filter(x => x.ran).flatMap(x => (x.findings || []).map(f => ({ repo: x.repo, ...f }))))
    for (const x of rev.reviews) if (x.ran && x.head) state.lastHead[x.repo] = x.head
    log(`${it.id}: ${holdWhy}; branch pushed, no PR`)
    const hold = await agent(holdPrompt(it, impl, state, rev.docs, holdWhy), { label: `hold:${it.id}`, phase: 'Ship', schema: SHIP, model: 'sonnet', effort: 'low' })
    return result({ ship: hold })
  }

  for (const x of rev.reviews) if (x.head) state.lastHead[x.repo] = x.head
  await fixLoop(it, impl, state, rev.reviews, rev.docs)

  if (state.failedWhy) {
    log(`${it.id}: ${state.failedWhy}; record only, no push`)
    return result({ ship: await record(it, impl, state, rev.docs, state.failedWhy) })
  }
  if (state.holdWhy) {
    log(`${it.id}: ${state.holdWhy}; branch pushed, no PR`)
    const hold = await agent(holdPrompt(it, impl, state, rev.docs, state.holdWhy), { label: `hold:${it.id}`, phase: 'Ship', schema: SHIP, model: 'sonnet', effort: 'low' })
    return result({ ship: hold })
  }

  const comments = await commentPass(it, impl)
  const parentShip = it.dependsOn && done[it.dependsOn] && done[it.dependsOn].ship
  const extra = { parentPrs: (parentShip && parentShip.prs) || [] }
  const ship = await agent(shipPrompt(it, impl, state, rev.docs, comments, extra), { label: `ship:${it.id}`, phase: 'Ship', schema: SHIP, model: 'sonnet', effort: 'low' })
  const shipped = !!ship && ship.status === 'done' && ship.prs.length >= impl.branches.length
  log(`${it.id}: ${ship ? ship.status : 'no ship result'}${ship && ship.prs.length ? ` ${ship.prs.map(p => p.url).join(' ')}` : ''}`)
  return result({ comments, ship, shipped })
}

const done = {}
const laneResults = await parallel(Object.keys(lanes).map(name => async () => {
  const out = []
  for (const it of lanes[name]) {
    let r
    try {
      r = await runItem(it, done)
    } catch (e) {
      r = { id: it.id, key: it.key, shipped: false, impl: emptyImpl(it.key, 'failed', `workflow error: ${e && e.message ? e.message : e}`) }
    }
    done[it.id] = r
    out.push(r)
  }
  return out
}))
const results = laneResults.filter(Boolean).flat()
const missing = selected.filter(it => !results.some(r => r.id === it.id)).map(it => it.id)
if (missing.length) log(`No result for: ${missing.join(', ')}`)

phase('Summary')
const brief = results.map(r => ({
  id: r.id,
  key: r.key,
  impl: r.impl ? r.impl.status : 'none',
  reason: r.impl ? r.impl.reason : '',
  shipped: !!r.shipped,
  ship: r.ship ? r.ship.status : 'none',
  held: r.ship && r.ship.status === 'partial' ? (r.ship.notes || 'held') : '',
  prs: r.ship ? r.ship.prs : [],
  fix_rounds: r.rounds || 0,
  last_reviewed: r.lastHead || {},
  open_findings: r.open || [],
  rejected_findings: r.rejected || [],
  tracker: r.ship ? r.ship.tracker || '' : '',
  open_questions: (r.impl ? r.impl.open_questions || [] : []).concat(r.questions || []),
  known_limits: (r.impl ? r.impl.known_limits || [] : []).concat(r.knownLimits || []),
  comment_pass: (r.comments || []).map(c => ({ repo: c.repo, status: c.status, removed: c.removed, shortened: c.shortened, kept: (c.kept || []).length, report_file: c.report_file || '' })),
})).concat(missing.map(id => ({ id, key: '', impl: 'none', reason: 'no result from the lane', shipped: false, ship: 'none', held: '', prs: [], fix_rounds: 0, last_reviewed: {}, open_findings: [], rejected_findings: [], tracker: '', open_questions: [], known_limits: [], comment_pass: [] })))
const indexFile = `${RUN_DIR}/index-${LABEL}.md`
await agent(`Write ${indexFile} for run "${LABEL}" of ticket-runner. Make the folder if needed. If the file exists, add a new section for this run at the top and keep the old content. Do not write another index file: other runs can be active at the same time.
Contents: a summary of five lines at most; a table with one row per item (item, ticket, status, PR links, record file); each ticket that is in the work status but did not ship, so that the user can move it back; each branch whose comment pass did not finish; each item that the run held with no PR, and why; each item with open findings, or with a high finding that a fixer rejected (not clean: the user decides at the merge question), one line per finding with the reason; each item whose tracker writes failed; the fix rounds and the last reviewed head of each repo; and each open question and known limit, grouped by ticket (never call them follow-ups and never suggest tickets). Read the record files in ${RUN_DIR} for detail.
Write short, plain sentences.
Results: ${JSON.stringify(brief)}`, { label: 'summary', phase: 'Summary', model: 'sonnet', effort: 'low' })

return { label: LABEL, indexFile, results: brief }
