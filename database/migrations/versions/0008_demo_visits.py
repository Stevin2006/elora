"""private copies of the invented family for people trying Elora without an account

Revision ID: 0008
Revises: 0007
"""
import sqlalchemy as sa
from alembic import op

revision = '0008'
down_revision = '0007'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('users', sa.Column('demo_id', sa.UUID(), nullable=True))
    op.create_index('ix_users_demo_id', 'users', ['demo_id'])
    op.create_index('ix_search_hash', 'search_documents', ['content_hash'])


def downgrade():
    op.drop_index('ix_search_hash', 'search_documents')
    op.drop_index('ix_users_demo_id', 'users')
    op.drop_column('users', 'demo_id')
