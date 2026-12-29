# Privacy model

This was designed with India's Digital Personal Data Protection Act in mind. It has **not** had legal review, and nothing here claims compliance.

## Separate permissions

| You decide | Default |
|---|---|
| Relatives outside your families can find you | Off |
| People who aren't relatives can find you, by your exact username | On. Under 18 it's off and can't be switched on |
| Someone may call or write to you from outside your families | Only after one asks to be friends and the other accepts |
| Being added to another family by a relative who already shares one with you | Only after you accept. Until then neither side sees anything new, and a refusal isn't announced |
| April may use your posts | On |
| April may read your messages in a chat | Off, per chat |
| Sarvam may translate what you write and say in chats | Off. Asked once, in a chat with someone who uses another language |
| Your translated voice messages may use an AI copy of your voice (18 and over) | Off. Switched on by reading a sentence aloud, which also allows translation |
| Check-ins about friction | Off |
| Adapting to your mood in April Voice | Off |
| Your side of calls in a chat is written down for April | Off, per chat |
| Recording everyone, health memory | Asked separately on each call |
| Someone rehearsing with a copy of your voice (18 and over) | Off, asked per person in your chat |
| Voice archive, voice cloning, practice in your style | Off, per person where someone else benefits |

No permission implies another. Each is read from the database when it's needed, so withdrawing works immediately.

## Calls April writes down

Each person can switch this on for a chat. From then on their own side of its calls becomes text and April notes plans and promises from it. Their device sends only their microphone, so the other person's side isn't captured unless they switched it on too. On loudspeaker a microphone can still pick up some of the other voice.

Everyone in the call sees whose side is written down, and can read that text afterwards. "Not this call" stops it and deletes what was kept from that call. Recording everyone at once still needs everyone's yes.

## Your own calendar

When April may read a chat or call and finds a plan, she puts it on your own calendar. Only you see it. It reaches the family calendar only if you share it, because a plan made in a private chat may be meant for two people.

## Friends

A friend can call and write. They don't see your family's posts, tree or birthday, and April prepares nothing about them. Your page shows them your name, photo, what you wrote about yourself and the friends you share. If the tree links you, it also shows how, as long as everyone in between agreed to be found; a friend's own acceptance is enough for themselves. Blocking someone ends the friendship. Usernames can be tried one by one by someone signed in, at most 90 searches a minute, so a person who never wants to be found should switch it off.

## What withdrawing or deleting removes

| Action | Removed |
|---|---|
| Turn April off in a chat | Your messages leave her index |
| Stop translating your messages | Every translation of them, with its audio, and the recording of your voice for translations |
| Stop using your voice for translations | The recording it was copied from, and audio made in your voice. A stock voice replaces it |
| Withdraw recording | Your audio and transcript lines, and everyone's memories from that call |
| Stop sharing your voice for rehearsal | The recording it was copied from |
| Withdraw transcription | Your transcript lines and those memories |
| Delete a post, message or story | Its index entry, and memories that rested only on it |
| Withdraw voice cloning | Grants, the encrypted consent recording and the provider's copy |
| Delete your account | Posts, messages, stories, media, recordings and memories. Your place in the tree stays as "Former member" with no birth date, so others remain connected |

Backups you make yourself aren't covered; set a retention period for them.

## Your data

Settings has an export of your data and account deletion. April's memories can each be read, corrected or deleted, with the words they came from.

## Outside services

| Service | Receives | When |
|---|---|---|
| Sarvam AI | Questions, allowed evidence, audio to transcribe, text to speak | Only with a key set |
| Google (Firebase) | Sender's name and "Sent you a message", who is calling, reminder text | Only with Firebase set up, for phones that allowed notifications, until they sign out |
| Your mail server | Sign-in codes | With SMTP set up |

## Children

An account needs a birth date and a minimum age of 13. The date isn't checked. People under 18 can't enrol a voice or be imitated in practice, and can't be found by strangers. They can still send a friend request themselves. Verifiable parental consent, which Indian law expects, is **not implemented** and is needed before children use Elora.

## Before launch

Legal review, a privacy notice in all four languages, a named contact for complaints, a breach process, parental consent, and a data agreement with Sarvam.
