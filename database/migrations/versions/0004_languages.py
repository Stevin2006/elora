"""a language for April and chats beside the app's, and translated messages

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('user_profiles', sa.Column('communication_language', sa.String(length=10), server_default='en-IN',
                                             nullable=False))
    op.add_column('user_profiles', sa.Column('languages_chosen', sa.Boolean(), server_default='false', nullable=False))
    op.execute('UPDATE user_profiles SET communication_language = preferred_language')
    op.create_table(
        'message_translations',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('message_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('language', sa.String(length=10), nullable=False),
        sa.Column('source_language', sa.String(length=10), nullable=False),
        sa.Column('transcript', sa.Text(), server_default='', nullable=False),
        sa.Column('text', sa.Text(), server_default='', nullable=False),
        sa.Column('media_id', postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column('voice', sa.String(length=8), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['message_id'], ['messages.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['media_id'], ['media_assets.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('message_id', 'language'),
    )


def downgrade():
    op.drop_table('message_translations')
    op.drop_column('user_profiles', 'languages_chosen')
    op.drop_column('user_profiles', 'communication_language')
