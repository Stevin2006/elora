"""automatic translation can be chosen for one chat

Revision ID: 0009
Revises: 0008
"""
import sqlalchemy as sa
from alembic import op

revision = '0009'
down_revision = '0008'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('conversation_members', sa.Column('auto_translate_text', sa.Boolean(), nullable=True))
    op.add_column('conversation_members', sa.Column('auto_translate_voice', sa.Boolean(), nullable=True))


def downgrade():
    op.drop_column('conversation_members', 'auto_translate_voice')
    op.drop_column('conversation_members', 'auto_translate_text')
