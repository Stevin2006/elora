import { act, fireEvent, screen } from "@testing-library/react-native";
import { renderRouter } from "expo-router/testing-library";
import accounts from "../../../database/seeds/demo_accounts.json";
import { api, ok, queries } from "@/lib/data";
import { signIn, signOut } from "@/lib/session";
import { closeProblem, problem } from "@/lib/problem";

type Find = RegExp | string;
const ids: Record<string, string> = {};
let errors: string[] = [];
beforeAll(async () => {
  await signIn("login", { identifier: "ananya@example.com", password: accounts.password });
  const [chats, families, feed, stories, calls, tree] = await Promise.all([ok(api.GET("/api/v1/conversations")), ok(api.GET("/api/v1/families")), ok(api.GET("/api/v1/feed")), ok(api.GET("/api/v1/stories")), ok(api.GET("/api/v1/calls")), ok(api.GET("/api/v1/relationships/tree"))]);
  Object.assign(ids, { chat: chats.find((c) => c.type === "FAMILY")!.id, direct: chats.find((c) => c.type === "DIRECT")!.id, kamala: chats.find((c) => c.type === "DIRECT" && c.title === "Kamala Raghavan")!.id, family: families[0]!.id, post: feed.items[0]!.id, story: stories[0]!.id, call: calls.items.find((c) => c.has_transcript)!.id, person: tree.nodes.find((n) => n.user_id && n.id !== tree.root_person_id)!.id });
});
beforeEach(() => { errors = []; jest.spyOn(console, "error").mockImplementation((...a) => { errors.push(a.map(String).join(" ").slice(0, 400)); }); });
afterEach(() => { queries.clear(); jest.restoreAllMocks(); });
const open = async (path: string) => { await renderRouter("./app", { initialUrl: path.replace(/:(\w+)/g, (_, k) => ids[k]!) }); };
// expo-router's test kit fakes the clock, but the API answers in real time, so wait for real and move the fake clock along.
const later = globalThis.setTimeout;
async function until<R>(look: () => R | Promise<R>): Promise<R> {
  for (let i = 0; ; i++) {
    try { return await look(); } catch (e) { if (i >= 160) throw e; }
    await act(async () => { await new Promise((r) => later(r, 50)); jest.advanceTimersByTime(50); });
  }
}
const see = (text: Find) => until(() => expect(screen.getAllByText(text).length).toBeGreaterThan(0));

const SCREENS: [string, Find][] = [
  ["/", /Good (morning|afternoon|evening), Ananya/], ["/roots", "Kamala Raghavan"], ["/april", "What would you like to remember?"], ["/messages", "Chats"], ["/profile", "Your posts"], ["/friends", "Farah Siddiqui"],
  ["/messages/:chat", /people/], ["/messages/:direct", /./], ["/posts/:post", "Comments"], ["/people/:person", "How you're related"], ["/families", "Families"], ["/families/:family", "Invite"], ["/calls", "Calls"], ["/calls/:call", "What was said"],
  ["/heritage", "Stories"], ["/heritage/new", "Save story"], ["/heritage/:story", /Told by/], ["/events", "Calendar"], ["/notifications", "Alerts"], ["/april/reminders", "Reminders"], ["/search?q=kamala", "People"], ["/memories", "What April remembers"], ["/settings", "Where you're signed in"],
  ["/echo", "Your voice archive"], ["/rehearse", "Start rehearsing"], ["/reconnect", "Talk it through with April"], ["/april/voice", "Talk with April"], ["/join", "Open invitation"], ["/invitations", "I have an invitation"],
];
test.each(SCREENS)("%s opens", async (path, text) => {
  await open(path); await see(text);
  expect(errors).toEqual([]);
});
test("the garland shows a relative's news and offers to call them", async () => {
  await open("/");
  await act(async () => { fireEvent.press(await until(() => screen.getAllByLabelText(/^Kamala Raghavan, .*\. (Talked|You haven't)/)[0]!)); });
  await see("Call Kamala"); await see(/April picked this/);
  await act(async () => { fireEvent.press(screen.getByLabelText("Call Kamala")); });
  await see(/Voice call|Voice/);
});
test("a message typed in a chat is sent and shown", async () => {
  await open("/messages/:direct");
  const text = `Android test ${Date.now()}`, box = await until(() => screen.getByLabelText("Write a message"));
  await act(async () => { fireEvent.changeText(box, text); });
  await act(async () => { fireEvent.press(screen.getByLabelText("Send")); });
  await until(async () => { const page = await ok(api.GET("/api/v1/conversations/{conversation_id}/messages", { params: { path: { conversation_id: ids.direct! }, query: { limit: 5 } } })); expect(page.items.some((m) => m.body === text)).toBe(true); });
  await see(text);
});
test("a translated message can be switched back to the original", async () => {
  await open("/messages/:kamala"); await see("Have you eaten?"); await see(/Translated from தமிழ்/);
  await act(async () => { fireEvent.press(screen.getAllByText("Show original").at(-1)!); });
  await see("சாப்பிட்டாயா?");
});
test("with automatic translation off, one message is translated from its three dots", async () => {
  const now = await ok(api.GET("/api/v1/users/me/languages")), auto = (on: boolean) => ok(api.PUT("/api/v1/users/me/languages", { body: { ...now, auto_translate_text: on } }));
  await auto(false);
  try {
    await open("/messages/:kamala"); await see("சாப்பிட்டாயா?"); expect(screen.queryByText("Have you eaten?")).toBeNull();
    const page = await ok(api.GET("/api/v1/conversations/{conversation_id}/messages", { params: { path: { conversation_id: ids.kamala! }, query: { limit: 40 } } })), at = page.items.slice().sort((x, y) => y.seq - x.seq).filter((m) => !m.deleted && !["SYSTEM", "CALL"].includes(m.kind)).findIndex((m) => m.body === "சாப்பிட்டாயா?");
    await act(async () => { fireEvent.press(screen.getAllByLabelText("Message options")[at]!); });
    await act(async () => { fireEvent.press(await until(() => screen.getByText("Translate"))); });
    await see("Have you eaten?");
  } finally { await auto(true); }
});
test("a chat has its own switches for automatic translation", async () => {
  const at = { params: { path: { conversation_id: ids.kamala! } } };
  try {
    await open("/messages/:kamala"); await see("Have you eaten?");
    await act(async () => { fireEvent.press(screen.getAllByLabelText(/Chat details/)[0]!); });
    await see("Translate voice messages automatically");
    await act(async () => { fireEvent.press(screen.getByLabelText("Translate chat messages automatically")); });
    await until(() => expect(screen.queryByText("Have you eaten?")).toBeNull());
    expect((await ok(api.GET("/api/v1/conversations/{conversation_id}", at))).my_auto_translate_text).toBe(false);
  } finally { await ok(api.PATCH("/api/v1/conversations/{conversation_id}/settings", { ...at, body: { auto_translate_text: true } })); }
});
test("a chat has a switch that lets the other person practise with how I write", async () => {
  const at = { params: { path: { conversation_id: ids.kamala! } } }, was = await ok(api.GET("/api/v1/conversations/{conversation_id}", at));
  try {
    await ok(api.PATCH("/api/v1/conversations/{conversation_id}/settings", { ...at, body: { ai_consent: true, style_shared: false } }));
    await open("/messages/:kamala"); await act(async () => { fireEvent.press((await until(() => screen.getAllByLabelText(/Chat details/)))[0]!); });
    await act(async () => { fireEvent.press(await until(() => screen.getByLabelText("Let Kamala practise with how I write"))); });
    await until(async () => expect((await ok(api.GET("/api/v1/conversations/{conversation_id}", at))).my_style_shared).toBe(true));
  } finally { await ok(api.PATCH("/api/v1/conversations/{conversation_id}/settings", { ...at, body: { ai_consent: was.my_ai_consent, style_shared: false } })); }
});
test("the sentence that shares a voice is in the language used with April, and can be changed", async () => {
  const get = api.GET.bind(api) as (...a: unknown[]) => Promise<{ data?: unknown }>, post = api.POST.bind(api) as (...a: unknown[]) => Promise<unknown>, asked: string[] = [];
  jest.spyOn(api, "GET").mockImplementation((async (path: string, ...rest: unknown[]) => {
    const res = await get(path, ...rest);
    if (path === "/api/v1/users/me") return { ...res, data: { ...(res.data as object), preferred_language: "en-IN", communication_language: "ta-IN" } };
    if (path !== "/api/v1/conversations/{conversation_id}/messages") return res;
    const page = res.data as { items: { seq: number; mine: boolean }[] }, top = Math.max(...page.items.map((m) => m.seq));
    return { ...res, data: { ...page, items: page.items.map((m) => (m.seq === top ? { ...m, kind: "REHEARSAL", mine: false, data: { consent_id: "22222222-2222-4222-8222-222222222222", status: "PENDING", expires_at: "2027-03-25T10:00:00Z" } } : m)) } };
  }) as never);
  jest.spyOn(api, "POST").mockImplementation((async (path: string, o: { body?: { language: string } }) => {
    if (!path.endsWith("/phrase")) return post(path, o);
    asked.push(o.body!.language); return { data: { language: o.body!.language, text: `Sentence in ${o.body!.language}`, expires_at: new Date().toISOString() }, response: new Response() };
  }) as never);
  await open("/messages/:kamala");
  await act(async () => { fireEvent.press(await until(() => screen.getByText("See what this means"))); });
  await until(() => screen.getByLabelText("Language to read in: தமிழ்")); await see(/90 நாள்ல இது முடிஞ்சிடும்/);
  await act(async () => { fireEvent.press(screen.getByText("Continue to the sentence")); }); await see("Sentence in ta-IN");
  await act(async () => { fireEvent.press(screen.getByLabelText("Language to read in: தமிழ்")); });
  await act(async () => { fireEvent.press(await until(() => screen.getByText("తెలుగు"))); }); await see("Sentence in te-IN");
  expect(asked).toEqual(["ta-IN", "te-IN"]);
});
test("switching my voice on for translations asks me to read a sentence first", async () => {
  const get = api.GET.bind(api) as (...a: unknown[]) => Promise<{ data?: unknown }>, post = api.POST.bind(api) as (...a: unknown[]) => Promise<unknown>;
  jest.spyOn(api, "GET").mockImplementation((async (path: string, ...rest: unknown[]) => {
    const res = await get(path, ...rest);
    return path === "/api/v1/users/me/languages" ? { ...res, data: { ...(res.data as object), available: true, voice_available: true, translate_voice: false } } : res;
  }) as never);
  jest.spyOn(api, "POST").mockImplementation((async (path: string, o: { body?: { language: string } }) =>
    path.endsWith("/translation-voice/phrase") ? { data: { language: o.body!.language, text: `Read in ${o.body!.language}`, expires_at: new Date().toISOString() }, response: new Response() } : post(path, o)) as never);
  await open("/settings"); await act(async () => { fireEvent.press(await until(() => screen.getByLabelText("Speak translations in my voice"))); });
  expect(screen.queryByText("Translate my messages")).toBeNull(); await see(/also lets Sarvam AI translate/);
  await act(async () => { fireEvent.press(screen.getByText("Continue to the sentence")); }); await see(/^Read in /); await see("Use my voice");
});
test("a chat asks once whether my words may be translated", async () => {
  const get = api.GET.bind(api) as (...a: unknown[]) => Promise<{ data?: unknown }>, said: unknown[] = [];
  jest.spyOn(api, "GET").mockImplementation((async (path: string, ...rest: unknown[]) => {
    const res = await get(path, ...rest);
    return path === "/api/v1/conversations/{conversation_id}" ? { ...res, data: { ...(res.data as object), ask_translation: !said.length } } : res;
  }) as never);
  const put = api.PUT.bind(api) as (...a: unknown[]) => Promise<unknown>;
  jest.spyOn(api, "PUT").mockImplementation((async (path: string, o: { body?: unknown }) => { if (path !== "/api/v1/users/me/translate-messages") return put(path, o); said.push(o.body); return { data: { ok: true }, response: new Response() }; }) as never);
  await open("/messages/:kamala"); await see(/May Elora translate what you write and say/);
  await act(async () => { fireEvent.press(screen.getByText("Yes, translate")); });
  await until(() => expect(screen.queryByText(/May Elora translate what you write and say/)).toBeNull()); expect(said).toEqual([{ allow: true }]);
});
test("a friend request can be accepted and the friendship ended", async () => {
  await open("/friends"); await see("Joel D'Souza");
  await act(async () => { fireEvent.press(screen.getByText("Accept")); });
  await until(() => expect(screen.queryByText("Accept")).toBeNull()); await see("Joel D'Souza");
  const joel = (await ok(api.GET("/api/v1/friends"))).friends.find((f) => f.user.name === "Joel D'Souza")!; expect(joel).toBeTruthy();
  await open(`/people/${joel.user.person_id}`); await see("Your friend"); await see("Message"); await see("@joel.dsouza");
  await ok(api.DELETE("/api/v1/friends/{user_id}", { params: { path: { user_id: joel.user.id } } }));
});
test("a relative's page draws how we connect", async () => {
  await open("/people/:person"); await see("How you're related"); await see("You"); await see(/^(parent|child|sibling|spouse)$/);
});
test("the theme can be switched from the top of Home", async () => {
  await open("/"); await act(async () => { fireEvent.press(await until(() => screen.getByLabelText("Use dark theme"))); });
  await act(async () => { fireEvent.press(await until(() => screen.getByLabelText("Use light theme"))); }); await until(() => screen.getByLabelText("Use dark theme"));
});
test("the profile offers the theme, and settings both languages", async () => {
  await open("/profile"); await see("Match my phone"); await see("Dark");
  await open("/settings"); await see("App language"); await see("Language for April and chats"); await see("Second language for April Voice");
});
test("April answers with sources that can be opened", async () => {
  await open("/april");
  await act(async () => { fireEvent.press(await until(() => screen.getByText("What happened in the family this week?"))); });
  await see(/\d+ sources?/);
});
test("signed out, only the welcome screens are reachable", async () => {
  await signOut(); await open("/settings"); await see("Create your account");
  expect(screen.queryByText("Where you're signed in")).toBeNull();
});

test("the API's tree links open the Family tab, and other links are untouched", () => {
  const { go } = require("@/components/parts") as typeof import("@/components/parts"); // eslint-disable-line @typescript-eslint/no-require-imports
  expect(go("/tree?person=1")).toBe("/roots?person=1");
  expect(go("/tree")).toBe("/roots");
  expect(go("/posts/1")).toBe("/posts/1");
});

test("a problem stays in the pop-up until it's closed, and the same one isn't stacked", async () => {
  await open("/welcome"); await see("Create your account");
  await act(async () => { problem("No connection"); problem("No connection"); problem("Something else"); });
  await see("No connection");
  await act(async () => { jest.advanceTimersByTime(20_000); });
  await act(async () => { fireEvent.press(screen.getByText("Close")); });
  await see("Something else");
  expect(screen.queryByText("No connection")).toBeNull();
  await act(async () => { closeProblem(); });
  expect(screen.queryByText("Close")).toBeNull();
});
