"""The rest of Moz's answer kept with the domain, and a store for paid reads kept once for every project. Additive only.

Revision ID: 0036_provider_cache
Revises: 0035_kd_reports
Create Date: 2026-11-30
"""
import sqlalchemy as sa
from alembic import op

revision = "0036_provider_cache"
down_revision = "0035_kd_reports"
branch_labels = None
depends_on = None


def upgrade() -> None:
    insp = sa.inspect(op.get_bind())
    have = {c["name"] for c in insp.get_columns("bi_domain_metrics")}  # the app may have added them at start-up
    if "ranking_keywords" not in have:
        op.add_column("bi_domain_metrics", sa.Column("ranking_keywords", sa.Integer(), nullable=True))
    if "report_link" not in have:
        op.add_column("bi_domain_metrics", sa.Column("report_link", sa.String(500), nullable=True))
    if "provider_cache" not in insp.get_table_names():
        op.create_table(
            "provider_cache",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("kind", sa.String(30), nullable=False),
            sa.Column("key", sa.String(255), nullable=False),
            sa.Column("payload", sa.JSON(), nullable=False),
            sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("kind", "key"),
        )


def downgrade() -> None:
    op.drop_table("provider_cache")
    op.drop_column("bi_domain_metrics", "report_link")
    op.drop_column("bi_domain_metrics", "ranking_keywords")
