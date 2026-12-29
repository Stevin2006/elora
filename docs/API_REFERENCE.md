# API reference

Generated from the running code by `scripts/generate-docs.py`; don't edit by hand. Full request and response shapes are in `packages/shared-types/openapi.json`, and at `http://localhost:8000/docs` in development.

Send `Authorization: Bearer <access token>`. Errors are always `{"error": {"code", "message", "details"}}`. Something you may not see answers 404, not 403, so its existence isn't revealed.

The two WebSockets aren't part of OpenAPI. `/ws` carries live updates and `/ws/april-voice` carries speech. Both take the access token in the first frame, never in the address.

## April

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/april/status` | Status |  | `Status` |
| `GET` | `/api/v1/april/sessions` | Sessions |  | list of `SessionRow` |
| `GET` | `/api/v1/april/sessions/{session_id}` | Get Session |  | list of `AprilLine` |
| `DELETE` | `/api/v1/april/sessions/{session_id}` | Delete Session |  | `Ok` |
| `POST` | `/api/v1/april/ask` | Ask | `Ask` | `AprilLine` |
| `POST` | `/api/v1/april/ask/stream` | Server-sent events: `start` {session_id, route}, `delta` {text}, `done` AprilLine, or `error`. | `Ask` |  |
| `POST` | `/api/v1/april/speak` | April's own synthetic voice, reading one of her replies back. | `SpeakIn` |  |
| `GET` | `/api/v1/april/suggestion` | Who to call next, and one thing to ask about. Only ever shown to the caller. |  |  |
| `GET` | `/api/v1/april/circle` | The closest relatives, most recently talked to first. Only ever shown to the caller, and never as a score. |  | list of `Near` |
| `GET` | `/api/v1/april/briefing/{person_id}` | Get Briefing |  | `Briefing` |
| `POST` | `/api/v1/april/catch-up/{conversation_id}` | A private summary for one member, from the last two weeks of messages whose authors let April read them. |  | `CatchUp` |
| `POST` | `/api/v1/april/briefing/{person_id}/speak` | Speak Briefing |  |  |
| `GET` | `/api/v1/april/commitments` | Commitments |  | list of `Source` |

## Auth

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `POST` | `/api/v1/auth/register` | Register | `Register` | `CodeSent` |
| `POST` | `/api/v1/auth/code` | Always answers the same way, so it can't be used to test who has an account. | `CodeRequest` | `CodeSent` |
| `POST` | `/api/v1/auth/verify` | Verify | `CodeCheck` | `Tokens` |
| `POST` | `/api/v1/auth/login/code` | Login Code | `CodeCheck` | `Tokens` |
| `POST` | `/api/v1/auth/login` | Login | `Login` | `Tokens` |
| `POST` | `/api/v1/auth/recover` | Recover | `Recover` | `Tokens` |
| `GET` | `/api/v1/auth/demo` | Demo Offer |  | `DemoOffer` |
| `POST` | `/api/v1/auth/demo` | Makes a private copy of the invented family and signs the visitor in as Ananya. It is deleted a day later, or when |  | `Tokens` |
| `POST` | `/api/v1/auth/refresh` | Rotates on every use. Replaying a rotated token ends the session, since it may have been stolen. | `RefreshIn` | `Tokens` |
| `POST` | `/api/v1/auth/password` | Signs out every other device, in case the old password was known to someone. | `PasswordChange` | `Ok` |
| `POST` | `/api/v1/auth/logout` | Logout |  | `Ok` |
| `GET` | `/api/v1/auth/sessions` | Sessions |  | list of `elora__routers__auth__SessionView` |
| `DELETE` | `/api/v1/auth/sessions/{session_id}` | End Session |  | `Ok` |

## Calls

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `POST` | `/api/v1/calls` | Start Call | `CallIn` | `JoinInfo` |
| `GET` | `/api/v1/calls` | History |  | `CallPage` |
| `GET` | `/api/v1/calls/{call_id}` | Get Call |  | `CallView` |
| `POST` | `/api/v1/calls/{call_id}/join` | Join |  | `JoinInfo` |
| `POST` | `/api/v1/calls/{call_id}/decline` | Decline |  | `Ok` |
| `POST` | `/api/v1/calls/{call_id}/leave` | Leave |  | `Ok` |
| `POST` | `/api/v1/calls/{call_id}/recording` | Asks everyone. Nothing is captured until each person in the call has agreed for themselves. | `RecordingRequest` | `CallView` |
| `DELETE` | `/api/v1/calls/{call_id}/recording` | Anyone in the call may stop recording. What was already agreed and captured is kept. |  | `CallView` |
| `PUT` | `/api/v1/calls/{call_id}/consent` | Set Consent | `ConsentIn` | `CallView` |
| `POST` | `/api/v1/calls/{call_id}/tracks` | Each device uploads only its owner's microphone, so consent and speaker identity are exact. | `TrackIn` | `Ok` |
| `GET` | `/api/v1/calls/{call_id}/transcript` | Transcript |  | `TranscriptView` |

## Consents

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/consents` | List Consents |  | list of `ConsentView` |
| `POST` | `/api/v1/consents` | Grant | `GrantIn` | `Ok` |
| `POST` | `/api/v1/consents/{consent_id}/revoke` | Revoke Consent |  | `Ok` |

## Events

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/events` | List Events |  | list of `EventView` |
| `POST` | `/api/v1/events` | Create Event | `EventIn` | `EventView` |
| `GET` | `/api/v1/events/birthdays` | Birthdays |  | list of `Birthday` |
| `GET` | `/api/v1/events/suggestions` | Plans April put on this person's own calendar, from chats and calls she may use. Nobody else sees them: |  | list of `EventIdea` |
| `POST` | `/api/v1/events/suggestions/{memory_id}/answered` | Takes a plan off my own calendar, because it was wrong or is now a family event. |  | `Ok` |
| `GET` | `/api/v1/events/calendar.ics` | A file for any calendar app: one event, or everything coming up with birthdays. |  |  |
| `PUT` | `/api/v1/events/{event_id}/rsvp` | Rsvp | `Rsvp` | `Ok` |
| `DELETE` | `/api/v1/events/{event_id}` | Delete Event |  | `Ok` |

## Families

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/families/requests` | List Requests |  | `FamilyRequestsView` |
| `POST` | `/api/v1/families/requests/{request_id}/accept` | Accept |  | `Ok` |
| `POST` | `/api/v1/families/requests/{request_id}/decline` | They aren't told. |  | `Ok` |
| `DELETE` | `/api/v1/families/requests/{request_id}` | Take Back |  | `Ok` |
| `GET` | `/api/v1/families` | List Families |  | list of `FamilyView` |
| `POST` | `/api/v1/families` | Create | `FamilyIn` | `FamilyView` |
| `GET` | `/api/v1/families/{family_id}` | Get Family |  | `FamilyView` |
| `PATCH` | `/api/v1/families/{family_id}` | Update Family | `FamilyIn` | `FamilyView` |
| `GET` | `/api/v1/families/{family_id}/members` | Members |  | list of `elora__routers__families__MemberView` |
| `PUT` | `/api/v1/families/{family_id}/members/{person_id}/role` | Set Role | `RoleIn` | `Ok` |
| `DELETE` | `/api/v1/families/{family_id}/members/{person_id}` | Leave (your own profile) or remove someone (admins). |  | `Ok` |
| `PATCH` | `/api/v1/families/{family_id}/people/{person_id}` | Edit Person | `PersonPatch` | `PersonCard` |
| `POST` | `/api/v1/families/{family_id}/invitations` | Invite | `InviteIn` | `InviteOut` |
| `GET` | `/api/v1/families/{family_id}/invitations` | Invitations |  | list of `InviteRow` |
| `DELETE` | `/api/v1/families/{family_id}/invitations/{invitation_id}` | Revoke Invite |  | `Ok` |
| `POST` | `/api/v1/families/invitations/preview` | Preview | `TokenIn` | `InvitePreview` |
| `POST` | `/api/v1/families/invitations/accept` | Accept | `TokenIn` | `FamilyView` |

## Feed

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/feed` | Feed |  | `FeedPage` |
| `POST` | `/api/v1/posts` | Create Post | `PostIn` | `PostView` |
| `GET` | `/api/v1/posts/{post_id}` | Get Post |  | `PostView` |
| `PATCH` | `/api/v1/posts/{post_id}` | Edit Post | `PostEdit` | `PostView` |
| `DELETE` | `/api/v1/posts/{post_id}` | Delete Post |  | `Ok` |
| `POST` | `/api/v1/posts/{post_id}/translate` | Translate Post | `elora__routers__stories__TranslateIn` |  |
| `PUT` | `/api/v1/posts/{post_id}/reaction` | React | `ReactionIn` | `Ok` |
| `PUT` | `/api/v1/posts/{post_id}/saved` | Save |  | `Ok` |
| `GET` | `/api/v1/posts/{post_id}/comments` | Comments |  | list of `CommentView` |
| `POST` | `/api/v1/posts/{post_id}/comments` | Comment | `CommentIn` | `CommentView` |
| `DELETE` | `/api/v1/comments/{comment_id}` | Delete Comment |  | `Ok` |

## Friends

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/friends` | List Friends |  | `FriendsView` |
| `PUT` | `/api/v1/friends/{user_id}` | Sends a request, or accepts the one they already sent. |  | `FriendStateView` |
| `DELETE` | `/api/v1/friends/{user_id}` | Ends a friendship, or takes back a request. A declined request stays on record, so it can't be sent again at once. |  | `Ok` |
| `POST` | `/api/v1/friends/{user_id}/accept` | Accept |  | `FriendStateView` |
| `POST` | `/api/v1/friends/{user_id}/decline` | They aren't told. |  | `FriendStateView` |

## Media

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `POST` | `/api/v1/media/uploads` | Start Upload | `UploadIn` | `UploadOut` |
| `POST` | `/api/v1/media/{media_id}/complete` | Complete |  | `MediaView` |
| `GET` | `/api/v1/media/{media_id}` | Owner's view, for polling an upload. Others receive signed URLs inside posts, messages and stories. |  | `MediaView` |

## Memories

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/memories` | List Memories |  | list of `MemoryView` |
| `POST` | `/api/v1/memories` | Add Memory | `MemoryIn` | `MemoryView` |
| `PATCH` | `/api/v1/memories/{memory_id}` | Edit | `MemoryPatch` | `MemoryView` |
| `DELETE` | `/api/v1/memories/{memory_id}` | Remove |  | `Ok` |
| `POST` | `/api/v1/memories/extract` | Ask April to note follow-ups from a chat, using only messages from people who allow it. | `ExtractIn` | `Ok` |

## Messages

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/conversations` | List Conversations |  | list of `ConversationView` |
| `POST` | `/api/v1/conversations/direct` | Open Direct | `DirectIn` | `ConversationView` |
| `POST` | `/api/v1/conversations/groups` | Create Group | `GroupIn` | `ConversationView` |
| `GET` | `/api/v1/conversations/{conversation_id}` | Get Conversation |  | `ConversationView` |
| `PATCH` | `/api/v1/conversations/{conversation_id}/settings` | Settings | `SettingsIn` | `ConversationView` |
| `POST` | `/api/v1/conversations/{conversation_id}/members` | Add Members | `MembersIn` | `Ok` |
| `DELETE` | `/api/v1/conversations/{conversation_id}/members/{user_id}` | Remove Member |  | `Ok` |
| `GET` | `/api/v1/conversations/{conversation_id}/messages` | Messages |  | `MessagePage` |
| `POST` | `/api/v1/conversations/{conversation_id}/messages` | Send | `MessageIn` | `MessageView` |
| `GET` | `/api/v1/conversations/{conversation_id}/search` | Search |  | list of `MessageView` |
| `GET` | `/api/v1/conversations/{conversation_id}/pinned` | Pinned |  | list of `MessageView` |
| `GET` | `/api/v1/conversations/{conversation_id}/media` | Shared Media |  | list of `MediaView` |
| `POST` | `/api/v1/conversations/{conversation_id}/read` | Mark Read |  | `Ok` |
| `PATCH` | `/api/v1/messages/{message_id}` | Edit | `EditIn` | `MessageView` |
| `DELETE` | `/api/v1/messages/{message_id}` | Delete Message |  | `Ok` |
| `POST` | `/api/v1/messages/{message_id}/translate` | Translates one message for the person asking, whether or not they have messages translated by themselves. |  | `MessageView` |
| `PUT` | `/api/v1/messages/{message_id}/reaction` | React | `ReactionIn` | `Ok` |
| `PUT` | `/api/v1/messages/{message_id}/pinned` | Pin |  | `Ok` |
| `PUT` | `/api/v1/messages/{message_id}/vote` | Vote | `VoteIn` | `Ok` |

## Notifications

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/notifications` | List Notifications |  | `NotificationList` |
| `POST` | `/api/v1/notifications/read` | Mark Read |  | `Ok` |
| `POST` | `/api/v1/notifications/{notification_id}/dismiss` | Dismiss |  | `Ok` |
| `POST` | `/api/v1/notifications/{notification_id}/snooze` | Snooze |  | `Ok` |
| `GET` | `/api/v1/reminders` | Reminders |  | list of `ReminderView` |
| `POST` | `/api/v1/reminders` | Add Reminder | `ReminderIn` | `ReminderView` |
| `PUT` | `/api/v1/reminders/{reminder_id}` | Change Reminder | `ReminderIn` | `ReminderView` |
| `PUT` | `/api/v1/reminders/{reminder_id}/status` | Set Reminder |  | `Ok` |
| `GET` | `/api/v1/people/{person_id}/preferences` | Get Preference |  | `PreferenceIn` |
| `PUT` | `/api/v1/people/{person_id}/preferences` | Set Preference | `PreferenceIn` | `Ok` |

## Reconnect

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/mediation/signals` | Signals |  | list of `SignalView` |
| `POST` | `/api/v1/mediation/signals/{signal_id}/dismiss` | Dismiss |  | `Ok` |
| `POST` | `/api/v1/mediation/check-in` | A private conversation about a disagreement. Never shared with the other person. | `CheckIn` | `CheckInReply` |
| `POST` | `/api/v1/mediation/apology` | A draft in the user's own name, from their own words. It is only sent if they send it. | `ApologyIn` | `Proposal` |
| `GET` | `/api/v1/mediation/sessions` | List Sessions |  | list of `MediationView` |
| `POST` | `/api/v1/mediation/sessions` | Invite | `elora__routers__mediation__SessionIn` | `MediationView` |
| `GET` | `/api/v1/mediation/sessions/{session_id}` | Get Session |  | `MediationView` |
| `POST` | `/api/v1/mediation/sessions/{session_id}/respond` | Respond |  | `MediationView` |
| `POST` | `/api/v1/mediation/sessions/{session_id}/statements` | Turn-taking. April replies after both have spoken, using only what was written here. | `Statement` | `MediationView` |
| `POST` | `/api/v1/mediation/sessions/{session_id}/end` | Either person can end it at any time, for any reason. |  | `MediationView` |

## Rehearsal

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/simulations` | List Sessions |  | list of `elora__routers__simulations__SessionView` |
| `POST` | `/api/v1/simulations` | Create | `elora__routers__simulations__SessionIn` | `elora__routers__simulations__SessionView` |
| `GET` | `/api/v1/simulations/{session_id}` | Get Session |  | `elora__routers__simulations__SessionView` |
| `DELETE` | `/api/v1/simulations/{session_id}` | Delete Session |  | `Ok` |
| `POST` | `/api/v1/simulations/{session_id}/messages` | Say | `LineIn` | `LineView` |
| `POST` | `/api/v1/simulations/{session_id}/reactions` | Four different ways a conversation might go. No likelihoods: there is no data to support any. | `LineIn` | `Reactions` |
| `POST` | `/api/v1/simulations/{session_id}/messages/{message_id}/audio` | Audio |  |  |
| `POST` | `/api/v1/simulations/{session_id}/finish` | Finish |  | `elora__routers__simulations__SessionView` |

## Relationships

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/relationships/tree` | The graph of everyone in my networks, or one of them, with generations relative to me. |  | `TreeView` |
| `GET` | `/api/v1/relationships/search` | Relatives by name, including people outside my networks who opted in *and* have an authorised path to me. |  | list of `Discovery` |
| `GET` | `/api/v1/relationships/with/{person_id}` | One person's page: how we're related, whether we're friends, and which friends we share. |  | `Profile` |
| `POST` | `/api/v1/relationships` | Adds someone new, links two people in this family, or asks a relative from another of my families to join. | `AddRelative` | `Added` |
| `POST` | `/api/v1/relationships/{claim_id}/verify` | Only the two people described may confirm or dispute it; an admin may act for profiles without an account. |  | `Ok` |
| `DELETE` | `/api/v1/relationships/{claim_id}` | Remove |  | `Ok` |

## Search

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/search` | Search |  | list of `Hit` |

## Simulations

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/rehearsal-voice/{person_id}` | Voice State |  | `VoiceState` |
| `POST` | `/api/v1/rehearsal-voice/{person_id}` | Puts the question into my chat with them. It says nothing about what the rehearsal is about. |  | `VoiceState` |
| `POST` | `/api/v1/rehearsal-voice/{consent_id}/phrase` | The sentence that is the permission. A new one each time, so an earlier recording can't be used. |  | `PhraseOut` |
| `POST` | `/api/v1/rehearsal-voice/{consent_id}/accept` | Accept | `AcceptIn` | `Ok` |
| `POST` | `/api/v1/rehearsal-voice/{consent_id}/decline` | Decline |  | `Ok` |
| `POST` | `/api/v1/rehearsal-voice/{consent_id}/stop` | Taking it back. Works at once, and a job deletes the recording. |  | `Ok` |

## Stories

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/stories/questions` | Interview prompts to ask a grandparent. |  | list of  |
| `GET` | `/api/v1/stories` | List Stories |  | list of `StoryView` |
| `POST` | `/api/v1/stories` | Create Story | `StoryIn` | `StoryView` |
| `GET` | `/api/v1/stories/{story_id}` | Get Story |  | `StoryView` |
| `PATCH` | `/api/v1/stories/{story_id}` | Edit Story | `StoryPatch` | `StoryView` |
| `DELETE` | `/api/v1/stories/{story_id}` | Delete Story |  | `Ok` |
| `PUT` | `/api/v1/stories/{story_id}/saved` | Save Story |  | `Ok` |
| `POST` | `/api/v1/stories/{story_id}/translate` | Translate | `elora__routers__stories__TranslateIn` | `StoryView` |

## System

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/health` | Health |  |  |

## Users

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/users/me` | Get Me |  | `MeView` |
| `PATCH` | `/api/v1/users/me` | Patch Me | `ProfilePatch` | `MeView` |
| `PUT` | `/api/v1/users/me/translate-messages` | My answer when a chat asks whether what I write may be translated. It covers all my chats, and a no is remembered. | `elora__routers__users__TranslateIn` | `Ok` |
| `GET` | `/api/v1/users/me/languages` | Get Languages |  | `LanguagesView` |
| `PUT` | `/api/v1/users/me/languages` | Languages, and what may be done with this person's own messages so that relatives can follow them. | `LanguagesIn` | `LanguagesView` |
| `GET` | `/api/v1/users/{user_id}` | Get User |  | `UserCard` |
| `GET` | `/api/v1/privacy` | Get Privacy |  | `PrivacyView` |
| `PUT` | `/api/v1/privacy` | Put Privacy | `PrivacyIn` | `PrivacyView` |
| `GET` | `/api/v1/privacy/blocks` | Blocks |  | list of `UserCard` |
| `PUT` | `/api/v1/privacy/blocks/{user_id}` | Block |  | `Ok` |
| `DELETE` | `/api/v1/privacy/blocks/{user_id}` | Unblock |  | `Ok` |
| `POST` | `/api/v1/reports` | Report | `ReportIn` | `Ok` |
| `POST` | `/api/v1/users/me/devices` | Register Device | `DeviceIn` | `Ok` |
| `GET` | `/api/v1/privacy/export` | Everything the person authored or that Elora derived about them. Excludes other people's content. |  |  |
| `POST` | `/api/v1/users/me/delete` | Delete Account | `DeleteAccount` | `Ok` |
| `POST` | `/api/v1/users/me/translation-voice/phrase` | The sentence to read aloud. Nothing is switched on until a recording of it is accepted. |  | `PhraseOut` |
| `POST` | `/api/v1/users/me/translation-voice` | Switches it on, and with it the translation of what I write and say, which it can't work without. | `AcceptIn` | `Ok` |
| `DELETE` | `/api/v1/users/me/translation-voice` | Works at once. A job deletes the recording and everything spoken with it. |  | `Ok` |

## Voice

| Method | Path | What it does | Body | Returns |
|---|---|---|---|---|
| `GET` | `/api/v1/voice-profiles/me` | My Voice |  | `VoiceProfileView` |
| `GET` | `/api/v1/voice-profiles/shared-with-me` | Shared With Me |  | list of `SharedVoice` |
| `POST` | `/api/v1/voice-profiles/me/samples` | Add Sample | `SampleIn` | `Ok` |
| `DELETE` | `/api/v1/voice-profiles/me/samples/{sample_id}` | Delete Sample |  | `Ok` |
| `POST` | `/api/v1/voice-profiles/me/consents/challenge` | Challenge | `ChallengeIn` | `ChallengeOut` |
| `POST` | `/api/v1/voice-profiles/me/consents/{consent_id}/verify` | Verify | `VerifyIn` | `VerifyOut` |
| `POST` | `/api/v1/voice-profiles/me/revoke` | Stops all synthesis immediately and deletes the provider's copy. |  | `Ok` |
| `POST` | `/api/v1/voice-profiles/stories/{story_id}/speak` | An AI voice reading a story its owner really told. Never presented as an original recording. |  |  |
