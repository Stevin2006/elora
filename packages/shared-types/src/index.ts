import type { components, paths } from "./openapi";

export type { components, paths };
type S = components["schemas"];

export type Me = S["MeView"];
export type UserCard = S["UserCard"];
export type PersonCard = S["PersonCard"];
export type Kin = S["Kin"];
export type TreeNode = S["TreeNode"];
export type Tree = S["TreeView"];
export type Edge = S["EdgeView"];
export type Relationship = S["RelationshipView"];
export type Discovery = S["Discovery"];
export type Profile = S["Profile"];
export type Friends = S["FriendsView"];
export type FriendCard = S["FriendCard"];
export type FriendState = Discovery["friendship"];
export type Relation = S["AddRelative"]["relation"];
export type Family = S["FamilyView"];
export type FamilyRequest = S["FamilyRequestView"];
export type JoinSuggestion = S["JoinSuggestion"];
export type FamilyMember = S["elora__routers__families__MemberView"];
export type InvitePreview = S["InvitePreview"];
export type Media = S["MediaView"];
export type Post = S["PostView"];
export type PostType = NonNullable<S["PostIn"]["type"]>;
export type Audience = S["Audience"];
export type Comment = S["CommentView"];
export type Conversation = S["ConversationView"];
export type Message = S["MessageView"];
export type Call = S["CallView"];
export type JoinInfo = S["JoinInfo"];
export type CallScope = S["ConsentIn"]["scopes"][number];
export type Transcript = S["TranscriptView"];
export type AprilLine = S["AprilLine"];
export type Source = S["Source"];
export type Proposal = S["Proposal"];
export type Briefing = S["Briefing"];
export type Memory = S["MemoryView"];
export type MemoryType = NonNullable<S["MemoryIn"]["memory_type"]>;
export type Story = S["StoryView"];
export type StoryCategory = NonNullable<S["StoryIn"]["category"]>;
export type Rehearsal = S["elora__routers__simulations__SessionView"];
export type ReactionStyle = Rehearsal["reaction_style"] & NonNullable<S["LineIn"]["reaction_style"]>;
export type Mediation = S["MediationView"];
export type FamilyEvent = S["EventView"];
export type EventKind = NonNullable<S["EventIn"]["kind"]>;
export type Notification = S["NotificationView"];
export type Reminder = S["ReminderView"];
export type Privacy = S["PrivacyView"];
export type Consent = S["ConsentView"];
export type VoiceProfile = S["VoiceProfileView"];
export type Tokens = S["Tokens"];
export type Language = Me["preferred_language"];
export type SpokenLanguage = Me["communication_language"];
export type Languages = S["LanguagesView"];
export type Gender = NonNullable<S["NewPerson"]["gender"]>;
export type Emoji = NonNullable<S["ReactionIn"]["emoji"]>;

/** Frames sent by `/ws`. Each carries ids only; clients fetch the content through the authorised API. */
export type LiveEvent =
  | { type: "ready"; data: { heartbeat_seconds: number } }
  | { type: "message.new"; data: { conversation_id: string; message_id: string; seq: number; sender_id: string | null; client_id: string | null } }
  | { type: "message.changed"; data: { conversation_id: string; message_id: string } }
  | { type: "receipt" | "conversations.changed"; data: { conversation_id?: string; family_id?: string } }
  | { type: "friends.changed"; data: Record<string, never> }
  | { type: "typing"; data: { conversation_id: string; user_id: string } }
  | { type: "call.incoming" | "call.changed"; data: { call_id: string; status?: string } }
  | { type: "feed.changed" | "post.changed"; data: { post_id: string } }
  | { type: "family.changed"; data: { family_id: string } }
  | { type: "media.ready"; data: { media_id: string } }
  | { type: "story.ready"; data: { story_id: string } }
  | { type: "mediation.changed"; data: { session_id: string } }
  | { type: "notification.new"; data: { id: string; title: string; body: string; link: string } }
  | { type: "session.ended" | "pong" | "error"; data: Record<string, unknown> };
