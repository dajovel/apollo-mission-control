"""Central configuration — loaded from .env file."""

import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

BASE_DIR = Path(__file__).parent

# Temporal
TEMPORAL_HOST = os.getenv("TEMPORAL_HOST", "localhost:7233")
TEMPORAL_NAMESPACE = os.getenv("TEMPORAL_NAMESPACE", "default")
TEMPORAL_TASK_QUEUE = os.getenv("TEMPORAL_TASK_QUEUE", "apollo-tasks")

# Jira — swap when MCP is wired
JIRA_MCP_URL = os.getenv("JIRA_MCP_URL", None)
JIRA_PROJECT_KEYS = os.getenv("JIRA_PROJECT_KEYS", "NEXUS,ORBIT").split(",")

# Projects
AGENT_OPS_PROJECT = os.getenv("AGENT_OPS_PROJECT", "AGENT-OPS")
POLL_INTERVAL_MINUTES = int(os.getenv("POLL_INTERVAL_MINUTES", "15"))

# File paths
SKILLS_PATH = BASE_DIR / os.getenv("SKILLS_PATH", ".claude/skills")
AGENTS_PATH = BASE_DIR / os.getenv("AGENTS_PATH", ".claude/agents")
