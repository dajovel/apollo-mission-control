# Apollo Mission Control — Makefile
# Prerequisites: uv installed, Temporal server installed

.PHONY: install run-server run-worker run run-all clean check

# Install all dependencies into uv-managed venv
install:
	uv sync

# Run the FastAPI web server only
run-server:
	uv run uvicorn main:app --reload --host 0.0.0.0 --port 8000

# Run the Temporal worker only
run-worker:
	uv run python -m temporal.worker

# Start worker + server (requires Temporal already running separately)
run:
	@echo "Starting Apollo Mission Control..."
	@echo "Open http://localhost:8000"
	@uv run python -m temporal.worker &
	@uv run uvicorn main:app --reload --host 0.0.0.0 --port 8000

# Start everything including Temporal in one command
run-all:
	@echo "Starting Temporal + worker + server..."
	@temporal server start-dev &
	@sleep 3
	@uv run python -m temporal.worker &
	@sleep 1
	@echo "Open http://localhost:8000"
	@uv run uvicorn main:app --reload --host 0.0.0.0 --port 8000

# Check Temporal connection
check:
	uv run python -c "from temporal.connection import check_connection; import asyncio; asyncio.run(check_connection())"

# Stop all background processes
stop:
	@pkill -f "temporal server" 2>/dev/null; true
	@pkill -f "temporal.worker" 2>/dev/null; true
	@echo "Stopped"

# Clean generated files
clean:
	find . -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null; true
	find . -name "*.pyc" -delete 2>/dev/null; true