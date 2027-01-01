"""Cache competitor homepage title and description to avoid repeated HTTP fetches.

Revision ID: 0041_competitor_site_cache
Revises: 0040_self_signup
Create Date: 2026-12-31
"""
import sqlalchemy as sa
from alembic import op

revision = "0041_competitor_site_cache"
down_revision = "0040_self_signup"
branch_labels = None
depends_on = None


def upgrade() -> None:
    cols = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("competitors")}
    if "site_title" not in cols:
        op.add_column("competitors", sa.Column("site_title", sa.String(200), nullable=True))
    if "site_description" not in cols:
        op.add_column("competitors", sa.Column("site_description", sa.String(300), nullable=True))
    if "site_scanned_at" not in cols:
        op.add_column("competitors", sa.Column("site_scanned_at", sa.DateTime(timezone=True), nullable=True))
    if "site_scanned_url" not in cols:
        op.add_column("competitors", sa.Column("site_scanned_url", sa.String(500), nullable=True))


def downgrade() -> None:
    op.drop_column("competitors", "site_scanned_url")
    op.drop_column("competitors", "site_scanned_at")
    op.drop_column("competitors", "site_description")
    op.drop_column("competitors", "site_title")
