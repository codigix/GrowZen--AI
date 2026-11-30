"""The SEO difficulty report of a keyword kept once for every project. Additive only.

Revision ID: 0035_kd_reports
Revises: 0034_keyword_reports
Create Date: 2026-11-30
"""
import sqlalchemy as sa
from alembic import op

revision = "0035_kd_reports"
down_revision = "0034_keyword_reports"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if "kd_reports" in sa.inspect(op.get_bind()).get_table_names():  # the app may have created it at start-up
        return
    op.create_table(
        "kd_reports",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("keyword", sa.String(255), nullable=False),
        sa.Column("country", sa.String(2), nullable=False, server_default=""),
        sa.Column("place", sa.String(255), nullable=False, server_default=""),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("keyword", "country", "place"),
    )


def downgrade() -> None:
    op.drop_table("kd_reports")
