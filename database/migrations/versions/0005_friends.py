"""usernames, friends, and being found by username

Revision ID: 0005
Revises: 0004
"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from elora.usernames import suggest

revision = '0005'
down_revision = '0004'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('user_profiles', sa.Column('username', sa.String(length=30), nullable=True))
    db, taken = op.get_bind(), set()
    for uid, name in db.execute(sa.text('SELECT p.user_id, p.display_name FROM user_profiles p JOIN users u ON u.id = p.user_id '
                                        'ORDER BY u.created_at')).all():
        pick = suggest(name)
        while pick in taken:
            pick = suggest(name)
        taken.add(pick)
        db.execute(sa.text('UPDATE user_profiles SET username = :n WHERE user_id = :u'), {'n': pick, 'u': uid})
    op.alter_column('user_profiles', 'username', nullable=False)
    op.create_unique_constraint('uq_user_profiles_username', 'user_profiles', ['username'])
    op.add_column('privacy_settings', sa.Column('findable', sa.Boolean(), server_default='false', nullable=False))
    op.execute("UPDATE privacy_settings SET findable = true FROM users WHERE users.id = privacy_settings.user_id "
               "AND users.birth_date <= current_date - interval '18 years'")
    op.create_table(
        'friendships',
        sa.Column('id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('requester_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('addressee_id', postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column('status', sa.String(length=10), server_default='PENDING', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('responded_at', sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint('requester_id <> addressee_id', name='friend_not_self'),
        sa.ForeignKeyConstraint(['requester_id'], ['users.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['addressee_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index('uq_friend_pair', 'friendships', [sa.text('least(requester_id, addressee_id)'),
                                                      sa.text('greatest(requester_id, addressee_id)')], unique=True)
    op.create_index('ix_friendships_requester_id', 'friendships', ['requester_id'])
    op.create_index('ix_friendships_addressee_id', 'friendships', ['addressee_id'])


def downgrade():
    op.drop_table('friendships')
    op.drop_column('privacy_settings', 'findable')
    op.drop_column('user_profiles', 'username')
