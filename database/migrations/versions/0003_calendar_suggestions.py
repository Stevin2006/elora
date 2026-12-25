"""remember which plans were already offered for the calendar

Revision ID: 0003
Revises: 0002
"""
import sqlalchemy as sa
from alembic import op

revision = '0003'
down_revision = '0002'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('memories', sa.Column('calendar_answered', sa.Boolean(), server_default='false', nullable=False))


def downgrade():
    op.drop_column('memories', 'calendar_answered')
