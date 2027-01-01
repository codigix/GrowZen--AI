"""merge latest migration heads

Revision ID: b6ac4ee70c60
Revises: 0038_pending_agent_tasks_index, 0041_competitor_site_cache
Create Date: 2027-01-01 17:19:24.733185
"""
from alembic import op
import sqlalchemy as sa


revision = 'b6ac4ee70c60'
down_revision = ('0038_pending_agent_tasks_index', '0041_competitor_site_cache')
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
