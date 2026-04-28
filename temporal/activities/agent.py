"""
Agent activities — the actual work units executed by the Temporal worker.

Each activity maps to one stage in the pipeline:
  load_skills → execute_task → run_tests → propose_skill_updates

In production these activities will spawn Claude Code subagents.
Right now they read real skill files from disk and simulate execution
so the full Temporal plumbing works end-to-end.
"""

import asyncio
from pathlib import Path
from dataclasses import dataclass
from typing import Optional

from temporalio import activity

from config import SKILLS_PATH, AGENTS_PATH


# ── Agent registry ────────────────────────────────────────────
# [SWAP] In production this comes from .claude/agents/*/Agent.md
# For now defined here so the worker can route correctly

AGENT_REGISTRY = {
    "hermes": {
        "name": "Hermes",
        "domain": "Cellular Diagnostics",
        "skills": [
            ".claude/skills/cellular-diagnostics/SKILL.md",
            ".claude/skills/platform/SKILL.md",
        ],
        "labels": ["cellular"],
    },
    "wifi": {
        "name": "WiFi",
        "domain": "WiFi Diagnostics",
        "skills": [
            ".claude/skills/wifi-diagnostics/SKILL.md",
            ".claude/skills/platform/SKILL.md",
        ],
        "labels": ["wifi"],
    },
    "audio": {
        "name": "Audio",
        "domain": "Audio Diagnostics",
        "skills": [
            ".claude/skills/audio-diagnostics/SKILL.md",
            ".claude/skills/platform/SKILL.md",
        ],
        "labels": ["audio"],
    },
    "scribe": {
        "name": "Scribe",
        "domain": "Documentation",
        "skills": [
            ".claude/skills/native-tool/SKILL.md",
            ".claude/skills/platform/SKILL.md",
        ],
        "labels": ["documentation"],
    },
}

# ── Skill file registry ───────────────────────────────────────
# All available skills — local (user) and global (public)
# [SWAP] In production Apollo scans disk for these

AVAILABLE_SKILLS = {
    # Local / user skills
    "local": [
        {
            "path": ".claude/skills/cellular-diagnostics/SKILL.md",
            "label": "Cellular Diagnostics",
            "group": "Local",
        },
        {
            "path": ".claude/skills/wifi-diagnostics/SKILL.md",
            "label": "WiFi Diagnostics",
            "group": "Local",
        },
        {
            "path": ".claude/skills/audio-diagnostics/SKILL.md",
            "label": "Audio Diagnostics",
            "group": "Local",
        },
        {
            "path": ".claude/skills/platform/SKILL.md",
            "label": "Platform (Temporal)",
            "group": "Local",
        },
        {
            "path": ".claude/skills/native-tool/SKILL.md",
            "label": "Native Tool",
            "group": "Local",
        },
        {
            "path": ".claude/skills/apollo/SKILL.md",
            "label": "Apollo Orchestration",
            "group": "Local",
        },
    ],
    # Global / public skills (mnt/skills/public)
    "global": [
        {
            "path": "/mnt/skills/public/docx/SKILL.md",
            "label": "Document (DOCX)",
            "group": "Global",
        },
        {
            "path": "/mnt/skills/public/pdf/SKILL.md",
            "label": "PDF",
            "group": "Global",
        },
        {
            "path": "/mnt/skills/public/frontend-design/SKILL.md",
            "label": "Frontend Design",
            "group": "Global",
        },
        {
            "path": "/mnt/skills/public/data-analysis/SKILL.md",
            "label": "Data Analysis",
            "group": "Global",
        },
        {
            "path": "/mnt/skills/public/file-reading/SKILL.md",
            "label": "File Reading",
            "group": "Global",
        },
    ],
}


def _read_skill_file(path: str) -> str:
    """Read a skill file from disk. Returns content or a placeholder."""
    full_path = Path(path)
    if not full_path.is_absolute():
        full_path = Path(__file__).parent.parent.parent / path
    if full_path.exists():
        return full_path.read_text()
    return f"[Skill file not yet populated: {path}]"


def _read_agent_file(agent_id: str) -> str:
    """Read an Agent.md file from disk."""
    path = Path(__file__).parent.parent.parent / ".claude" / "agents" / agent_id / "Agent.md"
    if path.exists():
        return path.read_text()
    return f"[Agent.md not found for {agent_id}]"


# ── Activities ────────────────────────────────────────────────

@activity.defn
async def load_skills_activity(agent_id: str) -> dict:
    """
    Stage 1: Load skill files for the given agent.
    Reads Agent.md and all referenced skill files from disk.
    Returns loaded content for use in execute_task_activity.
    """
    activity.logger.info(f"Loading skills for agent: {agent_id}")

    agent = AGENT_REGISTRY.get(agent_id)
    if not agent:
        raise ValueError(f"Unknown agent: {agent_id}")

    # Read Agent.md
    agent_md = _read_agent_file(agent_id)
    activity.logger.info(f"Read Agent.md for {agent['name']}")

    # Read all skill files
    loaded_skills = {}
    for skill_path in agent["skills"]:
        content = _read_skill_file(skill_path)
        loaded_skills[skill_path] = content
        activity.logger.info(f"Loaded skill: {skill_path}")

    return {
        "agent_id": agent_id,
        "agent_name": agent["name"],
        "agent_md": agent_md,
        "skills": loaded_skills,
        "skill_paths": agent["skills"],
    }


@activity.defn
async def execute_task_activity(
    task_id: str,
    project: str,
    label: str,
    title: str,
    description: str,
    agent_id: str,
    priority: str,
    skills_result: dict,
    accumulated_context: dict,
) -> dict:
    """
    Stage 2: Execute the diagnostic task.

    In production: spawns a Claude Code subagent with the loaded skills
    and task description. The subagent does the real diagnostic work.

    Right now: simulates execution with realistic log output and
    may return a blocker if context is missing.

    Returns either:
      - {"complete": True, "summary": "...", ...} — task done
      - {"blocker": True, "question": "...", "attempted_action": "..."} — needs input
      - {"failed": True, "error": "..."} — unrecoverable error
    """
    activity.logger.info(f"Executing task {task_id} with agent {agent_id}")

    # [SWAP] This is where you spawn the real Claude Code subagent:
    #
    # result = await spawn_claude_code_agent(
    #     agent_id=agent_id,
    #     agent_md=skills_result["agent_md"],
    #     skills=skills_result["skills"],
    #     task={"id": task_id, "title": title, "description": description},
    #     context=accumulated_context,
    # )
    # return result

    # Simulate execution — replace with real agent call above
    await asyncio.sleep(2)

    # Mock blocker for NEXUS-101 on first attempt (no context yet)
    if task_id == "NEXUS-101" and not accumulated_context:
        activity.logger.info(f"{task_id}: insufficient context — surfacing blocker")
        return {
            "blocker": True,
            "question": "No log path or device identifier specified. Which device's ofono logs should I analyse?",
            "attempted_action": "Correlating CEREG state transitions with signal history",
        }

    # Simulate successful completion
    activity.logger.info(f"{task_id}: execution complete")

    summaries = {
        "NEXUS-101": "CEREG state 3→0 transition confirmed without roaming flag. Root cause: missing guard in handoff_manager.c line 847.",
        "NEXUS-102": "DHCP negotiation adding 7.2s latency due to lease renewal collision. Fix required in network stack.",
        "NEXUS-103": "A2DP codec mismatch on BT handoff. SBC fallback not triggering correctly.",
        "NEXUS-104": "Documentation complete. Temporal retry policy reference written and reviewed.",
        "ORBIT-101": "RSSI divergence confirmed between AT+CSQ and telemetry pipeline.",
        "ORBIT-102": "WiFi skill updated with BSSID roaming detection heuristics.",
        "ORBIT-103": "WPA3-Enterprise timeout — EAP-TLS certificate validation timeout too short.",
        "ORBIT-104": "Audio state machine IDLE transition missing reset call.",
    }

    result_map = {
        "NEXUS-101": {"needs_ticket": True, "suggested_type": "bug",         "suggested_team": "Software",  "suggested_priority": "high",   "suggested_title": "Fix CEREG handoff guard in handoff_manager.c"},
        "NEXUS-102": {"needs_ticket": True, "suggested_type": "improvement", "suggested_team": "Software",  "suggested_priority": "high",   "suggested_title": "Resolve DHCP lease collision on SSID switch"},
        "NEXUS-103": {"needs_ticket": True, "suggested_type": "bug",         "suggested_team": "Hardware",  "suggested_priority": "medium", "suggested_title": "Fix A2DP SBC fallback on BT handoff"},
        "NEXUS-104": {"needs_ticket": False},
        "ORBIT-101": {"needs_ticket": True, "suggested_type": "improvement", "suggested_team": "Software",  "suggested_priority": "medium", "suggested_title": "Align AT+CSQ RSSI with telemetry smoothing"},
        "ORBIT-102": {"needs_ticket": False},
        "ORBIT-103": {"needs_ticket": True, "suggested_type": "bug",         "suggested_team": "Security",  "suggested_priority": "high",   "suggested_title": "Increase EAP-TLS certificate validation timeout"},
        "ORBIT-104": {"needs_ticket": True, "suggested_type": "bug",         "suggested_team": "Software",  "suggested_priority": "low",    "suggested_title": "Fix gain reset on IDLE transition in audio_ctrl.c"},
    }

    return {
        "complete": True,
        "summary": summaries.get(task_id, f"Task {task_id} completed successfully."),
        **(result_map.get(task_id, {"needs_ticket": False})),
    }


@activity.defn
async def run_tests_activity(task_id: str, execute_result: dict) -> dict:
    """
    Stage 3: Run post-task tests.
    Validates the agent's output before returning to Apollo.

    In production: runs your test suite against the agent's result.
    Right now: simulates test pass.
    """
    activity.logger.info(f"Running tests for {task_id}")

    # [SWAP] Run real tests here:
    # test_result = await run_test_suite(task_id, execute_result)

    await asyncio.sleep(1)
    activity.logger.info(f"{task_id}: tests passed")

    return {
        "passed": True,
        "test_count": 3,
        "failures": [],
    }


@activity.defn
async def propose_skill_updates_activity(
    agent_id: str,
    skill_candidates: list,
    execute_result: dict,
) -> list:
    """
    Stage 4: Post-task skill update review (Temporal step 7).

    Reviews blocker exchanges where fix_type was "skill" or "claude"
    and proposes concrete additions to skill files.

    In production: spawns the agent to review its own session and
    generate specific skill file patches.
    Right now: generates realistic proposals from the blocker data.
    """
    activity.logger.info(f"Proposing skill updates for {agent_id}")

    proposals = []
    for entry in skill_candidates:
        if entry.get("fix_type") == "skill":
            target_skill = AGENT_REGISTRY.get(agent_id, {}).get("skills", [None])[0]
            if target_skill:
                proposals.append({
                    "skill_file": target_skill,
                    "section": "Device context",
                    "proposed_addition": entry.get("response", ""),
                    "reason": f"Agent lacked this context during task: {entry.get('attempted_action', '')}",
                    "fix_type": "skill",
                })
        elif entry.get("fix_type") == "claude":
            proposals.append({
                "skill_file": ".claude/skills/apollo/SKILL.md",
                "section": "Assessment context",
                "proposed_addition": entry.get("response", ""),
                "reason": "Apollo did not provide sufficient context in task generation",
                "fix_type": "claude",
            })

    activity.logger.info(f"Proposed {len(proposals)} skill update(s) for {agent_id}")
    return proposals
