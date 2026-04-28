"""Shared Temporal client connection."""

from temporalio.client import Client
from config import TEMPORAL_HOST, TEMPORAL_NAMESPACE


async def get_client() -> Client:
    """Create and return a Temporal client."""
    return await Client.connect(
        TEMPORAL_HOST,
        namespace=TEMPORAL_NAMESPACE,
    )


async def check_connection() -> None:
    """Verify Temporal is reachable — used by make check."""
    try:
        client = await get_client()
        print(f"✓ Connected to Temporal at {TEMPORAL_HOST}")
        print(f"  Namespace: {TEMPORAL_NAMESPACE}")
    except Exception as e:
        print(f"✗ Cannot connect to Temporal at {TEMPORAL_HOST}")
        print(f"  Error: {e}")
        print(f"  Is your Temporal server running? Try: temporal server start-dev")
