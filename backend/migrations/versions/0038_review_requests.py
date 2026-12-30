"""Customers asked by email for a review. Additive only.

Revision ID: 0038_review_requests
Revises: 0037_competitor_maps_rank
Create Date: 2026-12-30
"""
import sqlalchemy as sa
from alembic import op

revision = "0038_review_requests"
down_revision = "0037_competitor_maps_rank"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if sa.inspect(op.get_bind()).has_table("review_requests"):
        return
    op.create_table(
        "review_requests",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("business_id", sa.Integer(), sa.ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(160)),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("status", sa.String(12), nullable=False, server_default="queued"),
        sa.Column("consent_by", sa.String(160)),
        sa.Column("sent_at", sa.DateTime(timezone=True)),
        sa.Column("reminded_at", sa.DateTime(timezone=True)),
        sa.Column("error", sa.String(300)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("business_id", "email", name="uq_review_requests_business_email"),
    )
    op.create_index("ix_review_requests_business_id", "review_requests", ["business_id"])
    op.create_index("ix_review_requests_status", "review_requests", ["status"])


def downgrade() -> None:
    op.drop_table("review_requests")
