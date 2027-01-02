"""Page SEO analysis cache: survives app restarts.

Revision ID: 0042_page_seo_cache
Revises: 0041_competitor_site_cache
Create Date: 2027-01-02
"""
import sqlalchemy as sa
from alembic import op

revision = "0042_page_seo_cache"
down_revision = "b6ac4ee70c60"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "page_seo_cache" not in inspector.get_table_names():
        op.create_table(
            "page_seo_cache",
            sa.Column("id", sa.Integer, primary_key=True),
            sa.Column("business_id", sa.Integer, sa.ForeignKey("businesses.id", ondelete="CASCADE"), nullable=False, index=True),
            sa.Column("url", sa.String(1000), nullable=False),
            sa.Column("result", sa.JSON, nullable=False),
            sa.Column("fetched_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
            sa.Column("etag", sa.String(200), nullable=True),
            sa.Column("last_modified", sa.String(200), nullable=True),
            sa.UniqueConstraint("business_id", "url"),
        )


def downgrade() -> None:
    op.drop_table("page_seo_cache")
