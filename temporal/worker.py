"""
Temporal worker — picks up tasks from the queue and executes them.

Run with: make run-worker
Requires Temporal server running at localhost:7233
"""

import asyncio
import logging

from temporalio.worker import Worker

from temporal.connection import get_client
from temporal.workflows.diagnostic import DiagnosticWorkflow
from temporal.activities.agent import (
    load_skills_activity,
    execute_task_activity,
    run_tests_activity,
    propose_skill_updates_activity,
)
from config import TEMPORAL_TASK_QUEUE

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


async def main():
    client = await get_client()
    logger.info(f"Worker connecting to Temporal task queue: {TEMPORAL_TASK_QUEUE}")

    worker = Worker(
        client,
        task_queue=TEMPORAL_TASK_QUEUE,
        workflows=[DiagnosticWorkflow],
        activities=[
            load_skills_activity,
            execute_task_activity,
            run_tests_activity,
            propose_skill_updates_activity,
        ],
    )

    logger.info("Worker started — waiting for tasks...")
    await worker.run()


if __name__ == "__main__":
    asyncio.run(main())
