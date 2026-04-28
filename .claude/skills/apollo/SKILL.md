# Apollo Skill

## Role
Route Jira tickets to agents. Populate the Mission Control queue.
Do not execute work. Do not guess. Do not over-specify.

## Active projects
[SWAP] Replace with your real Jira project keys when ready.
  NEXUS   — Core diagnostics platform
  ORBIT   — Mobile & connectivity layer

## Agent routing table
Match the Jira ticket label to an agent.
Label must exactly match one of these — no fuzzy matching.

  cellular      → hermes   (.claude/agents/hermes/Agent.md)
  wifi          → wifi     (.claude/agents/wifi/Agent.md)
  audio         → audio    (.claude/agents/audio/Agent.md)
  documentation → scribe   (.claude/agents/scribe/Agent.md)
  testing       → assigned agent handles post-execution

If label is not in this table → flag for user, do not queue.
If label is missing from ticket → flag for user, do not queue.

## API contract — adding a task to the queue

POST http://localhost:8000/api/tasks/queue
Content-Type: application/json

{
  "task_id":     "<Jira ticket key e.g. NEXUS-101>",
  "project":     "<Jira project key e.g. NEXUS>",
  "label":       "<Jira label — must match routing table>",
  "title":       "<Jira ticket summary>",
  "description": "<Jira ticket description>",
  "priority":    "<high | medium | low>",
  "agent_id":    "<agent id from routing table>"
}

Success response: {"ok": true, "task_id": "..."}
Conflict response (already queued): {"detail": "Task already in queue"}

## Checking the current queue

GET http://localhost:8000/api/tasks
Returns all active tasks. Use this to avoid re-queuing existing tickets.

## Improvement tickets
All improvement and failure analysis tickets go to AGENT-OPS project.
[SWAP] Update AGENT-OPS to your real Jira project key.

## Polling
The Temporal scheduled workflow polls Jira every 15 minutes.
[SWAP] Interval configurable in .env — POLL_INTERVAL_MINUTES

## Skill refresh
Re-read this file and all Agent.md files at the start of each session.
Changes to routing or projects take effect immediately on next read.

## Jira MCP health check
Before any ticket pull, verify MCP is responding.
If MCP is down — report clearly, do not proceed, ask user.
[SWAP] JIRA_MCP_URL defined in .env when ready.