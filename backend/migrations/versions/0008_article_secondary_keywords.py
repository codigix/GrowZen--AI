"""Articles keep the primary keyword and the secondary keywords in separate fields.

Revision ID: 0008_article_secondary_keywords
Revises: 0007_article_keywords
Create Date: 2026-10-29
"""
import sqlalchemy as sa
from alembic import op

revision = "0008_article_secondary_keywords"
down_revision = "0007_article_keywords"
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
    if "secondary_keywords" in existing:
        return  # already applied (table created from the current model)
    if "secondary_keywords" not in existing:
        op.add_column("articles", sa.Column("secondary_keywords", sa.JSON, nullable=True, server_default="[]"))
    if "keyword" not in existing:
        op.add_column("articles", sa.Column("keyword", sa.String(255), nullable=False, server_default=""))
    if "keywords" in existing:
        # migrate: first element of keywords JSON → keyword, rest → secondary_keywords
        op.execute(sa.text("""
            UPDATE articles
            SET keyword = COALESCE(keywords->>0, ''),
                secondary_keywords = CASE
                    WHEN jsonb_array_length(COALESCE(keywords::jsonb, '[]'::jsonb)) > 1
                    THEN (keywords::jsonb - 0)::json
                    ELSE '[]'::json
                END
            WHERE keywords IS NOT NULL AND keywords != '[]'
        """))
        op.drop_column("articles", "keywords")


def downgrade() -> None:
    pass
