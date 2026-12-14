"""Where Google Maps listed a competitor and for how many searches. Additive only.

Revision ID: 0037_competitor_maps_rank
Revises: 0036_provider_cache
Create Date: 2026-12-14
"""
import sqlalchemy as sa
from alembic import op

revision = "0037_competitor_maps_rank"
down_revision = "0036_provider_cache"
branch_labels = None
depends_on = None


def upgrade() -> None:
    have = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("competitors")}  # the app may have added them at start-up
    for name, col in (("maps_rank", sa.Integer()), ("found_for", sa.Integer()), ("found_by", sa.JSON())):
        if name not in have:
            op.add_column("competitors", sa.Column(name, col, nullable=True))


def downgrade() -> None:
    for name in ("found_by", "found_for", "maps_rank"):
        op.drop_column("competitors", name)
