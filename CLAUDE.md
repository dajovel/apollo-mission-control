# Apollo Mission Control — Claude Code Handoff

## What this is
A multi-agent orchestration system. Jira tickets route to specialist
Claude Code subagents via real Temporal workflows. A React UI provides
monitoring, blocker intervention, analytics, and skill management.

## Current state — what works
- DiagnosticWorkflow in Temporal is real and tested end to end
- Blocker signals work — workflow genuinely pauses at wait_condition
- FastAPI serves UI + API at localhost:8000
- Four agents defined: Hermes (cellular), WiFi, Audio, Scribe
- UI renders tasks, handles blocker responses, shows analytics
- Completed tasks graduate with skill update proposals

## Current state — what is NOT built yet
These are the three things that need to be built next, in order:

### 1. PollingWorkflow (most important — makes Apollo autonomous)
File to create: temporal/workflows/polling.py
File to create: temporal/workflows/schedule.py
File to update: temporal/worker.py (register new workflow)
File to update: api/routes.py (add /api/polling endpoints)

What it does:
  - Runs on a Temporal schedule every 15 minutes
  - Reads .claude/skills/apollo/SKILL.md
  - Reads all .claude/agents/*/Agent.md files
  - Calls Jira MCP to fetch new tickets from active projects
  - For each ticket: matches label against agent routing table
  - Confident match → POST http://localhost:8000/api/tasks/queue
  - No match → POST http://localhost:8000/api/tasks/flagged
  - Sleeps until next interval

The task queue endpoint already exists:
  POST /api/tasks/queue
  Body: { task_id, project, label, title, description, priority, agent_id }

### 2. Real agent execution (wires Claude Code subagents)
File to update: temporal/activities/agent.py
Function: execute_task_activity

Current state — simulated:
  await asyncio.sleep(2)
  return hardcoded mock result

What it needs to become:
  Spawn a real Claude Code subagent with:
    - Agent.md as system context
    - Skill files loaded as reference
    - Task description as the prompt
  Stream output back as log lines
  Detect when agent surfaces a blocker vs completes
  Return structured result

The blocker detection protocol needs defining:
  Option A: Agent outputs a structured JSON signal when blocked
  Option B: Temporal activity raises a specific exception type
  Option C: Agent writes to a known file path that the activity polls

Recommended: Option A — agent outputs a line like:
  APOLLO_BLOCKER: {"question": "...", "attempted_action": "..."}
  Activity detects this, returns {"blocker": True, ...} to workflow
  Workflow pauses at wait_condition (already implemented)

### 3. Jira MCP connection
File to update: api/routes.py
  POST /api/ticket — replace mock with real Jira API call
  POST /api/improvement-tickets — create in AGENT-OPS project

File to update: temporal/activities/agent.py
  New activity: fetch_jira_tickets_activity
  Called by PollingWorkflow
  Uses JIRA_MCP_URL from config.py

Environment:
  JIRA_MCP_URL=your-jira-mcp-endpoint  ← add to .env when ready

## Architecture — read this before writing any code

### How the workflow pipeline works
Every task goes through DiagnosticWorkflow (temporal/workflows/diagnostic.py):

  Stage 1: load_skills_activity
    Reads Agent.md and all skill files from disk
    Returns content for use in execute_task_activity

  Stage 2: execute_task_activity (loop — can repeat on blocker)
    Runs the agent
    If agent returns {"blocker": True} → workflow pauses at wait_condition
    User sends blocker_response signal → workflow resumes
    Loop continues until agent returns {"complete": True}

  Stage 3: run_tests_activity
    Validates agent output

  Stage 4: propose_skill_updates_activity
    Reviews blocker thread for "skill" or "claude" fix types
    Proposes additions to skill files
    User approves/denies in UI → writes to disk

### How the API and UI communicate
UI polls /api/tasks every 2 seconds (App.jsx, fetchAll function)
Task state lives in api/state.py (in-memory, resets on restart)
Workflow state is queried from Temporal via handle.query(get_status)
State is synced in _poll_workflow background task (api/routes.py)

### Agent registry
Defined in temporal/activities/agent.py — AGENT_REGISTRY dict
Hues defined in api/routes.py — AGENT_HUES dict
To add an agent: add to both, create Agent.md, restart server

### Skill file discovery
GET /api/skills scans .claude/skills/ dynamically
Any new SKILL.md file appears in dropdown automatically

## File map — every file and what it does

```
main.py                              FastAPI app entry, serves UI + API
config.py                            All config loaded from .env
start.sh                             Starts everything (bash start.sh)
stop.sh                              Stops background processes
setup.sh                             One-time onboarding (bash setup.sh)
Makefile                             make start/stop/build/check

temporal/
  connection.py                      Shared Temporal client
  worker.py                          Registers workflows + activities, runs worker
  workflows/
    diagnostic.py                    DiagnosticWorkflow — one instance per task
    [polling.py]                     ← NEEDS TO BE BUILT
    [schedule.py]                    ← NEEDS TO BE BUILT
  activities/
    agent.py                         All activities + AGENT_REGISTRY + AVAILABLE_SKILLS

api/
  routes.py                          All API endpoints
  models.py                          Pydantic request/response models
  state.py                           In-memory task state (TaskState dataclass)

frontend/
  src/App.jsx                        Full React UI — all tabs, all state from API
  vite.config.js                     Proxies /api to localhost:8000

.claude/
  agents/
    hermes/Agent.md                  Cellular diagnostics agent definition
    wifi/Agent.md                    WiFi diagnostics agent definition
    audio/Agent.md                   Audio diagnostics agent definition
    scribe/Agent.md                  Documentation agent definition
    atlas/Agent.md                   Architect agent — read for full system context
  skills/
    apollo/SKILL.md                  Apollo routing rules + API contract
    platform/SKILL.md                Shared Temporal patterns
    cellular-diagnostics/SKILL.md    Hermes domain knowledge [POPULATE]
    wifi-diagnostics/SKILL.md        WiFi agent domain knowledge [POPULATE]
    audio-diagnostics/SKILL.md       Audio agent domain knowledge [POPULATE]
    native-tool/SKILL.md             Scribe documentation conventions [POPULATE]
  commands/
    start-atlas.md                   /start-atlas slash command
```

## API reference — complete

### Tasks
GET  /api/tasks                      All active tasks with full state
POST /api/tasks/queue                Apollo queues pending task (no workflow started)
POST /api/dispatch                   Start Temporal workflow for a task
POST /api/blocker-response           Signal to unblock paused workflow
POST /api/stop                       Signal to stop running workflow
GET  /api/completed                  Completed task history

### Agents & Skills
GET    /api/agents                   List all agents
POST   /api/agents                   Save agent + write Agent.md to disk
DELETE /api/agents/{id}              Remove non-builtin agent
GET    /api/skills                   Scan disk, return all skill files

### Projects
GET  /api/projects                   List all projects with active status
POST /api/projects/{key}/toggle      Enable or disable a project

### Tickets
POST /api/ticket                     Create follow-up Jira ticket [mock]
GET  /api/improvement-tickets        List AGENT-OPS improvement tickets
POST /api/improvement-tickets        Create AGENT-OPS ticket [mock]
POST /api/skill-update               Write approved skill update to disk

### Health + Polling (polling endpoints need building)
GET  /api/temporal/status            Temporal connection health
POST /api/polling/start              [NEEDS BUILDING] Start polling schedule
POST /api/polling/stop               [NEEDS BUILDING] Pause polling schedule
GET  /api/polling/status             [NEEDS BUILDING] Is polling running

## Task shape — Apollo uses this to queue tickets
POST http://localhost:8000/api/tasks/queue
{
  "task_id":     "NEXUS-101",
  "project":     "NEXUS",
  "label":       "cellular",
  "title":       "ticket summary",
  "description": "ticket description",
  "priority":    "high",
  "agent_id":    "hermes"
}

## Running the system
```bash
bash start.sh          # start everything
bash stop.sh           # stop everything
make build             # rebuild frontend after UI changes
make check             # verify Temporal connection
```

## Temporal version info
temporalio>=1.6.0
Python SDK
Local server: localhost:7233
Namespace: default
Task queue: apollo-tasks

## What to read before writing any new Temporal code
1. temporal/workflows/diagnostic.py  — the complete working example
2. temporal/activities/agent.py      — how activities are structured
3. temporal/worker.py                — how workflows are registered
4. .claude/skills/platform/SKILL.md — Temporal conventions for this project

## Known issues fixed — do not reintroduce
- Project toggle log showed opposite action (enabled vs disabled)
- Theme reset on page refresh (fixed with localStorage)
- Tasks disappeared when toggling projects (fixed duplicate prevention)
- Skills dropdown showed all files as not found (fixed by touching placeholder files)
- Mixed quote/backtick strings in JSX caused parse errors

## Recommended build order for this session
1. Build PollingWorkflow (temporal/workflows/polling.py)
2. Register it in worker.py
3. Add polling API endpoints to routes.py
4. Wire fetch_jira_tickets_activity in agent.py
5. Define blocker detection protocol for execute_task_activity
6. Wire real Claude Code subagent call
7. Connect Jira MCP

Start with step 1. Ask the user to confirm the polling interval
and whether to start polling automatically after setup.sh completes.