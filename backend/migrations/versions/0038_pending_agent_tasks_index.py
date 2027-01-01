"""Partial index on agent_tasks(business_id) for status='pending', to speed up the per-business
pending-task count used by GET /api/v1/businesses. Confirmed locally via EXPLAIN ANALYZE that the
planner adopts this index (Index Only Scan replacing a full seq scan of agent_tasks). Additive only.

Revision ID: 0038_pending_agent_tasks_index
Revises: 0037_competitor_maps_rank
Create Date: 2026-12-30
"""
from alembic import op

revision = "0038_pending_agent_tasks_index"
down_revision = "0037_competitor_maps_rank"
branch_labels = None
depends_on = None

INDEX_NAME = "ix_agent_tasks_pending_business"


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute(
            f"CREATE INDEX CONCURRENTLY IF NOT EXISTS {INDEX_NAME} "
            "ON agent_tasks (business_id) WHERE status = 'pending'"
        )


def downgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute(f"DROP INDEX CONCURRENTLY IF EXISTS {INDEX_NAME}")
