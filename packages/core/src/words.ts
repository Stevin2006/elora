import type { Language } from "@elora/shared-types";

/**
 * Navigation and the most-used actions, keyed by the English text so a missing entry falls back to English.
 * Written without a native reviewer; see docs/IMPLEMENTATION_STATUS.md.
 */
const WORDS: Record<string, [ta: string, ml: string, hi: string]> = {
  Home: ["முகப்பு", "ഹോം", "होम"],
  "Family tree": ["குடும்ப மரம்", "കുടുംബവൃക്ഷം", "वंशवृक्ष"],
  Roots: ["வேர்கள்", "വേരുകൾ", "जड़ें"],
  Families: ["குடும்பங்கள்", "കുടുംബങ്ങൾ", "परिवार"],
  Messages: ["செய்திகள்", "സന്ദേശങ്ങൾ", "संदेश"],
  Calls: ["அழைப்புகள்", "കോളുകൾ", "कॉल"],
  April: ["ஏப்ரல்", "ഏപ്രിൽ", "एप्रिल"],
  Heritage: ["பாரம்பரியம்", "പൈതൃകം", "विरासत"],
  Echo: ["எதிரொலி", "എക്കോ", "इको"],
  Events: ["நிகழ்வுகள்", "പരിപാടികൾ", "कार्यक्रम"],
  Settings: ["அமைப்புகள்", "ക്രമീകരണങ്ങൾ", "सेटिंग्स"],
  Profile: ["சுயவிவரம்", "പ്രൊഫൈൽ", "प्रोफ़ाइल"],
  Notifications: ["அறிவிப்புகள்", "അറിയിപ്പുകൾ", "सूचनाएँ"],
  Search: ["தேடு", "തിരയുക", "खोजें"],
  "All families": ["எல்லா குடும்பங்களும்", "എല്ലാ കുടുംബങ്ങളും", "सभी परिवार"],
  "Share something": ["ஏதாவது பகிருங்கள்", "എന്തെങ്കിലും പങ്കിടൂ", "कुछ साझा करें"],
  Share: ["பகிர்", "പങ്കിടുക", "साझा करें"],
  Save: ["சேமி", "സേവ് ചെയ്യുക", "सहेजें"],
  Cancel: ["ரத்து செய்", "റദ്ദാക്കുക", "रद्द करें"],
  Delete: ["நீக்கு", "ഇല്ലാതാക്കുക", "हटाएँ"],
  "Write a message": ["செய்தி எழுதுங்கள்", "സന്ദേശം എഴുതൂ", "संदेश लिखें"],
  "Ask April anything about your family": ["உங்கள் குடும்பத்தைப் பற்றி ஏப்ரலிடம் கேளுங்கள்", "കുടുംബത്തെക്കുറിച്ച് ഏപ്രിലിനോട് ചോദിക്കൂ", "अपने परिवार के बारे में एप्रिल से पूछें"],
  "Coming up": ["வரவிருப்பவை", "വരാനിരിക്കുന്നവ", "आने वाले"],
  Memories: ["நினைவுகள்", "ഓർമ്മകൾ", "यादें"],
  Chats: ["அரட்டைகள்", "ചാറ്റുകൾ", "चैट"],
  "Family networks": ["குடும்பங்கள்", "കുടുംബങ്ങൾ", "परिवार"],
  Explore: ["ஆராயுங்கள்", "കണ്ടെത്തൂ", "खोजबीन"],
  Rehearse: ["ஒத்திகை பார்", "പരിശീലിക്കൂ", "अभ्यास करें"],
  Saved: ["சேமித்தவை", "സേവ് ചെയ്തവ", "सहेजे गए"],
  Reconnect: ["மீண்டும் இணைய", "വീണ്ടും അടുക്കാം", "फिर से जुड़ें"],
};
const COLUMN: Partial<Record<Language, number>> = { "ta-IN": 0, "ml-IN": 1, "hi-IN": 2 };
export const translate = (s: string, lang: Language = "en-IN") => WORDS[s]?.[COLUMN[lang] ?? -1] ?? s;
