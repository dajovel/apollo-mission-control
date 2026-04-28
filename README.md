# Apollo Mission Control

Multi-agent orchestration system. Connects Jira tickets to Claude Code
subagents via Temporal workflows, with a React UI for monitoring and control.

## Prerequisites

- Python 3.11+
- [uv](https://docs.astral.sh/uv/) installed
- Temporal server running locally
- (Later) Jira MCP connection

## Quick start

### 1. Install Temporal (if not already running)
```bash
# macOS
brew install temporal

# Start the local dev server
temporal server start-dev
# Temporal UI available at http://localhost:8233
```

### 2. Set up the project
```bash
# Clone / copy this directory to your machine
cd apollo-mission-control

# Install dependencies
make install

# Copy environment config
cp .env.example .env
# Edit .env if your Temporal is on a different port
```

### 3. Run

Open **two terminals**:

**Terminal 1 — Web server:**
```bash
make run-server
# UI at http://localhost:8000
# API docs at http://localhost:8000/docs
```

**Terminal 2 — Temporal worker:**
```bash
make run-worker
# Picks up and executes workflows
```

### 4. Check everything is connected
```bash
make check
# Should print: ✓ Connected to Temporal at localhost:7233
```

## File structure

```
apollo-mission-control/
│
├── main.py                        ← FastAPI app (run with make run-server)
├── config.py                      ← All config from .env
├── pyproject.toml                 ← uv dependencies
├── Makefile                       ← run-server, run-worker, install, check
│
├── temporal/
│   ├── worker.py                  ← Temporal worker (run with make run-worker)
│   ├── connection.py              ← Shared Temporal client
│   ├── workflows/
│   │   └── diagnostic.py         ← DiagnosticWorkflow (real Temporal)
│   └── activities/
│       └── agent.py              ← load_skills, execute, test, skill_update
│
├── api/
│   ├── routes.py                  ← All FastAPI endpoints
│   ├── models.py                  ← Pydantic request/response models
│   └── state.py                   ← In-memory task state
│
├── frontend/
│   └── src/                       ← React UI source
│       └── App.jsx                ← Main UI component
│
└── .claude/
    ├── agents/
    │   ├── hermes/Agent.md        ← Cellular diagnostics agent
    │   ├── wifi/Agent.md          ← WiFi diagnostics agent
    │   ├── audio/Agent.md         ← Audio diagnostics agent
    │   ├── scribe/Agent.md        ← Documentation agent
    │   └── atlas/Agent.md         ← Architect agent (user-invoked)
    └── skills/
        ├── apollo/SKILL.md        ← Apollo orchestration rules
        ├── platform/SKILL.md      ← Shared Temporal patterns
        ├── cellular-diagnostics/  ← Hermes domain knowledge
        ├── wifi-diagnostics/      ← WiFi agent domain knowledge
        ├── audio-diagnostics/     ← Audio agent domain knowledge
        └── native-tool/           ← Scribe conventions
```

## How it works

### Dispatching a task
1. UI calls `POST /api/dispatch`
2. FastAPI starts a real Temporal workflow (`DiagnosticWorkflow`)
3. Temporal worker picks it up and runs activities:
   - `load_skills_activity` — reads Agent.md and skill files from disk
   - `execute_task_activity` — runs the diagnostic (or spawns Claude Code)
   - `run_tests_activity` — validates the result
   - `propose_skill_updates_activity` — suggests skill file improvements
4. UI polls `/api/tasks` every 2 seconds to get live status

### Blocker handling
1. Agent can't proceed — `execute_task_activity` returns `{"blocker": True, ...}`
2. Workflow pauses at `wait_condition` — no polling, no timer, durable
3. UI shows the question on the task card
4. You respond — UI calls `POST /api/blocker-response`
5. FastAPI sends a Temporal signal to the workflow
6. Workflow resumes with your context

### Stopping a task
1. UI calls `POST /api/stop`
2. FastAPI sends a stop signal to the Temporal workflow
3. Workflow exits cleanly, recorded as failure in analytics

### Skill updates
After each task, the agent proposes updates for "skill" or "claude" fix types.
You approve or deny in the UI. Approved updates are written to the skill file
on disk via `POST /api/skill-update`.

## Wiring in real agents

Right now `execute_task_activity` simulates execution.
To wire in real Claude Code subagents, replace the simulation block with:

```python
# In temporal/activities/agent.py, execute_task_activity:
result = await spawn_claude_code_agent(
    agent_id=agent_id,
    agent_md=skills_result["agent_md"],
    skills=skills_result["skills"],
    task={"id": task_id, "title": title, "description": description},
    context=accumulated_context,
)
return result
```

## Wiring in Jira

Set `JIRA_MCP_URL` in `.env` and update `api/routes.py`:
- `POST /api/ticket` — call Jira API instead of mock return
- `POST /api/improvement-tickets` — create in `AGENT_OPS_PROJECT`

## Adding a new agent

1. Create `.claude/agents/{name}/Agent.md`
2. Add skill files under `.claude/skills/{domain}/SKILL.md`
3. In the UI: Projects & Agents → Add agent
4. The API writes `Agent.md` to disk automatically on save
# apollo-mission-control
