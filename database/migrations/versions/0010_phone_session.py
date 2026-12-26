"""a phone gets notifications only while its sign-in lasts

Revision ID: 0010
Revises: 0009
"""
import sqlalchemy as sa
from alembic import op

revision = '0010'
down_revision = '0009'
branch_labels = None
depends_on = None


def upgrade():
    op.execute("DELETE FROM user_devices")  # addresses from Expo's service, which is no longer used
    op.add_column('user_devices', sa.Column('session_id', sa.Uuid(), nullable=True))
    op.create_foreign_key('user_devices_session_id_fkey', 'user_devices', 'auth_sessions', ['session_id'], ['id'], ondelete='CASCADE')
    op.create_index(op.f('ix_user_devices_session_id'), 'user_devices', ['session_id'], unique=False)


def downgrade():
    op.drop_index(op.f('ix_user_devices_session_id'), table_name='user_devices')
    op.drop_constraint('user_devices_session_id_fkey', 'user_devices', type_='foreignkey')
    op.drop_column('user_devices', 'session_id')
