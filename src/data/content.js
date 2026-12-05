export const LINKS = {
  app: "https://plutoniumnet.work/",
  github: "https://github.com/Plutonium-Net/Plutonium",
  discord: "https://discord.gg/R3dJ7hpUXX",
};

export const FEATURES = [
  {
    category: "Browse",
    icon: "window",
    title: "Its own browser shell",
    size: 4,
    text: "Plutonium runs in a single tab but behaves like a browser you installed: tabs with their own history, an address bar, pins and its own new-tab page. Open as many as you like and move between them from a strip that stays where you expect it. The controls work the way they do outside Plutonium, so a reload or a back button does exactly what the label says. Everything you open stays inside one window, which means a game, a film and a document can sit side by side without a second browser stealing focus, and the tab you were using never disappears behind another window. Pins keep the handful of sites you actually use one click away from the new-tab page.",
    short: "Tabs, an address bar, history and pins, all inside one single tab.",
    tags: ["Tabs", "Address bar", "History", "Pins"],
  },
  {
    category: "Browse",
    icon: "shield",
    title: "Web proxy",
    size: 4,
    text: "Pages are fetched by a proxy engine rather than by your own network, and you choose which engine does the work. Ultraviolet is the long-running workhorse with the broadest compatibility, Scramjet is the newer service-worker engine aimed at modern sites, and Compaxy is Plutonium's own, tuned for the platform's servers and its search picker. Servers sit in the United States, Europe and Asia, so you can start on the nearest one and move to another from the picker when a region is having a bad day. When a site still refuses to render through a proxy, hand it to a virtual machine instead. The engine and the region you pick stay with the tab, so you rarely think about either after setup.",
    short: "Ultraviolet, Scramjet and Compaxy, with US, EU and Asia servers.",
    tags: ["Ultraviolet", "Scramjet", "Compaxy"],
  },
  {
    category: "Browse",
    icon: "display",
    title: "Virtual machines",
    size: 2,
    text: "A full Chromium desktop streamed into the page, for the sites a proxy just cannot render. Switch to a VM and stop meeting broken pages, with the desktop running on our hardware instead of yours.",
    short: "A real Chromium desktop streamed in when a proxy gives up.",
    tags: ["Chromium", "Streamed"],
  },
  {
    category: "Play",
    icon: "gamepad",
    title: "Games",
    size: 4,
    text: "The games library is hand-picked from the GCDN catalogue rather than dumped in wholesale, so what you scroll past has at least been played by someone first. Games hosted on other sites' CDNs can be pulled in and launched in place, and your own HTML5 build can be uploaded and played without leaving the tab. Progress lives with your account, so a run started on one machine picks up on another, and the library opens in the same window as everything else. If nothing in the catalogue is to taste, the upload button is always there, and a build of your own runs with the same controls. Nothing needs installing before the first round starts.",
    short: "A hand-picked HTML5 library, CDN games and your own uploads.",
    tags: ["GCDN", "CDN games", "Uploads"],
  },
  {
    category: "Play",
    icon: "dice",
    title: "Built-in playables",
    size: 1,
    text: "Chess, checkers, connect four, battleship, minesweeper and wordle, written for Plutonium and playable with friends through online rooms.",
    short: "Chess, checkers, connect four, battleship, minesweeper and wordle.",
    tags: ["6 games", "Online rooms"],
  },
  {
    category: "Play",
    icon: "cloud",
    title: "Cloud gaming",
    size: 2,
    text: "Session-based streaming over WebRTC: GTA 5, Subnautica, Hollow Knight, Elden Ring and more, running on our hardware and delivered to the tab you already have open.",
    short: "GTA 5, Subnautica, Hollow Knight and Elden Ring over WebRTC.",
    tags: ["WebRTC", "AAA titles", "No install"],
  },
  {
    category: "Play",
    icon: "cube",
    title: "Minecraft",
    size: 2,
    text: "The Pluto Minecraft client framed right inside Plutonium, so a world is always one tab away from whatever else you were doing, with no launcher or download page sitting in between.",
    short: "The Pluto client, one tab away from everything else.",
    tags: ["Pluto client"],
  },
  {
    category: "Watch",
    icon: "film",
    title: "Media",
    size: 2,
    text: "Films, series and anime collected in one catalogue, with a player that stays out of the way while you watch, keeps your place, and picks up where you stopped on another device.",
    short: "Films, series and anime in one catalogue with a quiet player.",
    tags: ["Films", "Series", "Anime"],
  },
  {
    category: "Watch",
    icon: "radio",
    title: "Radio",
    size: 1,
    text: "Live stations with now-playing metadata and a mini player that keeps the music going while you browse, play or chat.",
    short: "Live stations and a mini player that follows you.",
    tags: ["Live", "Now playing"],
  },
  {
    category: "Create",
    icon: "sparkles",
    title: "Stelena AI",
    size: 2,
    text: "Chat with Stelena in text or voice mode, streamed straight from Plutonium's API. Pick from several models depending on what the job needs, and keep the thread next to everything else.",
    short: "Text or voice chat with several models behind it.",
    tags: ["Chat", "Voice mode", "Several models"],
  },
  {
    category: "Create",
    icon: "clapper",
    title: "Clips",
    size: 2,
    text: "Record gameplay with the Plutonium Clip Chrome extension, then trim and finish it in Clips Studio. Clips are kept on each instance, so download the ones you want to keep.",
    short: "Record with the Chrome extension, finish it in Clips Studio.",
    tags: ["Chrome extension", "Clips Studio", "Local"],
  },
  {
    category: "Connect",
    icon: "chat",
    title: "Encrypted chat",
    size: 2,
    text: "Direct messages where the encryption happens on your device, so the conversation stays between the two people having it and nowhere else along the way.",
    short: "Direct messages encrypted on your device.",
    tags: ["DMs", "Client-side keys"],
  },
  {
    category: "Connect",
    icon: "transfer",
    title: "File transfer",
    size: 1,
    text: "Hand a file straight to another person over a live connection. Nothing is left sitting on a server afterwards, so the transfer ends cleanly.",
    short: "Send a file straight to a person over a live connection.",
    tags: ["Live handoff"],
  },
  {
    category: "Personalise",
    icon: "palette",
    title: "Themes and looks",
    size: 2,
    text: "Themes, backgrounds, an accent colour, a clock and a cloak. Set the window up the way you like looking at it, and keep it that way on every device you sign in on, from the first page load.",
    short: "Themes, wallpapers, accent colour, a clock and a cloak.",
    tags: ["Themes", "Accent colour", "Cloak"],
  },
  {
    category: "Personalise",
    icon: "gauge",
    title: "Performance mode",
    size: 1,
    text: "A panel of switches that turns off the heavier visual effects for older machines, or for the days you would rather have the frame rate.",
    short: "One panel of switches for lighter hardware.",
    tags: ["Switches", "Lighter effects"],
  },
];

export const CATEGORIES = ["All", "Browse", "Play", "Watch", "Create", "Connect", "Personalise"];

export const ENGINES = [
  {
    name: "Compaxy",
    tag: "Ours",
    icon: "atom",
    text: "Plutonium's own engine, built alongside the platform and tuned for its servers, search picker and session handling.",
  },
  {
    name: "Ultraviolet",
    tag: "Engine",
    icon: "shield",
    text: "The long-running workhorse of the proxy world. Broad compatibility with a track record of getting stubborn sites to load.",
  },
  {
    name: "Scramjet",
    tag: "Engine",
    icon: "bolt",
    text: "A newer service-worker engine aimed at modern sites, with its own approach to rewriting pages as they load.",
  },
];

export const REGIONS = ["United States", "Europe", "Asia"];

export const SYNC = [
  { icon: "sparkles", label: "AI chats" },
  { icon: "search", label: "Search history" },
  { icon: "window", label: "Open tabs" },
  { icon: "gamepad", label: "Game saves" },
  { icon: "display", label: "VM sessions" },
  { icon: "palette", label: "Themes" },
  { icon: "sliders", label: "Settings" },
  { icon: "bookmark", label: "Pins" },
];

export const LOOKS = [
  "Thirteen rotating themes and wallpapers",
  "Accent colour that carries through the whole UI",
  "Cloak and new-tab page for privacy",
  "A clock you can keep on screen",
  "Performance switches for lighter hardware",
];

export const TEAM = [
  {
    name: "Crafted",
    role: "Co-Owner & Project Creator",
    avatar: "/img/crafted.png",
    icon: "gamepad",
    links: [{ label: "GitHub", href: "https://github.com/craf1ed" }],
  },
  {
    name: "Mizzery",
    role: "Co-Owner & Community Manager",
    avatar: "/img/mizzery.png",
    icon: "heart",
    links: [
      { label: "Portfolio", href: "https://xxmizzeryxx.github.io/mizzery.github.io" },
      { label: "GitHub", href: "https://github.com/xXmizzeryXx" },
    ],
  },
];

export const CREDITS = [
  { icon: "shield", label: "Proxy engine", name: "Ultraviolet" },
  { icon: "bolt", label: "Proxy engine", name: "Scramjet" },
  { icon: "atom", label: "Proxy engine", name: "Compaxy" },
  { icon: "sparkles", label: "AI", name: "Stelena · Groq Cloud" },
  { icon: "cloud", label: "Hosting", name: "Cloudflare" },
  { icon: "fire", label: "Accounts", name: "Firebase" },
  { icon: "display", label: "Streaming", name: "Hyperbeam" },
  { icon: "window", label: "Shell", name: "Vite + React" },
  { icon: "github", label: "Source", name: "GitHub" },
  { icon: "shapes", label: "Icons", name: "Lucide" },
  { icon: "puzzle", label: "Proxy lineage", name: "Titanium Network" },
];

export const FAQ = [
  {
    q: "Is Plutonium free?",
    a: "Yes. Games, the proxy, media, radio, AI, cloud gaming and virtual machines are all free to use. There is no paywall on the features on this page.",
  },
  {
    q: "Do I need an account?",
    a: "No. You can use Plutonium as a guest. An account is what turns on cloud sync, so your chats, tabs, saves, themes and settings follow you to another device.",
  },
  {
    q: "What is the difference between the proxy and a virtual machine?",
    a: "The proxy rewrites pages in the browser through Ultraviolet, Scramjet or Compaxy, which is fast and light. A virtual machine streams a real Chromium desktop instead, so a site that refuses to work through a proxy still renders correctly.",
  },
  {
    q: "Where are my clips stored?",
    a: "Clips are stored locally on the instance you recorded them on and are not cloud synced. Download the ones you want to keep before you move on.",
  },
  {
    q: "How do I get help or suggest a feature?",
    a: "Join the Discord. The team and community are there for support, bug reports and feature ideas, and it is where new builds get announced.",
  },
];
