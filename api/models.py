"""API data models."""

from pydantic import BaseModel
from typing import Optional


class DispatchRequest(BaseModel):
    task_id: str
    project: str
    label: str
    title: str
    description: str
    agent_id: str
    priority: str


class BlockerResponseRequest(BaseModel):
    task_id: str
    response: str
    fix_type: str   # "skill" | "claude" | "ticket" | "inline"


class StopRequest(BaseModel):
    task_id: str
    reason: str


class TicketCreateRequest(BaseModel):
    task_id: str
    title: str
    type: str
    project: str
    team: str
    priority: str
    notes: Optional[str] = None


class SkillUpdateApprovalRequest(BaseModel):
    task_id: str
    skill_file: str
    proposed_addition: str
    section: str
    approved: bool


class AgentSaveRequest(BaseModel):
    id: Optional[str] = None
    name: str
    domain: str
    agent_md_path: str
    hue: str
    skills: list[str]
    labels: list[str]
    builtin: bool = False
