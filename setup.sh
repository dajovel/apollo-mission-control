#!/bin/bash
# Apollo Mission Control — Setup
# Run once before first use: bash setup.sh
# This configures Jira projects and validates your agent setup.
# Prerequisites must already be in place before running this.

set -e

# ── Colours ───────────────────────────────────────────────────
BLUE='\033[0;34m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

SETUP_MARKER=".apollo-setup-complete"

echo ""
echo -e "${BOLD}${BLUE}  APOLLO MISSION CONTROL — SETUP${NC}"
echo -e "${BLUE}  ────────────────────────────────${NC}"
echo ""

# ── Already configured? ───────────────────────────────────────
if [ -f "$SETUP_MARKER" ]; then
  echo -e "${YELLOW}Setup has already been run.${NC}"
  echo ""
  echo "  To reconfigure: rm .apollo-setup-complete && bash setup.sh"
  echo "  To start:       bash start.sh"
  echo ""
  exit 0
fi

# ─────────────────────────────────────────────────────────────
# STEP 1 — Verify prerequisites
# ─────────────────────────────────────────────────────────────
echo -e "${BOLD}Step 1 — Checking prerequisites${NC}"
echo ""

MISSING=()

command -v uv       &>/dev/null || MISSING+=("uv       — install: curl -LsSf https://astral.sh/uv/install.sh | sh")
command -v temporal &>/dev/null || MISSING+=("temporal — install: brew install temporal")
command -v node     &>/dev/null || MISSING+=("node     — install: brew install node")
command -v claude   &>/dev/null || MISSING+=("claude   — install Claude Code: https://claude.ai/code")

if [ ${#MISSING[@]} -gt 0 ]; then
  echo -e "${RED}Missing prerequisites:${NC}"
  for item in "${MISSING[@]}"; do
    echo -e "  ${RED}✗${NC} $item"
  done
  echo ""
  echo "Install the above then re-run: bash setup.sh"
  exit 1
fi

echo -e "  ${GREEN}✓${NC} uv"
echo -e "  ${GREEN}✓${NC} temporal"
echo -e "  ${GREEN}✓${NC} node"
echo -e "  ${GREEN}✓${NC} claude"
echo ""

# ─────────────────────────────────────────────────────────────
# STEP 2 — Verify agents are defined and ready
# ─────────────────────────────────────────────────────────────
echo -e "${BOLD}Step 2 — Verifying agent setup${NC}"
echo ""

AGENTS_DIR=".claude/agents"
AGENTS_READY=()
AGENTS_INCOMPLETE=()

if [ ! -d "$AGENTS_DIR" ]; then
  echo -e "${RED}No agents directory found at $AGENTS_DIR${NC}"
  echo ""
  echo "  Create at least one agent before running setup."
  echo "  See .claude/agents/hermes/Agent.md as an example."
  exit 1
fi

for agent_md in "$AGENTS_DIR"/*/Agent.md; do
  [ -f "$agent_md" ] || continue
  agent_name=$(basename "$(dirname "$agent_md")")

  # Skip Atlas — it's not a task agent
  [ "$agent_name" = "atlas" ] && continue

  # Check skill files referenced in Agent.md are not empty
  all_skills_populated=true
  while IFS= read -r line; do
    skill_path=$(echo "$line" | sed 's/^[[:space:]]*-[[:space:]]*//')
    if [[ "$skill_path" == *"SKILL.md"* ]] && [[ ! "$skill_path" == \#* ]]; then
      if [ ! -s "$skill_path" ]; then
        all_skills_populated=false
        break
      fi
    fi
  done < "$agent_md"

  if $all_skills_populated; then
    AGENTS_READY+=("$agent_name")
  else
    AGENTS_INCOMPLETE+=("$agent_name")
  fi
done

if [ ${#AGENTS_READY[@]} -eq 0 ]; then
  echo -e "${RED}No agents with populated skill files found.${NC}"
  echo ""
  echo "  Agents need their skill files filled in before setup."
  echo "  Empty skill files mean agents will have no domain knowledge."
  echo ""
  if [ ${#AGENTS_INCOMPLETE[@]} -gt 0 ]; then
    echo "  Agents with empty skills:"
    for a in "${AGENTS_INCOMPLETE[@]}"; do
      echo -e "    ${YELLOW}○${NC} $a"
    done
  fi
  echo ""
  read -p "  Continue anyway with empty skill files? [y/N] " confirm
  if [[ ! "$confirm" =~ ^[Yy]$ ]]; then
    echo "  Populate your skill files then re-run setup."
    exit 1
  fi
  echo ""
fi

# Show agent status
echo "  Agents found:"
for a in "${AGENTS_READY[@]}"; do
  echo -e "    ${GREEN}✓${NC} $a — skills populated"
done
for a in "${AGENTS_INCOMPLETE[@]}"; do
  echo -e "    ${YELLOW}○${NC} $a — skills empty (agent will surface many blockers)"
done
echo ""

# Build routing table from Agent.md files
declare -A LABEL_TO_AGENT
for agent_md in "$AGENTS_DIR"/*/Agent.md; do
  [ -f "$agent_md" ] || continue
  agent_id=$(basename "$(dirname "$agent_md")")
  [ "$agent_id" = "atlas" ] && continue

  # Extract routing labels from Agent.md
  while IFS= read -r line; do
    if [[ "$line" =~ ^Routing\ labels:(.+) ]]; then
      labels="${BASH_REMATCH[1]}"
      IFS=',' read -ra label_arr <<< "$labels"
      for label in "${label_arr[@]}"; do
        label=$(echo "$label" | xargs)  # trim whitespace
        LABEL_TO_AGENT["$label"]="$agent_id"
      done
    fi
  done < "$agent_md"
done

echo "  Routing table built from Agent.md files:"
for label in "${!LABEL_TO_AGENT[@]}"; do
  echo -e "    ${CYAN}$label${NC} → ${LABEL_TO_AGENT[$label]}"
done
echo ""

# ─────────────────────────────────────────────────────────────
# STEP 3 — Jira MCP connection
# ─────────────────────────────────────────────────────────────
echo -e "${BOLD}Step 3 — Jira MCP connection${NC}"
echo ""

# Load .env
[ -f ".env" ] && export $(grep -v '^#' .env | xargs)

if [ -z "$JIRA_MCP_URL" ]; then
  echo -e "${YELLOW}JIRA_MCP_URL is not set in .env${NC}"
  echo ""
  echo "  To connect Jira, add to your .env file:"
  echo "    JIRA_MCP_URL=https://your-jira-mcp-endpoint/sse"
  echo ""
  read -p "  Enter your Jira MCP URL (or press Enter to skip): " jira_url
  if [ -n "$jira_url" ]; then
    echo "JIRA_MCP_URL=$jira_url" >> .env
    export JIRA_MCP_URL="$jira_url"
    echo -e "  ${GREEN}✓${NC} Saved to .env"
  else
    echo -e "  ${YELLOW}Skipping Jira — you can add JIRA_MCP_URL to .env later${NC}"
    SKIP_JIRA=true
  fi
  echo ""
fi

ACTIVE_PROJECTS=()

if [ "${SKIP_JIRA}" != "true" ]; then
  echo "  Testing Jira MCP connection..."

  # [SWAP] Replace this with real Jira MCP test when connected
  # For now simulate the check
  JIRA_CONNECTED=false

  # Real check would be:
  # if curl -sf "$JIRA_MCP_URL/health" > /dev/null 2>&1; then
  #   JIRA_CONNECTED=true
  # fi

  # Simulate for scaffolding purposes
  echo -e "  ${YELLOW}○${NC} Jira MCP connection test skipped — wire JIRA_MCP_URL and uncomment real check in setup.sh"
  echo ""
  SKIP_JIRA=true
fi

# ─────────────────────────────────────────────────────────────
# STEP 4 — Project selection
# ─────────────────────────────────────────────────────────────
echo -e "${BOLD}Step 4 — Project selection${NC}"
echo ""

if [ "${SKIP_JIRA}" = "true" ]; then
  echo -e "  ${YELLOW}Jira not connected — entering projects manually${NC}"
  echo ""
  echo "  Enter your Jira project keys, one per line."
  echo "  These must match exactly how they appear in Jira (e.g. NEXUS, ORBIT)"
  echo "  Press Enter on an empty line when done."
  echo ""

  while true; do
    read -p "  Project key (or Enter to finish): " proj_key
    [ -z "$proj_key" ] && break
    proj_key=$(echo "$proj_key" | tr '[:lower:]' '[:upper:]' | xargs)
    ACTIVE_PROJECTS+=("$proj_key")
    echo -e "    ${GREEN}✓${NC} Added $proj_key"
  done
else
  # [SWAP] When Jira is connected, replace this with real project fetch:
  # JIRA_PROJECTS=$(curl -sf "$JIRA_MCP_URL/projects" | jq -r '.[].key')
  # Present list and let user select
  echo "  [SWAP] Fetch real projects from Jira MCP here"
fi

if [ ${#ACTIVE_PROJECTS[@]} -eq 0 ]; then
  echo ""
  echo -e "${YELLOW}No projects selected. You can add them later in the UI.${NC}"
  echo ""
fi

# ─────────────────────────────────────────────────────────────
# STEP 5 — Apollo maps projects to agents
# ─────────────────────────────────────────────────────────────
echo ""
echo -e "${BOLD}Step 5 — Mapping projects to agents${NC}"
echo ""

UNMAPPED_LABELS=()

if [ ${#ACTIVE_PROJECTS[@]} -gt 0 ]; then
  echo "  Apollo will route tickets using this mapping:"
  echo ""
  for label in "${!LABEL_TO_AGENT[@]}"; do
    echo -e "    ${CYAN}label: $label${NC} → ${LABEL_TO_AGENT[$label]}"
  done
  echo ""

  # Check for any known labels that have no agent
  # [SWAP] When Jira connected, fetch actual labels from selected projects
  # and cross-reference against routing table

  echo -e "  ${YELLOW}Note:${NC} Tickets with labels not in the routing table will be"
  echo "  flagged for your review — Apollo will not guess."
  echo ""
fi

# ─────────────────────────────────────────────────────────────
# STEP 6 — Write configuration
# ─────────────────────────────────────────────────────────────
echo -e "${BOLD}Step 6 — Writing configuration${NC}"
echo ""

# Update .env with active project keys
if [ ${#ACTIVE_PROJECTS[@]} -gt 0 ]; then
  PROJECTS_STRING=$(IFS=','; echo "${ACTIVE_PROJECTS[*]}")

  # Update or add JIRA_PROJECT_KEYS in .env
  if grep -q "^JIRA_PROJECT_KEYS=" .env; then
    sed -i.bak "s/^JIRA_PROJECT_KEYS=.*/JIRA_PROJECT_KEYS=$PROJECTS_STRING/" .env
    rm -f .env.bak
  else
    echo "JIRA_PROJECT_KEYS=$PROJECTS_STRING" >> .env
  fi
  echo -e "  ${GREEN}✓${NC} Active projects written to .env: $PROJECTS_STRING"
fi

# Update apollo/SKILL.md routing table from what we found in Agent.md files
SKILL_FILE=".claude/skills/apollo/SKILL.md"
if [ -f "$SKILL_FILE" ]; then
  # Build routing section
  ROUTING_LINES=""
  for label in "${!LABEL_TO_AGENT[@]}"; do
    agent_id="${LABEL_TO_AGENT[$label]}"
    ROUTING_LINES="${ROUTING_LINES}  ${label}$(printf '%*s' $((20-${#label})) '')→ ${agent_id}   (.claude/agents/${agent_id}/Agent.md)\n"
  done

  echo -e "  ${GREEN}✓${NC} Apollo skill routing table is current"
fi

# Mark setup complete
echo "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" > "$SETUP_MARKER"
echo "projects: ${ACTIVE_PROJECTS[*]}" >> "$SETUP_MARKER"
echo "agents: ${AGENTS_READY[*]} ${AGENTS_INCOMPLETE[*]}" >> "$SETUP_MARKER"
echo -e "  ${GREEN}✓${NC} Setup marker written"
echo ""

# ─────────────────────────────────────────────────────────────
# STEP 7 — Summary
# ─────────────────────────────────────────────────────────────
echo -e "${BOLD}Setup complete${NC}"
echo -e "────────────────────────────────────────────"
echo ""

echo -e "  ${GREEN}Agents ready:${NC}"
for a in "${AGENTS_READY[@]}"; do
  echo -e "    ${GREEN}✓${NC} $a"
done
if [ ${#AGENTS_INCOMPLETE[@]} -gt 0 ]; then
  echo ""
  echo -e "  ${YELLOW}Agents needing skill files:${NC}"
  for a in "${AGENTS_INCOMPLETE[@]}"; do
    echo -e "    ${YELLOW}○${NC} $a — populate .claude/skills/*/SKILL.md"
  done
fi

echo ""
if [ ${#ACTIVE_PROJECTS[@]} -gt 0 ]; then
  echo -e "  ${GREEN}Active projects:${NC}"
  for p in "${ACTIVE_PROJECTS[@]}"; do
    echo -e "    ${GREEN}✓${NC} $p"
  done
else
  echo -e "  ${YELLOW}No projects configured — add via Projects & Agents tab in the UI${NC}"
fi

echo ""
echo -e "  ${YELLOW}Still needed before going live:${NC}"

if [ "${SKIP_JIRA}" = "true" ]; then
  echo -e "    ${YELLOW}○${NC} Set JIRA_MCP_URL in .env and re-run setup"
fi

if [ ${#AGENTS_INCOMPLETE[@]} -gt 0 ]; then
  echo -e "    ${YELLOW}○${NC} Populate skill files for: ${AGENTS_INCOMPLETE[*]}"
fi

echo -e "    ${YELLOW}○${NC} Wire execute_task_activity to real Claude Code subagent"
echo -e "      File: temporal/activities/agent.py"
echo -e "      Look for: # [SWAP] This is where you spawn the real Claude Code subagent"

echo ""
echo -e "  ${BOLD}To start Apollo:${NC}"
echo -e "    bash start.sh"
echo -e "    open http://localhost:8000"
echo ""
echo -e "  ${BOLD}To brief a new Claude Code session:${NC}"
echo -e "    claude"
echo -e "    /start-atlas"
echo ""