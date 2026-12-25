# Demo and pitch

The families are invented. Say so at the start.

## Pitch, one minute

> I always mean to call my grandmother. Then I don't know what to say, or it's late, or the last call with Appa ended badly.
>
> Elora is a private place for one family. It hangs your relatives on a garland and says: call Thatha, his birthday is in twelve days. Before the call, April reminds you of what matters: Paatti's knee check-up, the photos you promised.
>
> April runs on Sarvam, so she can listen, read and speak in Indian languages. She answers only from what each person allowed, and shows where every fact came from. When a chat with your father turns tense, she tells only you, and you can practise what to say before you say it.
>
> She can't send a message, place a call, or pretend to be someone you love. The point is the real call.

## Before you start

```bash
scripts/dev.sh python database/seeds/demo.py --reset
```

This clears only the demo family. It needs the Sarvam key on, because April notices the tense chat herself, and it uses some credits.

Open two browser windows, one of them private. Sign in as **Ananya** in the first and **Kamala** in the second; the password is in `database/seeds/demo_accounts.json`. Allow the microphone in both and wear headphones. Rehearse once.

## The story, about five minutes

| | Do, as Ananya | Say |
|---|---|---|
| 1 | Home. Tap a few people on the garland | "Ananya works in Bengaluru. Her family is in Srirangam, Chennai and Thrissur. Today April suggests Thatha." |
| 2 | Family, then the tree | "Three generations, two sides. The relationships are worked out, not guessed." |
| 3 | April: *What did Paatti say about her knee?* Open a source | "One answer from a call and a chat. If I couldn't read it, April couldn't either." |
| 4 | April: *பாட்டி எழுதிய வத்தக் குழம்பு எப்படி செய்வது?* | "Her grandmother's recipe, asked and answered in Tamil." |
| 5 | Chats, Kamala, the phone button. Pause on **Before you call** | "Not a script. Three real things to ask about." |
| 6 | Voice call. Answer as Kamala, whose app is in Tamil | "This is what Elora is for." |
| 7 | Record, agree on one side only, then on the other | "Nothing is recorded until everyone agrees." |
| 8 | Hang up. Chats, Suresh | "Last night went badly. Only Ananya sees this note. Her father isn't told." |
| 9 | **Rehearse**. Topic: *I'm leaving my job.* Say one line | "Practice, labelled on every line. It isn't her father, and it never reaches him." |
| 10 | Go back to the chat with Suresh | "She closes the practice, and calls him." |

Short on time: 1, 3, 5, 6, 8, 9. If the internet fails, 1, 2, 5, 6 and 7 still work on one computer.

## Likely questions

- **Can it copy my grandmother's voice?** No. The consent steps are built, but nothing reliable checks who is speaking, so it's off.
- **Does April read everything?** No. Each person decides for each chat, and it's off to begin with.
- **Is it end-to-end encrypted?** No, because April reads what people allow her to on the server.
- **What stops April being tricked into telling secrets?** She never receives them. The rule is in the database query, not in her instructions.
- **What if someone is unsafe at home?** April stops suggesting contact and shows helplines. Her phrase list is English so far.
- **What isn't finished?** [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
