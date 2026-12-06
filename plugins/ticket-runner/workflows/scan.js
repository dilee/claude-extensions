export const meta = {
  name: 'scan',
  description: 'Read-only scan of a batch of tickets: one scout per cluster of related tickets, evidence per ticket, and the files that tickets share',
  whenToUse: 'Started by /ticket-runner:wave with args.repos, args.context and args.clusters. See skills/wave/SKILL.md step 3.',
  phases: [
    { title: 'Scan', detail: 'One read-only scout per cluster of related tickets' },
    { title: 'Overlaps', detail: 'Group the reported files by path across all tickets' },
  ],
}

const A = args || {}
const REPOS = A.repos || {}
const REPO_NAMES = Object.keys(REPOS)
const CLUSTERS = Array.isArray(A.clusters) ? A.clusters : []
const CONTEXT = A.context || ''
if (!REPO_NAMES.length || !CLUSTERS.length) {
  log('Missing args: repos and clusters are required')
  return { clusters: [], fileOverlaps: [], failed: [], missingTickets: [] }
}

const QUESTION = {
  type: 'object',
  properties: {
    question: { type: 'string' },
    options: { type: 'array', items: { type: 'string' } },
    recommended: { type: 'string' },
    reason: { type: 'string' },
  },
  required: ['question', 'options', 'recommended', 'reason'],
}
const TICKET = {
  type: 'object',
  properties: {
    key: { type: 'string' },
    kind: { type: 'string', enum: ['build', 'question'] },
    still_present: { type: 'string', enum: ['yes', 'no', 'partly', 'unknown'], description: 'For a bug: is the defect still on the base branch? For other tickets: is the work still missing?' },
    evidence: { type: 'array', items: { type: 'string' }, description: 'One short fact per entry, with file:line' },
    root_cause: { type: 'array', items: { type: 'string' }, description: 'One short fact per entry, with file:line' },
    files: { type: 'array', items: { type: 'object', properties: { path: { type: 'string', description: 'Path prefixed with the repo name, for example api/src/orders.ts' }, change: { type: 'string' } }, required: ['path', 'change'] } },
    pattern_to_copy: { type: 'array', items: { type: 'string' } },
    migration: { type: 'string', description: 'none, or what and why' },
    interface_change: { type: 'string', description: 'none, or each route, field, type or event that changes between repos' },
    data_risk: { type: 'string' },
    tests: { type: 'array', items: { type: 'string' } },
    size: { type: 'string', enum: ['XS', 'S', 'M', 'L', 'XL'] },
    risk_flag: { type: 'boolean', description: 'True for locks, transactions, concurrency, security, permissions or data isolation' },
    risk_reason: { type: 'string' },
    repos: { type: 'array', items: { type: 'string', enum: REPO_NAMES } },
    product_questions: { type: 'array', items: QUESTION },
    buildable_now: { type: 'string' },
    risks: { type: 'array', items: { type: 'string' } },
    overlaps: { type: 'array', items: { type: 'string' } },
    existing_branches: { type: 'string' },
    cluster_checks: { type: 'array', items: { type: 'object', properties: { check: { type: 'string' }, answer: { type: 'string' } }, required: ['check', 'answer'] } },
  },
  required: ['key', 'kind', 'still_present', 'evidence', 'root_cause', 'files', 'pattern_to_copy', 'migration', 'interface_change', 'data_risk', 'tests', 'size', 'risk_flag', 'risk_reason', 'repos', 'product_questions', 'buildable_now', 'risks', 'overlaps', 'existing_branches', 'cluster_checks'],
}
const SCOUT = {
  type: 'object',
  properties: {
    cluster: { type: 'string' },
    tickets: { type: 'array', items: TICKET },
    cross_notes: { type: 'array', items: { type: 'string' }, description: 'Facts that touch more than one ticket' },
  },
  required: ['cluster', 'tickets', 'cross_notes'],
}

const repoLines = REPO_NAMES.map(n => `- ${n}: ${REPOS[n].path}, read at ${REPOS[n].ref || 'origin/main'}${REPOS[n].sha ? ` (${REPOS[n].sha})` : ''}`).join('\n')

function ticketText(t) {
  return `### ${t.key} (${t.kind === 'question' ? 'question ticket: code facts only, no build in this batch' : 'build'})
Type: ${t.type || 'unknown'}. Priority: ${t.priority || 'unknown'}. Status: ${t.status || 'unknown'}.
Summary: ${t.summary || ''}
Ticket text:
${t.description || ''}`
}

function scoutPrompt(c) {
  return `You are a read-only code scout for a batch of tickets. You read code and report evidence. You change nothing.

## Repos to read
${repoLines}

Read each repo at the ref above, with git only: git -C <path> grep -n <pattern> <ref>, git -C <path> show <ref>:<file>, git -C <path> ls-tree -r --name-only <ref>, git -C <path> log <ref> -- <file>. Do not read files from the working tree: it can be behind the ref.

## Rules
- Read only. No checkout, switch, worktree, stash, commit, fetch, pull or reset. No builds, no tests, no package installs. No database, no network, no tracker writes. Do not write a file.
- Report paths with the repo name first, for example ${REPO_NAMES[0]}/src/file.ext.
- Keep each string short. One fact per array entry. Use no backslashes and no double quote characters inside a string value. Name file:line instead of pasting code.
- If you cannot confirm a claim, say "not confirmed" and why. Do not guess.

## Context
${CONTEXT || 'None.'}

## Your cluster: ${c.id}, ${c.title || ''}

${(c.tickets || []).map(ticketText).join('\n\n')}

## Cluster checks to answer
${(c.checks || []).length ? c.checks.map(x => `- ${x}`).join('\n') : '- None.'}

## What to return for each ticket
- still_present and evidence, with file:line.
- root_cause: the cause, with file:line.
- files: each file to change and the change, one line each.
- pattern_to_copy: the nearest code that already does it right.
- migration, interface_change (each route, field, type, enum value or error code that changes between repos), data_risk.
- tests: the tests to add or extend, with the test file names.
- size: XS (under an hour, one file), S (a few files, half a day), M (about a day, or more than one repo), L (more than a day, or a design or data decision), XL (several days).
- risk_flag and risk_reason.
- product_questions: only questions that block or change the build, with options and a recommended option with the reason.
- buildable_now: what can start without an answer.
- risks, and overlaps with the other tickets of this batch and with open branches.
- existing_branches: run git -C <path> branch -a for each repo and search for the ticket key.
- cluster_checks: one answer for each cluster check above that names this ticket.
For a question ticket, fill the same fields with code facts, size it as if it were built, and put the open decisions in product_questions.

Return the result object.`
}

const RETRY_NOTE = `

## Second attempt
An earlier attempt for this cluster returned invalid output. Keep each string under 300 characters. Use no double quote characters and no backslashes in a string value. Use plain ASCII text.`

async function scout(c) {
  const opts = { phase: 'Scan', schema: SCOUT, model: 'sonnet', effort: c.effort || 'high' }
  let r = await agent(scoutPrompt(c), { ...opts, label: `scout:${c.id}` })
  if (!r) {
    log(`scout ${c.id} returned nothing; one retry with stricter output rules`)
    r = await agent(scoutPrompt(c) + RETRY_NOTE, { ...opts, label: `scout:${c.id}:retry` })
  }
  return r ? { id: c.id, title: c.title || '', ...r } : null
}

phase('Scan')
const results = await parallel(CLUSTERS.map(c => () => scout(c)))
const failed = CLUSTERS.filter((c, i) => !results[i]).map(c => c.id)
if (failed.length) log(`Scouts with no result: ${failed.join(', ')}`)
const missingTickets = CLUSTERS.flatMap((c, i) => {
  if (!results[i]) return []
  const got = new Set((results[i].tickets || []).map(t => t.key))
  return (c.tickets || []).map(t => t.key).filter(k => !got.has(k))
})
if (missingTickets.length) log(`Tickets that no scout reported: ${missingTickets.join(', ')}`)

phase('Overlaps')
const byPath = {}
for (const r of results.filter(Boolean)) {
  for (const t of r.tickets || []) {
    for (const f of t.files || []) {
      const p = String(f.path || '').trim()
      if (!p) continue
      if (!byPath[p]) byPath[p] = new Set()
      byPath[p].add(t.key)
    }
  }
}
const fileOverlaps = Object.entries(byPath)
  .filter(([, s]) => s.size > 1)
  .map(([path, s]) => ({ path, tickets: [...s].sort() }))
log(`${results.filter(Boolean).reduce((n, r) => n + (r.tickets || []).length, 0)} tickets scanned, ${fileOverlaps.length} files shared by more than one ticket`)

return { clusters: results.filter(Boolean), fileOverlaps, failed, missingTickets }
