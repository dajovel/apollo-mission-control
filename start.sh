#!/bin/bash
# Apollo Mission Control — Quick Start
# Handles first-time setup and subsequent starts automatically
# Usage: bash start.sh

set -e

BLUE='\033[0;34m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m' # No Color

echo ""
echo -e "${BLUE}  APOLLO MISSION CONTROL${NC}"
echo -e "${BLUE}  ─────────────────────${NC}"
echo ""

# ── Check we're in the right directory ───────────────────────
if [ ! -f "main.py" ] || [ ! -f "pyproject.toml" ]; then
  echo -e "${RED}Error: Run this script from the apollo-mission-control directory${NC}"
  echo "  cd /path/to/apollo-mission-control && bash start.sh"
  exit 1
fi

# ── Check uv is installed ─────────────────────────────────────
if ! command -v uv &> /dev/null; then
  echo -e "${RED}Error: uv is not installed${NC}"
  echo "  Install with: curl -LsSf https://astral.sh/uv/install.sh | sh"
  exit 1
fi

# ── Check Temporal is installed ───────────────────────────────
if ! command -v temporal &> /dev/null; then
  echo -e "${RED}Error: Temporal CLI is not installed${NC}"
  echo "  Install with: brew install temporal"
  exit 1
fi

# ── First time setup ──────────────────────────────────────────
if [ ! -d ".venv" ]; then
  echo -e "${YELLOW}First run detected — setting up environment...${NC}"
  echo ""

  # Install Python dependencies
  echo "Installing Python dependencies..."
  uv sync
  echo -e "${GREEN}✓ Dependencies installed${NC}"

  # Copy .env if not present
  if [ ! -f ".env" ] && [ -f ".env.example" ]; then
    cp .env.example .env
    echo -e "${GREEN}✓ Created .env from .env.example${NC}"
  fi

  echo ""
fi

# ── Build frontend if needed ──────────────────────────────────
if [ ! -d "frontend/dist" ] || [ ! -f "frontend/dist/index.html" ]; then
  echo -e "${YELLOW}Building frontend...${NC}"
  if [ ! -d "frontend/node_modules" ]; then
    echo "Installing frontend dependencies..."
    cd frontend && npm install && cd ..
  fi
  cd frontend && npm run build && cd ..
  echo -e "${GREEN}✓ Frontend built${NC}"
  echo ""
fi

# ── Check setup has been run ─────────────────────────────────
if [ ! -f ".apollo-setup-complete" ]; then
  echo -e "${YELLOW}Setup has not been run yet.${NC}"
  echo ""
  echo "  Run setup first: bash setup.sh"
  echo "  This configures your Jira projects and validates your agents."
  echo ""
  read -p "  Continue without setup? [y/N] " confirm
  if [[ ! "$confirm" =~ ^[Yy]$ ]]; then
    echo ""
    echo "  Run: bash setup.sh"
    exit 1
  fi
  echo ""
fi

# ── Check .env exists ─────────────────────────────────────────
if [ ! -f ".env" ]; then
  echo -e "${YELLOW}No .env file found — creating from defaults...${NC}"
  cat > .env << 'EOF'
TEMPORAL_HOST=localhost:7233
TEMPORAL_NAMESPACE=default
TEMPORAL_TASK_QUEUE=apollo-tasks
AGENT_OPS_PROJECT=AGENT-OPS
POLL_INTERVAL_MINUTES=15
SKILLS_PATH=.claude/skills
AGENTS_PATH=.claude/agents
EOF
  echo -e "${GREEN}✓ Created .env${NC}"
  echo ""
fi

# ── Start Temporal ────────────────────────────────────────────
echo -e "Starting ${BLUE}Temporal${NC} server..."
temporal server start-dev \
  --log-level warn \
  > /tmp/apollo-temporal.log 2>&1 &
TEMPORAL_PID=$!
echo -e "${GREEN}✓ Temporal started${NC} (pid $TEMPORAL_PID)"

# Wait for Temporal to be ready
sleep 3

# ── Verify Temporal connection ────────────────────────────────
echo "Checking Temporal connection..."
if uv run python -c "
from temporal.connection import check_connection
import asyncio
async def check():
    from temporalio.client import Client
    try:
        await Client.connect('localhost:7233')
        return True
    except:
        return False
result = asyncio.run(check())
exit(0 if result else 1)
" 2>/dev/null; then
  echo -e "${GREEN}✓ Temporal connected${NC}"
else
  echo -e "${RED}✗ Temporal not responding — check /tmp/apollo-temporal.log${NC}"
  exit 1
fi

# ── Start Temporal worker ─────────────────────────────────────
echo -e "Starting ${BLUE}Temporal worker${NC}..."
uv run python -m temporal.worker \
  > /tmp/apollo-worker.log 2>&1 &
WORKER_PID=$!
echo -e "${GREEN}✓ Worker started${NC} (pid $WORKER_PID)"

sleep 1

# ── Write PIDs for clean shutdown ─────────────────────────────
echo "$TEMPORAL_PID" > /tmp/apollo-temporal.pid
echo "$WORKER_PID"   > /tmp/apollo-worker.pid

# ── Summary ───────────────────────────────────────────────────
echo ""
echo -e "${GREEN}  All systems ready${NC}"
echo -e "  ─────────────────────────────────────────"
echo -e "  UI:       ${BLUE}http://localhost:8000${NC}"
echo -e "  API docs: ${BLUE}http://localhost:8000/docs${NC}"
echo -e "  Temporal: ${BLUE}http://localhost:8233${NC}"
echo ""
echo -e "  Logs:"
echo -e "    Temporal: tail -f /tmp/apollo-temporal.log"
echo -e "    Worker:   tail -f /tmp/apollo-worker.log"
echo -e "    Server:   shown below"
echo ""
echo -e "  Press ${YELLOW}Ctrl+C${NC} to stop the server"
echo -e "  Run ${YELLOW}bash stop.sh${NC} to stop all background processes"
echo -e "  ─────────────────────────────────────────"
echo ""

# ── Start FastAPI server (foreground — logs visible) ──────────
uv run uvicorn main:app --host 0.0.0.0 --port 8000