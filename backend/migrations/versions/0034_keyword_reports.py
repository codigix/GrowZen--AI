"""Keyword reports kept after they are read once (the keyword overview and the SEO difficulty), shown again from the database. Additive only.

Revision ID: 0034_keyword_reports
Revises: 0033_competitor_snapshot
Create Date: 2026-11-30
"""
import sqlalchemy as sa
from alembic import op

revision = "0034_keyword_reports"
down_revision = "0033_competitor_snapshot"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if "keyword_reports" in sa.inspect(op.get_bind()).get_table_names():  # the app may have created it at start-up
        return
    op.create_table(
        "keyword_reports",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("business_id", sa.Integer(), sa.ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("keyword", sa.String(255), nullable=False),
        sa.Column("country", sa.String(2), nullable=False, server_default=""),
        sa.Column("places", sa.String(255), nullable=False, server_default=""),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("business_id", "kind", "keyword", "country", "places"),
    )


def downgrade() -> None:
    op.drop_table("keyword_reports")
