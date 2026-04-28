"""
DiagnosticWorkflow — real Temporal workflow for one agent task.

Pipeline stages:
  load_skills → execute (with blocker loop) → test → skill_update → done

Blocker handling uses real Temporal signals — the workflow pauses
at a wait_condition and resumes when you send a blocker_response signal.
No polling. No timers. Durable across restarts.
"""

from datetime import timedelta
from dataclasses import dataclass, field
from typing import Optional

from temporalio import workflow
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from temporal.activities.agent import (
        load_skills_activity,
        execute_task_activity,
        run_tests_activity,
        propose_skill_updates_activity,
    )


# ── Signal / result types ─────────────────────────────────────

@dataclass
class BlockerResponseSignal:
    response: str
    fix_type: str   # "skill" | "claude" | "ticket" | "inline"


@dataclass
class StopSignal:
    reason: str


@dataclass
class WorkflowResult:
    task_id: str
    status: str                          # "complete" | "stopped" | "failed"
    summary: str
    needs_ticket: bool
    suggested_type: Optional[str]        = None
    suggested_title: Optional[str]       = None
    suggested_priority: Optional[str]    = None
    suggested_team: Optional[str]        = None
    blocker_thread: list                 = field(default_factory=list)
    proposed_skill_updates: list         = field(default_factory=list)
    error: Optional[str]                 = None


# ── Workflow ──────────────────────────────────────────────────

@workflow.defn
class DiagnosticWorkflow:
    """
    One instance per Jira ticket. Survives worker restarts.
    Query get_status() from the API to poll current state.
    Signal blocker_response() to unblock a paused workflow.
    Signal stop() to manually terminate.
    """

    def __init__(self):
        self._blocker_response: Optional[BlockerResponseSignal] = None
        self._stop: Optional[StopSignal] = None
        self._blocker_thread: list = []
        self._stage: str = "starting"
        self._pending_question: Optional[str] = None
        self._pending_action: Optional[str] = None

    # ── Signals ──────────────────────────────────────────────

    @workflow.signal
    async def blocker_response(self, signal: BlockerResponseSignal) -> None:
        """User answered the agent's question. Unblocks the workflow."""
        self._blocker_response = signal

    @workflow.signal
    async def stop(self, signal: StopSignal) -> None:
        """User manually stopped the task."""
        self._stop = signal

    # ── Queries — called by API to get live status ────────────

    @workflow.query
    def get_status(self) -> dict:
        return {
            "stage": self._stage,
            "blocker_thread": self._blocker_thread,
            "pending_question": self._pending_question,
            "pending_action": self._pending_action,
            "stopped": self._stop is not None,
        }

    # ── Main ──────────────────────────────────────────────────

    @workflow.run
    async def run(
        self,
        task_id: str,
        project: str,
        label: str,
        title: str,
        description: str,
        agent_id: str,
        priority: str,
    ) -> WorkflowResult:

        retry = RetryPolicy(
            maximum_attempts=3,
            initial_interval=timedelta(seconds=5),
            backoff_coefficient=2.0,
        )

        # ── Stage 1: Load skills ──────────────────────────────
        self._stage = "load_skills"
        if self._stop:
            return self._stopped_result(task_id)

        skills_result = await workflow.execute_activity(
            load_skills_activity,
            args=[agent_id],
            start_to_close_timeout=timedelta(seconds=30),
            retry_policy=retry,
        )

        # ── Stage 2: Execute with blocker loop ────────────────
        self._stage = "execute"
        accumulated_context: dict = {}

        while True:
            if self._stop:
                return self._stopped_result(task_id)

            execute_result = await workflow.execute_activity(
                execute_task_activity,
                args=[
                    task_id, project, label, title, description,
                    agent_id, priority, skills_result, accumulated_context,
                ],
                start_to_close_timeout=timedelta(minutes=10),
                # No retries on execute — we want blocker signals, not retries
                retry_policy=RetryPolicy(maximum_attempts=1),
            )

            # Agent returned a blocker — pause and wait for signal
            if execute_result.get("blocker"):
                self._stage = "blocked"
                question = execute_result["question"]
                attempted = execute_result["attempted_action"]
                self._pending_question = question
                self._pending_action = attempted
                self._blocker_response = None

                workflow.logger.info(f"Workflow blocked on {task_id}: {question}")

                # Wait until user sends blocker_response signal or stop signal
                await workflow.wait_condition(
                    lambda: self._blocker_response is not None or self._stop is not None
                )

                if self._stop:
                    return self._stopped_result(task_id)

                # Record the exchange in the thread
                resp = self._blocker_response
                self._blocker_thread.append({
                    "question": question,
                    "attempted_action": attempted,
                    "response": resp.response,
                    "fix_type": resp.fix_type,
                })

                # Add response to context for next execute attempt
                accumulated_context[f"blocker_{len(self._blocker_thread)}"] = resp.response
                self._pending_question = None
                self._pending_action = None
                self._blocker_response = None
                self._stage = "execute"
                continue  # Loop — try execute again with new context

            # Agent failed unrecoverably
            if execute_result.get("failed"):
                return WorkflowResult(
                    task_id=task_id,
                    status="failed",
                    summary=execute_result.get("error", "Unrecoverable failure"),
                    needs_ticket=False,
                    blocker_thread=self._blocker_thread,
                    error=execute_result.get("error"),
                )

            # Agent completed successfully — break the loop
            break

        # ── Stage 3: Run tests ────────────────────────────────
        self._stage = "test"
        if self._stop:
            return self._stopped_result(task_id)

        await workflow.execute_activity(
            run_tests_activity,
            args=[task_id, execute_result],
            start_to_close_timeout=timedelta(seconds=60),
            retry_policy=retry,
        )

        # ── Stage 4: Skill update proposals ──────────────────
        self._stage = "skill_update"
        if self._stop:
            return self._stopped_result(task_id)

        # Only propose updates for skill/claude fix types
        skill_candidates = [
            e for e in self._blocker_thread
            if e.get("fix_type") in ("skill", "claude")
        ]

        proposed_updates = []
        if skill_candidates:
            proposed_updates = await workflow.execute_activity(
                propose_skill_updates_activity,
                args=[agent_id, skill_candidates, execute_result],
                start_to_close_timeout=timedelta(seconds=60),
                retry_policy=RetryPolicy(maximum_attempts=1),
            )

        # ── Done ──────────────────────────────────────────────
        self._stage = "complete"

        return WorkflowResult(
            task_id=task_id,
            status="complete",
            summary=execute_result.get("summary", "Task completed."),
            needs_ticket=execute_result.get("needs_ticket", False),
            suggested_type=execute_result.get("suggested_type"),
            suggested_title=execute_result.get("suggested_title"),
            suggested_priority=execute_result.get("suggested_priority"),
            suggested_team=execute_result.get("suggested_team"),
            blocker_thread=self._blocker_thread,
            proposed_skill_updates=proposed_updates,
        )

    # ── Helpers ───────────────────────────────────────────────

    def _stopped_result(self, task_id: str) -> WorkflowResult:
        reason = self._stop.reason if self._stop else "Manually stopped"
        return WorkflowResult(
            task_id=task_id,
            status="stopped",
            summary=reason,
            needs_ticket=False,
            blocker_thread=self._blocker_thread,
            error=reason,
        )
