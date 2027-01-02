"""Articles cover all the selected keywords together: keywords + rising_keywords replace the single `rising` flag.

Revision ID: 0007_article_keywords
Revises: 0006_articles
Create Date: 2026-10-29
"""
import sqlalchemy as sa
from alembic import op

revision = "0007_article_keywords"
down_revision = "0006_articles"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "articles" not in inspector.get_table_names():
        from app.models import Article
        Article.__table__.create(bind=bind)
        return
    existing = {c["name"] for c in inspector.get_columns("articles")}
    if "rising_keywords" in existing:
        return  # already applied (table created from the current model)
    if "rising_keywords" not in existing:
        op.add_column("articles", sa.Column("rising_keywords", sa.JSON, nullable=True, server_default="[]"))
    if "keywords" not in existing and "keyword" not in existing:
        op.add_column("articles", sa.Column("keywords", sa.JSON, nullable=True, server_default="[]"))
    if "rising" in existing:
        op.drop_column("articles", "rising")


def downgrade() -> None:
    pass
