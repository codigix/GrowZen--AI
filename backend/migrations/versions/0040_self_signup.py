"""Accounts made on the public sign-up page are marked. Additive only.

Revision ID: 0040_self_signup
Revises: 0039_approvals
Create Date: 2026-12-30
"""
import sqlalchemy as sa
from alembic import op

revision = "0040_self_signup"
down_revision = "0039_approvals"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if "self_signup" not in {c["name"] for c in sa.inspect(op.get_bind()).get_columns("users")}:
        op.add_column("users", sa.Column("self_signup", sa.Boolean(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "self_signup")
