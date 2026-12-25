"""a time for the plans April notes, and calls written down for April by each person's choice in a chat

Revision ID: 0007
Revises: 0006
"""
import sqlalchemy as sa
from alembic import op

revision = '0007'
down_revision = '0006'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('memories', sa.Column('event_time', sa.Time(), nullable=True))
    # Off for everyone until they switch it on themselves.
    op.add_column('conversation_members', sa.Column('call_consent', sa.Boolean(), server_default='false', nullable=False))


def downgrade():
    op.drop_column('conversation_members', 'call_consent')
    op.drop_column('memories', 'event_time')
