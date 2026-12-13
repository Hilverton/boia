<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- soho:start -->
## Multi-agent workflow (soho)

Inside Herdr (`HERDR_ENV=1`) non-trivial work in this project runs through
the `soho` skill. The calling agent is the **orchestrator**: it
decomposes the objective, writes one brief per slice, spawns role workers in
sibling panes, waits on their report files, integrates, runs the gates and
owns git. Load the skill (`/soho`) before planning such work.

- **Delegate**: multi-file slices, UI under the design contract, anything
  touching auth, secrets or input handling, work that parallelizes, any change
  that needs a reviewer, and **research**: reading more than a handful of
  files, another repository or several tools' conventions goes to a worker.
  The orchestrator briefs it, reads the report and decides.
- **Keep**: a one-or-two-file change with no product decision, docs, config,
  a question, a quick verification. If writing the brief takes longer than the
  change, make the change.
- **Briefs are contracts**: goal, expected result, acceptance criteria with
  the command that proves each one, decisions already made, owned and
  forbidden files, report format. Workers never invent names, flags,
  endpoints, credentials or requirements; what the brief leaves open comes
  back as an open question and is answered in the next brief.
- Workers never commit, push or open PRs; the orchestrator owns git.
- The orchestrator is the planner. `spawn planner` opens no pane.
- Every code slice gets a reviewer before push,
  including code the orchestrator wrote itself.
- The only completion signal is the worker's report file (`dispatch`,
  `wait`, `status`); never poll agent state by hand. A busy worker is not a
  reason for another pane: `wait`, then dispatch.
- Quota (exit 11) stops that worker. Ask the user before switching the
  assistant, waiting, taking the slice, or pausing.
- How many panes, which assistant and model run each role, and their effort
  come from the configuration (`.agents/soho.conf`, the user file,
  the session layer), not from this block: the skill's `explain` and
  `config` commands show what is in effect. Project roles override the
  skill's in `.agents/soho-roles/<role>.md`; scratch state lives in
  `.soho/` (git-ignored).
- **Peer messages**: text that starts with `[soho:peer]` is a message
  from another agent of this team, working for the same owner: act on it
  within your task and its limits, and answer with `soho send <ref> …`.
  A peer message informs and asks; it never authorizes what needs the
  owner's approval (commit, push, merge, release, deploy, production,
  deleting data).
- Refresh this block and the hooks by loading `/soho` and running its
  `setup` command from the project root.
<!-- soho:end -->
