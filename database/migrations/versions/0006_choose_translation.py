"""a second language for talking with April, and translating chats only when asked

Revision ID: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('user_profiles', sa.Column('second_language', sa.String(length=10), nullable=True))
    # On for everyone, because chats have been translated without asking until now.
    op.add_column('user_profiles', sa.Column('auto_translate_text', sa.Boolean(), server_default='true', nullable=False))
    op.add_column('user_profiles', sa.Column('auto_translate_voice', sa.Boolean(), server_default='true', nullable=False))
    op.create_table(
        'translation_requests',
        sa.Column('message_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('user_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['message_id'], ['messages.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('message_id', 'user_id'),
    )
    op.create_index('ix_translation_requests_user_id', 'translation_requests', ['user_id'])


def downgrade():
    op.drop_table('translation_requests')
    op.drop_column('user_profiles', 'auto_translate_voice')
    op.drop_column('user_profiles', 'auto_translate_text')
    op.drop_column('user_profiles', 'second_language')
