"""
In-memory state store shared across API requests.

Holds the current status of all active tasks so the UI
can poll without hitting Temporal on every request.
Updated by the polling loop in routes.py.
"""

from typing import Optional
from dataclasses import dataclass, field


@dataclass
class TaskState:
    task_id: str
    project: str
    label: str
    title: str
    description: str
    agent_id: str
    priority: str
    status: str = "pending"           # pending|confirmed|running|blocked|testing|review|skill_update|complete|stopped|failed
    stage: str = "pending"
    workflow_id: Optional[str] = None
    blocker_thread: list = field(default_factory=list)
    pending_question: Optional[str] = None
    pending_action: Optional[str] = None
    result: Optional[dict] = None
    proposed_skill_updates: list = field(default_factory=list)
    logs: list = field(default_factory=list)


# Global state — shared across all requests
# In production you'd use Redis or a database
task_states: dict[str, TaskState] = {}
completed_tasks: list[dict] = []
improvement_tickets: list[dict] = []
