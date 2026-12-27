# Database schema

PostgreSQL 17 with `pgvector` and `pg_trgm` is the authority for everything. The schema is `services/api/elora/models.py`; the migration is `database/migrations/versions/0001_initial.py`.

```mermaid
erDiagram
  users ||--|| user_profiles : has
  users ||--|| privacy_settings : has
  users |o--o| persons : claims
  family_networks ||--o{ family_memberships : has
  persons ||--o{ family_memberships : joins
  persons ||--o{ relationship_claims : "from / to"
  family_networks ||--o{ relationship_claims : records
  posts ||--o{ post_audiences : "shown to"
  family_networks ||--o{ post_audiences : receives
  posts ||--o{ comments : has
  conversations ||--o{ conversation_members : has
  conversations ||--o{ messages : has
  conversations ||--o{ calls : hosts
  calls ||--o{ call_participants : has
  calls ||--o{ call_recordings : "one per speaker"
  calls ||--o| call_transcripts : has
  call_transcripts ||--o{ transcript_segments : has
  users ||--o{ consent_records : grants
  users ||--o{ memories : owns
  memories ||--o{ memory_sources : "rests on"
  stories ||--o{ story_media : has
  stories ||--o{ story_tags : mentions
  voice_profiles ||--o{ voice_authorizations : allows
  consent_records ||--o{ voice_authorizations : backs
```

## Choices worth knowing

- **`persons` is separate from `users`.** A tree needs people without accounts: a late grandparent, a baby, someone not invited yet. Claiming an invitation links the two.
- **`relationship_claims` stores facts, not kinship.** Only parent, spouse and sibling types are stored. "Aunt" and "second cousin" are always computed (`docs/FAMILY_GRAPH.md`).
- **Messages are ordered by `seq`** within a conversation, not by time. Read and delivery state is one watermark per member (`last_read_seq`, `last_delivered_seq`), so there is no row per message per reader. `visible_from_seq` hides history from before someone joined.
- **`search_documents` replaces the brief's `memory_embeddings`.** Every searchable thing has one row holding its text, full-text vector and embedding. It has no permission columns: access is always joined from the source, so it can't go stale.
- **`consent_records` is the only place consent lives.** Every use reads it afresh.
- **`outbox_events`** is written in the same transaction as the change that caused it, then run by the worker.

## Changing the schema

Edit the models, then:

```bash
scripts/dev.sh alembic -c database/alembic.ini revision --autogenerate -m "what changed"
```

Read the generated file before applying it. Autogenerate misses extensions and some index options.

```bash
scripts/dev.sh alembic -c database/alembic.ini upgrade head
```

<!-- generated below: scripts/generate-docs.py -->

## Every table

**april_messages**: `id` (key), `session_id` → april_sessions, `role`, `body`, `sources`, `meta`, `created_at`

**april_sessions**: `id` (key), `user_id` → users, `title`, `mode`, `created_at`, `updated_at`

**audit_logs**: `id` (key), `actor_id` → users, `action`, `target_type`, `target_id`, `details`, `created_at`

**auth_sessions**: `id` (key), `user_id` → users, `refresh_hash`, `previous_hash`, `user_agent`, `created_at`, `last_used_at`, `expires_at`, `revoked_at`

**call_participants**: `call_id` (key) → calls, `user_id` (key) → users, `status`, `joined_at`, `left_at`

**call_recordings**: `id` (key), `call_id` → calls, `speaker_id` → users, `media_id` → media_assets, `offset_ms`, `status`, `created_at`

**call_transcripts**: `id` (key), `call_id` → calls, `language`, `source`, `status`, `created_at`

**calls**: `id` (key), `conversation_id` → conversations, `initiated_by` → users, `kind`, `status`, `room_name`, `started_at`, `answered_at`, `ended_at`, `recording_requested_by` → users, `recording_purpose`

**comments**: `id` (key), `post_id` → posts, `author_id` → users, `parent_id` → comments, `body`, `created_at`, `deleted_at`

**conflict_signals**: `id` (key), `user_id` → users, `person_id` → persons, `kind`, `confidence`, `source_message_id` → messages, `status`, `created_at`

**consent_records**: `id` (key), `subject_id` → users, `scope`, `context_type`, `context_id`, `recipient_ids`, `purposes`, `challenge_text`, `challenge_nonce`, `challenge_expires_at`, `challenge_transcript`, `verification_results`, `artifact_key`, `consent_version`, `status`, `issued_at`, `expires_at`, `revoked_at`

**conversation_members**: `conversation_id` (key) → conversations, `user_id` (key) → users, `role`, `visible_from_seq`, `last_read_seq`, `last_delivered_seq`, `ai_consent`, `call_consent`, `muted`, `auto_translate_text`, `auto_translate_voice`, `joined_at`, `left_at`

**conversations**: `id` (key), `type`, `title`, `family_network_id` → family_networks, `direct_key`, `april_enabled`, `last_seq`, `last_message_at`, `created_by` → users, `created_at`

**event_rsvps**: `event_id` (key) → family_events, `user_id` (key) → users, `response`

**family_events**: `id` (key), `family_network_id` → family_networks, `created_by` → users, `title`, `description`, `kind`, `location`, `starts_at`, `all_day`, `created_at`

**family_invitations**: `id` (key), `family_network_id` → family_networks, `invited_by` → users, `person_id` → persons, `token_hash`, `contact`, `max_uses`, `uses`, `expires_at`, `revoked_at`, `created_at`

**family_memberships**: `id` (key), `family_network_id` → family_networks, `person_id` → persons, `user_id` → users, `role`, `status`, `joined_at`, `left_at`

**family_networks**: `id` (key), `name`, `description`, `created_by` → users, `chat_history_policy`, `created_at`

**family_requests**: `id` (key), `family_network_id` → family_networks, `requester_id` → users, `user_id` → users, `anchor_person_id` → persons, `relation`, `is_private`, `status`, `created_at`, `responded_at`

**friendships**: `id` (key), `requester_id` → users, `addressee_id` → users, `status`, `created_at`, `responded_at`

**media_assets**: `id` (key), `owner_id` → users, `object_key`, `thumb_key`, `kind`, `content_type`, `file_name`, `size_bytes`, `width`, `height`, `duration_ms`, `description`, `status`, `created_at`

**mediation_messages**: `id` (key), `session_id` → mediation_sessions, `author_id` → users, `body`, `created_at`

**mediation_sessions**: `id` (key), `initiator_id` → users, `partner_id` → users, `topic`, `status`, `turn_user_id` → users, `summary`, `created_at`, `ended_at`

**memories**: `id` (key), `owner_user_id` → users, `related_person_ids`, `family_network_id` → family_networks, `memory_type`, `content`, `structured_metadata`, `importance_score`, `extraction_confidence`, `event_date`, `event_time`, `follow_up_date`, `status`, `visibility_scope`, `consent_id` → consent_records, `calendar_answered`, `created_at`, `updated_at`, `expires_at`

**memory_sources**: `id` (key), `memory_id` → memories, `source_type`, `source_id`, `source_timestamp`, `excerpt`

**message_attachments**: `message_id` (key) → messages, `media_id` (key) → media_assets, `position`

**message_translations**: `id` (key), `message_id` → messages, `language`, `source_language`, `transcript`, `text`, `media_id` → media_assets, `voice`, `created_at`

**messages**: `id` (key), `conversation_id` → conversations, `seq`, `sender_id` → users, `kind`, `body`, `data`, `reply_to_id` → messages, `client_id`, `pinned_at`, `created_at`, `edited_at`, `deleted_at`

**notifications**: `id` (key), `user_id` → users, `kind`, `title`, `body`, `link`, `is_nudge`, `dedupe_key`, `read_at`, `snoozed_until`, `dismissed_at`, `created_at`

**otp_challenges**: `id` (key), `identifier`, `purpose`, `code_hash`, `attempts`, `expires_at`, `consumed_at`, `created_at`

**outbox_events**: `id` (key), `topic`, `payload`, `dedupe_key`, `status`, `attempts`, `last_error`, `available_at`, `created_at`

**person_preferences**: `user_id` (key) → users, `person_id` (key) → persons, `nudges`, `briefings`

**persons**: `id` (key), `user_id` → users, `display_name`, `gender`, `birth_date`, `is_deceased`, `created_by` → users, `created_at`

**poll_votes**: `message_id` (key) → messages, `user_id` (key) → users, `option`

**post_audiences**: `id` (key), `post_id` → posts, `family_network_id` → family_networks, `user_id` → users

**post_media**: `post_id` (key) → posts, `media_id` (key) → media_assets, `position`

**post_mentions**: `post_id` (key) → posts, `user_id` (key) → users

**posts**: `id` (key), `author_id` → users, `type`, `body`, `story_id` → stories, `created_at`, `edited_at`, `deleted_at`

**privacy_settings**: `user_id` (key) → users, `discoverable`, `findable`, `show_presence`, `read_receipts`, `ai_use_posts`, `emotion_adaptation`, `conflict_checkins`, `reminders_enabled`, `max_nudges_per_day`, `quiet_start`, `quiet_end`

**reactions**: `id` (key), `user_id` → users, `target_type`, `target_id`, `emoji`, `created_at`

**relationship_claims**: `id` (key), `family_network_id` → family_networks, `from_person_id` → persons, `to_person_id` → persons, `type`, `provenance`, `verification_status`, `visibility`, `created_by` → users, `verified_by` → users, `created_at`

**relationship_sync_events**: `id` (key), `entity_type`, `entity_id`, `action`, `synced_at`

**reminders**: `id` (key), `user_id` → users, `person_id` → persons, `text`, `due_at`, `repeat_days`, `status`, `created_at`

**reports**: `id` (key), `reporter_id` → users, `target_type`, `target_id`, `reason`, `status`, `created_at`

**saved_posts**: `user_id` (key) → users, `post_id` (key) → posts, `created_at`

**saved_stories**: `user_id` (key) → users, `story_id` (key) → stories, `created_at`

**search_documents**: `id` (key), `source_type`, `source_id`, `content`, `content_hash`, `source_timestamp`, `tsv`, `embedding`, `embedding_model`

**simulation_messages**: `id` (key), `session_id` → simulation_sessions, `role`, `body`, `created_at`

**simulation_sessions**: `id` (key), `user_id` → users, `person_id` → persons, `mode`, `scenario`, `reaction_style`, `personalized`, `consent_id` → consent_records, `guidance`, `ended_at`, `created_at`

**stories**: `id` (key), `family_network_id` → family_networks, `created_by` → users, `narrator_person_id` → persons, `title`, `category`, `language`, `original_text`, `text_origin`, `summary`, `translations`, `era_year`, `visibility`, `transcription_status`, `created_at`, `deleted_at`

**story_media**: `story_id` (key) → stories, `media_id` (key) → media_assets, `role`

**story_tags**: `story_id` (key) → stories, `person_id` (key) → persons

**transcript_segments**: `id` (key), `transcript_id` → call_transcripts, `speaker_id` → users, `recording_id` → call_recordings, `start_ms`, `end_ms`, `text`

**translation_requests**: `message_id` (key) → messages, `user_id` (key) → users, `created_at`

**user_blocks**: `blocker_id` (key) → users, `blocked_id` (key) → users, `created_at`

**user_devices**: `id` (key), `user_id` → users, `platform`, `push_token`, `session_id` → auth_sessions, `created_at`

**user_profiles**: `user_id` (key) → users, `display_name`, `username`, `bio`, `avatar_media_id` → media_assets, `preferred_language`, `communication_language`, `second_language`, `auto_translate_text`, `auto_translate_voice`, `languages_chosen`, `time_zone`, `onboarded`

**users**: `id` (key), `email`, `phone`, `password_hash`, `email_verified_at`, `phone_verified_at`, `birth_date`, `status`, `demo_id`, `created_at`

**voice_authorizations**: `id` (key), `voice_profile_id` → voice_profiles, `recipient_id` → users, `purpose`, `consent_id` → consent_records, `created_at`

**voice_profiles**: `id` (key), `owner_id` → users, `status`, `language`, `provider`, `provider_voice_encrypted`, `created_at`

**voice_samples**: `id` (key), `voice_profile_id` → voice_profiles, `media_id` → media_assets, `label`, `created_at`
