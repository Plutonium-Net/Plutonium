export const LINKS = {
  app: "https://plutoniumnet.work/",
  github: "https://github.com/Plutonium-Net/Plutonium",
  discord: "https://discord.gg/R3dJ7hpUXX",
};

export const FEATURES = [
  {
    category: "Browse",
    icon: "fa-window-restore",
    title: "Its own browser shell",
    text: "Plutonium runs in a tab but behaves like a browser: tabs, an address bar, history, pins and its own new-tab page. Everything you open stays inside one window.",
    short: "Tabs, an address bar, history and pins — inside one single tab.",
    tags: ["Tabs", "Address bar", "History", "Pins"],
  },
  {
    category: "Browse",
    icon: "fa-shield-halved",
    title: "Web proxy",
    text: "Ultraviolet, Scramjet and Compaxy, Plutonium's own engine, with servers in the US, Europe and Asia. A search server picker lets you move when one is having a bad day.",
    short: "Ultraviolet, Scramjet and Compaxy, with US, EU and Asia servers.",
    tags: ["Ultraviolet", "Scramjet", "Compaxy"],
  },
  {
    category: "Browse",
    icon: "fa-display",
    title: "Virtual machines",
    text: "A full Chromium desktop streamed into the page. For the sites a proxy just can't render, switch to a VM and stop meeting broken pages.",
    short: "A real Chromium desktop streamed in when a proxy gives up.",
    tags: ["Chromium", "Streamed"],
  },
  {
    category: "Play",
    icon: "fa-gamepad",
    title: "Games",
    text: "A hand-picked HTML5 library from the GCDN catalogue. Pull in games hosted on other sites' CDNs, or upload your own build and play it in place.",
    short: "A hand-picked HTML5 library, CDN games and your own uploads.",
    tags: ["GCDN", "CDN games", "Uploads"],
  },
  {
    category: "Play",
    icon: "fa-dice",
    title: "Built-in playables",
    text: "Chess, checkers, connect four, battleship, minesweeper and wordle, written for Plutonium and playable with friends through online rooms.",
    short: "Chess, checkers, connect four, battleship, minesweeper and wordle.",
    tags: ["6 games", "Online rooms"],
  },
  {
    category: "Play",
    icon: "fa-cloud",
    title: "Cloud gaming",
    text: "Session-based streaming over WebRTC: GTA 5, Subnautica, Hollow Knight, Elden Ring and more, running on our hardware and delivered to your tab.",
    short: "GTA 5, Subnautica, Hollow Knight and Elden Ring over WebRTC.",
    tags: ["WebRTC", "AAA titles", "No install"],
  },
  {
    category: "Play",
    icon: "fa-cube",
    title: "Minecraft",
    text: "The Pluto Minecraft client framed right inside Plutonium, so a world is always one tab away from whatever else you were doing.",
    short: "The Pluto client, one tab away from everything else.",
    tags: ["Pluto client"],
  },
  {
    category: "Watch",
    icon: "fa-film",
    title: "Media",
    text: "Films, series and anime collected in one catalogue, with a player that stays out of the way while you watch.",
    short: "Films, series and anime in one catalogue with a quiet player.",
    tags: ["Films", "Series", "Anime"],
  },
  {
    category: "Watch",
    icon: "fa-tower-broadcast",
    title: "Radio",
    text: "Live stations with now-playing metadata and a mini player that keeps the music going while you browse, play or chat.",
    short: "Live stations and a mini player that follows you around.",
    tags: ["Live", "Now playing", "Mini player"],
  },
  {
    category: "Create",
    icon: "fa-robot",
    title: "Stelena AI",
    text: "Chat with Stelena in text or voice mode, streamed straight from Plutonium's API. Pick from several models depending on what the job needs.",
    short: "Text or voice chat with several models behind it.",
    tags: ["Chat", "Voice mode", "Several models"],
  },
  {
    category: "Create",
    icon: "fa-clapperboard",
    title: "Clips",
    text: "Record gameplay with the Plutonium Clip Chrome extension, then trim and finish it in Clips Studio. Clips are kept on each instance, so download the ones you want to keep.",
    short: "Record with the Chrome extension, finish it in Clips Studio.",
    tags: ["Chrome extension", "Clips Studio", "Local"],
  },
  {
    category: "Connect",
    icon: "fa-comment-dots",
    title: "Encrypted chat",
    text: "Direct messages where the encryption happens on your device, so the conversation stays between the two people having it.",
    short: "Direct messages encrypted on your device.",
    tags: ["DMs", "Client-side keys"],
  },
  {
    category: "Connect",
    icon: "fa-arrow-right-arrow-left",
    title: "File transfer",
    text: "Hand a file straight to another person over a live connection. No upload left sitting on a server afterwards.",
    short: "Send a file straight to a person over a live connection.",
    tags: ["Live handoff"],
  },
  {
    category: "Personalise",
    icon: "fa-palette",
    title: "Themes and looks",
    text: "Themes, backgrounds, an accent colour, a clock and a cloak. Set the window up the way you like looking at it, and keep it that way.",
    short: "Themes, wallpapers, accent colour, a clock and a cloak.",
    tags: ["Themes", "Accent colour", "Cloak"],
  },
  {
    category: "Personalise",
    icon: "fa-gauge-high",
    title: "Performance mode",
    text: "A panel of switches that turns off the heavier visual effects for older machines, or for the days you would rather have the frame rate.",
    short: "One panel of switches for lighter hardware.",
    tags: ["Switches", "Lighter effects"],
  },
];

export const CATEGORIES = ["All", "Browse", "Play", "Watch", "Create", "Connect", "Personalise"];

export const ENGINES = [
  {
    name: "Ultraviolet",
    tag: "Engine",
    icon: "fa-shield-halved",
    text: "The long-running workhorse of the proxy world. Broad compatibility with a track record of getting stubborn sites to load.",
  },
  {
    name: "Scramjet",
    tag: "Engine",
    icon: "fa-bolt",
    text: "A newer service-worker engine aimed at modern sites, with its own approach to rewriting pages as they load.",
  },
  {
    name: "Compaxy",
    tag: "Ours",
    icon: "fa-atom",
    text: "Plutonium's own engine, built alongside the platform and tuned for its servers, search picker and session handling.",
  },
];

export const REGIONS = ["United States", "Europe", "Asia"];

export const SYNC = [
  { icon: "fa-robot", label: "AI chats" },
  { icon: "fa-magnifying-glass", label: "Search history" },
  { icon: "fa-window-restore", label: "Open tabs" },
  { icon: "fa-gamepad", label: "Game saves" },
  { icon: "fa-display", label: "VM sessions" },
  { icon: "fa-palette", label: "Themes" },
  { icon: "fa-sliders", label: "Settings" },
  { icon: "fa-bookmark", label: "Pins" },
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
    icon: "fa-gamepad",
    links: [
      { label: "Portfolio", href: "https://crafted.pages.dev" },
      { label: "GitHub", href: "https://github.com/craf1ed" },
    ],
  },
  {
    name: "Mizzery",
    role: "Co-Owner & Community Manager",
    avatar: "/img/mizzery.png",
    icon: "fa-heart",
    links: [
      { label: "Portfolio", href: "https://xxmizzeryxx.github.io/mizzery.github.io" },
      { label: "GitHub", href: "https://github.com/xXmizzeryXx" },
    ],
  },
];

export const CREDITS = [
  { icon: "fa-shield-halved", label: "Proxy engine", name: "Ultraviolet" },
  { icon: "fa-bolt", label: "Proxy engine", name: "Scramjet" },
  { icon: "fa-atom", label: "Proxy engine", name: "Compaxy" },
  { icon: "fa-robot", label: "AI", name: "Stelena · Groq Cloud" },
  { icon: "fa-cloud", label: "Hosting", name: "Cloudflare" },
  { icon: "fa-fire", label: "Accounts", name: "Firebase" },
  { icon: "fa-display", label: "Streaming", name: "Hyperbeam" },
  { icon: "fa-window-restore", label: "Shell", name: "Vite + React" },
  { icon: "fa-brands fa-github", label: "Source", name: "GitHub" },
  { icon: "fa-brands fa-font-awesome", label: "Icons", name: "Font Awesome" },
  { icon: "fa-puzzle-piece", label: "Proxy lineage", name: "Titanium Network" },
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
