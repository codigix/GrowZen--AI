"""One record for every approval of something that goes to Google. Additive only.

Revision ID: 0039_approvals
Revises: 0038_review_requests
Create Date: 2026-12-30
"""
import sqlalchemy as sa
from alembic import op

revision = "0039_approvals"
down_revision = "0038_review_requests"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if sa.inspect(op.get_bind()).has_table("approvals"):
        return
    op.create_table(
        "approvals",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("business_id", sa.Integer(), sa.ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False),
        sa.Column("task_id", sa.Integer(), nullable=False),  # no foreign key: the record outlives a deleted task
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("payload_hash", sa.String(64), nullable=False),
        sa.Column("approved_by", sa.String(160), nullable=False),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("publish_at", sa.DateTime(timezone=True)),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consent", sa.String(200), nullable=False),
    )
    op.create_index("ix_approvals_business_id", "approvals", ["business_id"])
    op.create_index("ix_approvals_task_id", "approvals", ["task_id"])


def downgrade() -> None:
    op.drop_table("approvals")
