"""asking a relative from another family to join this one

Revision ID: 0011
Revises: 0010
"""
import sqlalchemy as sa
from alembic import op

revision = '0011'
down_revision = '0010'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'family_requests',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('family_network_id', sa.Uuid(), nullable=False),
        sa.Column('requester_id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=False),
        sa.Column('anchor_person_id', sa.Uuid(), nullable=False),
        sa.Column('relation', sa.String(length=20), nullable=False),
        sa.Column('is_private', sa.Boolean(), server_default='false', nullable=False),
        sa.Column('status', sa.String(length=10), server_default='PENDING', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('responded_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['family_network_id'], ['family_networks.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['requester_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['anchor_person_id'], ['persons.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('family_network_id', 'user_id'),
    )
    for column in ('family_network_id', 'requester_id', 'user_id', 'anchor_person_id'):
        op.create_index(op.f(f'ix_family_requests_{column}'), 'family_requests', [column])


def downgrade():
    op.drop_table('family_requests')
