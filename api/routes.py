"""
FastAPI routes — all API endpoints the React UI calls.

Endpoints:
  GET  /api/tasks              — list all active tasks and their state
  GET  /api/agents             — list all agents with skill dropdowns
  GET  /api/skills             — list all available skills (local + global)
  GET  /api/projects           — list all projects
  POST /api/dispatch           — start a Temporal workflow for a task
  POST /api/blocker-response   — send signal to unblock a workflow
  POST /api/stop               — send stop signal to a workflow
  POST /api/ticket             — create a Jira follow-up ticket
  POST /api/skill-update       — apply approved skill update to file
  POST /api/agents             — save (add or update) an agent
  DELETE /api/agents/{id}      — remove an agent
  GET  /api/completed          — completed task history
  GET  /api/improvement-tickets — improvement tickets created
  POST /api/improvement-tickets — create an improvement ticket
  GET  /api/temporal/status    — check Temporal connection health
  GET  /api/poll               — poll all active workflow states from Temporal
"""

import asyncio
import uuid
from pathlib import Path
from typing import Optional
from datetime import datetime

from fastapi import APIRouter, HTTPException, BackgroundTasks
from temporalio.client import Client
from temporalio.exceptions import WorkflowAlreadyStartedError

from api.models import (
    DispatchRequest,
    BlockerResponseRequest,
    StopRequest,
    TicketCreateRequest,
    SkillUpdateApprovalRequest,
    AgentSaveRequest,
)
from api.state import task_states, completed_tasks, improvement_tickets, TaskState
from temporal.connection import get_client
from temporal.workflows.diagnostic import (
    DiagnosticWorkflow,
    BlockerResponseSignal,
    StopSignal,
)
from temporal.activities.agent import AGENT_REGISTRY, AVAILABLE_SKILLS
from config import TEMPORAL_TASK_QUEUE, SKILLS_PATH, AGENTS_PATH, AGENT_OPS_PROJECT

router = APIRouter(prefix="/api")

# ── Agent registry — source of truth is AGENT_REGISTRY in agent.py ──
# To add a new agent: add it to temporal/activities/agent.py AGENT_REGISTRY
# then add its hue here. Persists across restarts.
AGENT_HUES = {
    "hermes": "rose",
    "wifi":   "pine",
    "audio":  "foam",
    "scribe": "gold",
}

_agents: dict = {
    k: dict(v, id=k, hue=AGENT_HUES.get(k, "iris"), synced=True, builtin=True,
            agent_md_path=f".claude/agents/{k}/Agent.md")
    for k, v in AGENT_REGISTRY.items()
}

_projects: list = [
    {"key": "NEXUS",  "name": "Nexus",  "description": "Core diagnostics platform",      "active": True},
    {"key": "ORBIT",  "name": "Orbit",  "description": "Mobile & connectivity layer",     "active": True},
    {"key": "FORGE",  "name": "Forge",  "description": "Build & release infrastructure",  "active": False},
    {"key": "CANVAS", "name": "Canvas", "description": "Internal tooling & dashboards",   "active": False},
    {"key": "SIGNAL", "name": "Signal", "description": "Telemetry & observability stack", "active": False},
    {"key": "HERALD", "name": "Herald", "description": "Notification & alerting system",  "active": False},
]

# ── Tasks ─────────────────────────────────────────────────────

@router.get("/tasks")
async def get_tasks():
    return {
        "tasks": [
            {
                "task_id": s.task_id,
                "project": s.project,
                "label": s.label,
                "title": s.title,
                "description": s.description,
                "agent_id": s.agent_id,
                "priority": s.priority,
                "status": s.status,
                "stage": s.stage,
                "workflow_id": s.workflow_id,
                "blocker_thread": s.blocker_thread,
                "pending_question": s.pending_question,
                "pending_action": s.pending_action,
                "result": s.result,
                "proposed_skill_updates": s.proposed_skill_updates,
                "logs": s.logs,
            }
            for s in task_states.values()
        ]
    }


@router.post("/tasks/queue")
async def queue_task(req: DispatchRequest):
    """
    Apollo calls this to add a ticket to the pending queue
    without starting a workflow. User dispatches from the UI.
    """
    if req.task_id in task_states:
        raise HTTPException(status_code=409, detail="Task already in queue")

    task_states[req.task_id] = TaskState(
        task_id=req.task_id,
        project=req.project,
        label=req.label,
        title=req.title,
        description=req.description,
        agent_id=req.agent_id,
        priority=req.priority,
        status="pending",
        stage="pending",
        logs=[f"Queued by Apollo — awaiting dispatch"],
    )
    return {"ok": True, "task_id": req.task_id}


@router.post("/dispatch")
async def dispatch_task(req: DispatchRequest, background: BackgroundTasks):
    """Start a real Temporal workflow for this task."""
    if req.task_id in task_states and task_states[req.task_id].status in ("running", "blocked", "testing"):
        raise HTTPException(status_code=409, detail="Task already running")

    workflow_id = f"{req.task_id}-{uuid.uuid4().hex[:8]}"

    # Create task state
    task_states[req.task_id] = TaskState(
        task_id=req.task_id,
        project=req.project,
        label=req.label,
        title=req.title,
        description=req.description,
        agent_id=req.agent_id,
        priority=req.priority,
        status="running",
        stage="load_skills",
        workflow_id=workflow_id,
        logs=[f"Dispatched to {_agents.get(req.agent_id, {}).get('name', req.agent_id)}"],
    )

    # Start Temporal workflow in background
    background.add_task(_start_workflow, req, workflow_id)

    return {"workflow_id": workflow_id, "task_id": req.task_id}


async def _start_workflow(req: DispatchRequest, workflow_id: str):
    """Background task — starts the Temporal workflow."""
    try:
        client = await get_client()
        handle = await client.start_workflow(
            DiagnosticWorkflow.run,
            args=[
                req.task_id, req.project, req.label,
                req.title, req.description, req.agent_id, req.priority,
            ],
            id=workflow_id,
            task_queue=TEMPORAL_TASK_QUEUE,
        )
        # Poll for result in background
        asyncio.create_task(_poll_workflow(req.task_id, handle))
    except WorkflowAlreadyStartedError:
        task_states[req.task_id].status = "failed"
        task_states[req.task_id].logs.append("Workflow already started")
    except Exception as e:
        if req.task_id in task_states:
            task_states[req.task_id].status = "failed"
            task_states[req.task_id].logs.append(f"Failed to start: {e}")


async def _poll_workflow(task_id: str, handle):
    """Poll a running workflow and sync its state to task_states."""
    while task_id in task_states:
        try:
            status = await handle.query(DiagnosticWorkflow.get_status)
            state = task_states.get(task_id)
            if not state:
                break

            state.stage = status["stage"]
            state.blocker_thread = status["blocker_thread"]
            state.pending_question = status.get("pending_question")
            state.pending_action = status.get("pending_action")

            # Map Temporal stage to UI status
            stage_map = {
                "load_skills": "running",
                "execute":     "running",
                "blocked":     "blocked",
                "test":        "testing",
                "skill_update":"review",
                "complete":    "complete",
            }
            state.status = stage_map.get(status["stage"], "running")

            if status.get("stopped"):
                state.status = "stopped"
                break

            if status["stage"] == "complete":
                # Fetch final result
                try:
                    result = await asyncio.wait_for(handle.result(), timeout=5)
                    state.result = {
                        "summary": result.summary,
                        "needs_ticket": result.needs_ticket,
                        "suggested_type": result.suggested_type,
                        "suggested_title": result.suggested_title,
                        "suggested_priority": result.suggested_priority,
                        "suggested_team": result.suggested_team,
                    }
                    state.proposed_skill_updates = result.proposed_skill_updates
                    state.blocker_thread = result.blocker_thread
                    state.status = "complete"

                    # Graduate to completed
                    completed_tasks.insert(0, {
                        "task": {
                            "id": state.task_id,
                            "project": state.project,
                            "label": state.label,
                            "title": state.title,
                            "description": state.description,
                            "priority": state.priority,
                        },
                        "agent_id": state.agent_id,
                        "result": state.result,
                        "blocker_thread": state.blocker_thread,
                        "proposed_skill_updates": state.proposed_skill_updates,
                        "stopped": False,
                        "completed_at": datetime.now().strftime("%H:%M:%S"),
                    })
                    del task_states[task_id]
                except Exception:
                    pass
                break

        except Exception as e:
            # Workflow may not be queryable yet — keep polling
            pass

        await asyncio.sleep(1)


# ── Blocker response ──────────────────────────────────────────

@router.post("/blocker-response")
async def send_blocker_response(req: BlockerResponseRequest):
    """Send a signal to unblock a paused workflow."""
    state = task_states.get(req.task_id)
    if not state or not state.workflow_id:
        raise HTTPException(status_code=404, detail="Task not found")

    try:
        client = await get_client()
        handle = client.get_workflow_handle(state.workflow_id)
        await handle.signal(
            DiagnosticWorkflow.blocker_response,
            BlockerResponseSignal(response=req.response, fix_type=req.fix_type),
        )
        state.status = "running"
        state.logs.append(f"Blocker resolved ({req.fix_type}): {req.response[:60]}...")
        return {"ok": True}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Stop ──────────────────────────────────────────────────────

@router.post("/stop")
async def stop_task(req: StopRequest):
    """Send a stop signal to a running workflow."""
    state = task_states.get(req.task_id)
    if not state or not state.workflow_id:
        raise HTTPException(status_code=404, detail="Task not found")

    try:
        client = await get_client()
        handle = client.get_workflow_handle(state.workflow_id)
        await handle.signal(
            DiagnosticWorkflow.stop,
            StopSignal(reason=req.reason),
        )
        state.status = "stopped"
        state.logs.append(f"Manually stopped: {req.reason}")

        # Graduate to completed as failure
        completed_tasks.insert(0, {
            "task": {
                "id": state.task_id, "project": state.project,
                "label": state.label, "title": state.title,
                "description": state.description, "priority": state.priority,
            },
            "agent_id": state.agent_id,
            "result": None,
            "blocker_thread": state.blocker_thread,
            "proposed_skill_updates": [],
            "stopped": True,
            "stop_reason": req.reason,
            "completed_at": datetime.now().strftime("%H:%M:%S"),
        })
        del task_states[req.task_id]
        return {"ok": True}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ── Agents ────────────────────────────────────────────────────

@router.get("/agents")
async def get_agents():
    return {"agents": list(_agents.values())}


@router.post("/agents")
async def save_agent(req: AgentSaveRequest):
    """Add or update an agent. Writes Agent.md to disk."""
    agent_id = req.id or req.name.lower().replace(" ", "-")

    # Write Agent.md to disk
    agent_md_path = Path(req.agent_md_path)
    if not agent_md_path.is_absolute():
        agent_md_path = Path(__file__).parent.parent / req.agent_md_path
    agent_md_path.parent.mkdir(parents=True, exist_ok=True)

    agent_md_content = f"""# {req.name}

## Identity
Name: {req.name}
Domain: {req.domain}
Routing labels: {", ".join(req.labels)}

## Skills — read all before accepting any task
{chr(10).join(f"- {s}" for s in req.skills)}

## Instructions
Read all skills listed above before accepting any task.
Report blockers immediately — do not proceed with incomplete context.
If you lack required context, surface a specific question to Apollo.
Do not guess. Do not continue past a genuine uncertainty.
Return results to Apollo on completion.

## Post-task
Review the session — blocker thread, fix types, result summary.
Propose skill updates only for exchanges where fix type was
"skill" or "claude". Do not propose updates for "inline" fixes.
"""
    agent_md_path.write_text(agent_md_content)

    agent_data = {
        "id": agent_id,
        "name": req.name,
        "domain": req.domain,
        "hue": req.hue,
        "agent_md_path": req.agent_md_path,
        "skills": req.skills,
        "labels": req.labels,
        "builtin": req.builtin,
        "synced": True,
    }
    _agents[agent_id] = agent_data
    return {"agent": agent_data}


@router.delete("/agents/{agent_id}")
async def delete_agent(agent_id: str):
    if agent_id not in _agents:
        raise HTTPException(status_code=404, detail="Agent not found")
    if _agents[agent_id].get("builtin"):
        raise HTTPException(status_code=403, detail="Cannot delete builtin agent")
    del _agents[agent_id]
    return {"ok": True}


# ── Skills ────────────────────────────────────────────────────

@router.get("/skills")
async def get_skills():
    """
    Return all available skills — local (user) and global (public).
    Also scans .claude/agents/*/Agent.md for any extra agent-specific skills.
    """
    all_skills = []

    # Local skills
    for skill in AVAILABLE_SKILLS["local"]:
        all_skills.append({**skill, "exists": Path(skill["path"]).exists()})

    # Global skills
    for skill in AVAILABLE_SKILLS["global"]:
        all_skills.append({**skill, "exists": Path(skill["path"]).exists()})

    # Scan agents directory for any additional skill references
    agents_dir = Path(AGENTS_PATH)
    if agents_dir.exists():
        for agent_md in agents_dir.glob("*/Agent.md"):
            content = agent_md.read_text()
            for line in content.splitlines():
                if line.strip().startswith("- ") and "SKILL.md" in line:
                    path = line.strip().lstrip("- ").strip()
                    if not any(s["path"] == path for s in all_skills):
                        all_skills.append({
                            "path": path,
                            "label": Path(path).parent.name,
                            "group": "Agent-specific",
                            "exists": Path(path).exists(),
                        })

    return {"skills": all_skills}


# ── Projects ──────────────────────────────────────────────────

@router.get("/projects")
async def get_projects():
    return {"projects": _projects}


@router.post("/projects/{key}/toggle")
async def toggle_project(key: str, active: bool):
    for p in _projects:
        if p["key"] == key:
            p["active"] = active
            return {"ok": True, "project": p}
    raise HTTPException(status_code=404, detail="Project not found")


# ── Completed tasks ───────────────────────────────────────────

@router.get("/completed")
async def get_completed():
    return {"completed": completed_tasks}


# ── Improvement tickets ───────────────────────────────────────

@router.get("/improvement-tickets")
async def get_improvement_tickets():
    return {"tickets": improvement_tickets}


@router.post("/improvement-tickets")
async def create_improvement_ticket(data: dict):
    """
    Create an improvement ticket in AGENT-OPS.
    [SWAP] When Jira MCP is wired, call Jira API here.
    """
    ticket = {
        **data,
        "project": AGENT_OPS_PROJECT,
        "created_at": datetime.now().isoformat(),
        "status": "created",
    }
    improvement_tickets.append(ticket)
    return {"ticket": ticket}


# ── Ticket creation ───────────────────────────────────────────

@router.post("/ticket")
async def create_ticket(req: TicketCreateRequest):
    """
    Create a follow-up Jira ticket from a completed task result.
    [SWAP] When Jira MCP is wired, call Jira API here.
    """
    ticket = {
        "task_id": req.task_id,
        "title": req.title,
        "type": req.type,
        "project": req.project,
        "team": req.team,
        "priority": req.priority,
        "notes": req.notes,
        "created_at": datetime.now().isoformat(),
    }
    return {"ticket": ticket, "jira_key": f"{req.project}-{len(completed_tasks) + 100}"}


# ── Skill update approval ─────────────────────────────────────

@router.post("/skill-update")
async def apply_skill_update(req: SkillUpdateApprovalRequest):
    """
    Apply an approved skill update to the skill file on disk.
    Called after user approves a post-task skill update proposal.
    """
    if not req.approved:
        return {"ok": True, "applied": False}

    skill_path = Path(req.skill_file)
    if not skill_path.is_absolute():
        skill_path = Path(__file__).parent.parent / req.skill_file

    if not skill_path.exists():
        raise HTTPException(status_code=404, detail=f"Skill file not found: {req.skill_file}")

    current = skill_path.read_text()

    # Append to skill update log section or add it
    update_entry = f"\n{datetime.now().strftime('%Y-%m-%d')} | {req.section} | {req.proposed_addition[:100]}\n"
    if "## Skill update log" in current:
        current += update_entry
    else:
        current += f"\n## Skill update log\nDate | Change | Source\n{update_entry}"

    skill_path.write_text(current)
    return {"ok": True, "applied": True, "skill_file": req.skill_file}


# ── Temporal health ───────────────────────────────────────────

@router.get("/temporal/status")
async def temporal_status():
    try:
        client = await get_client()
        return {"connected": True, "host": client.service_client.config.target_host}
    except Exception as e:
        return {"connected": False, "error": str(e)}