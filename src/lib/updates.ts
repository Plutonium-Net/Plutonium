export type UpdateSection = {
  title?: string
  items: string[]
}

export type Update = {
  version: string
  title?: string
  date: string
  summary?: string
  sections: UpdateSection[]
}

/* Newest version first. Add new entries at the top. */
export const UPDATES: Update[] = [
  {
    version: 'v4.4.2',
    date: 'Dec 29, 2026',
    summary: 'A new update is live. Here is what changed.',
    sections: [
      {
        title: 'New: Site Tutorial',
        items: [
          'Added a step-by-step site tutorial. It shows when you sign in as a guest or create a new account.',
          'It opens the sidebar, menus and launcher to show you where everything is.',
          'To replay the tutorial, go to Settings > Account and click Start the tour again.',
          'Reload the site to get the update.',
        ],
      },
      {
        title: 'New: No remote reload',
        items: [
          'Added No remote reload to Friends permissions. Turn it on to stop other people from reloading your open Plutonium client.',
          'Go to Settings > Friends permissions.',
          'Reload the site to get the update.',
        ],
      },
    ],
  },
  {
    version: 'v4.4.1',
    date: 'Dec 29, 2026',
    summary: 'A new update is live. Here is what changed.',
    sections: [
      {
        title: 'New: Friends permissions',
        items: [
          'Added Friends permissions. Turn off your friends connecting to your client and playing random sounds.',
          'You can also turn off full-screen images from friends.',
          'Go to Settings > Friends permissions.',
          'Reload the site to get the update. Happy unblocking!',
        ],
      },
    ],
  },
  {
    version: 'v4.4',
    date: 'Dec 27, 2026',
    sections: [
      {
        title: 'Additions',
        items: [
          'Added Updates. See every Plutonium version and what changed in it.',
          'Added a custom cursor: a rounded arrow in your theme colours. It is on by default.',
          'The custom cursor turns off in games, the Media player, VM sessions and loaded websites.',
          'Turn the custom cursor off in Settings, Appearance, Effects.',
          'Added a right-click menu across the whole shell.',
          'Right-click the desktop for Dashboard and Launcher.',
          'Right-click a window for actions on that page, and for window controls: Back, Forward, Reload, Copy address and Close window.',
          'On Updates, right-click jumps to any version. On Settings, right-click jumps to a section.',
          'Links, Paste and Check URL have their own right-click actions.',
        ],
      },
      {
        title: 'Changes',
        items: [
          'The Updates button now sits above Settings in the sidebar. It replaces the power button that closed the browser window.',
          'Removed the Performance and Weather tabs from the dashboard menu.',
        ],
      },
    ],
  },
  {
    version: 'v4.3',
    date: 'Dec 27, 2026',
    sections: [
      {
        title: 'Additions',
        items: [
          'Added Links. Make short links on plul.ink with custom or random codes of 3 to 6 characters.',
          'Short links can expire after 1 day, 7 days or 30 days, and can show a warning page before they redirect.',
          'Stelena checks every new link and adds a warning page when it thinks one is needed.',
          'Added Paste. Share text and code.',
          'Pastes color code for JSON, JS, TS, HTML, CSS, Markdown, Python and shell, with line numbers and a raw view.',
          'Markdown pastes render with a raw toggle. HTML always shows as code.',
          'Pastes are unlisted or private, can expire, and can delete themselves after the first read.',
          'Edit a paste to save a new version, then view or restore old versions.',
          'Anyone can report a bad link from its warning page, or a bad paste from its page.',
          'Both pages are in the More menu on the sidebar and in the launcher.',
        ],
      },
    ],
  },
  {
    version: 'v4.2',
    date: 'Dec 24, 2026',
    sections: [
      {
        title: 'Additions',
        items: [
          'Added wallpapers. Users can set wallpapers from a massive directory.',
          'Added unlock via extension. If you have the Plutonium extension installed and you logged in before, it unlocks for you.',
          'Added soundboard trolls. Send your friends soundboard sounds.',
          'Added widgets. Set yours in the widget menu and pick custom sizes.',
          'Added Crimson Blood and Ube Noir themes.',
          'Added the Block Torture Specialty Game (it traumatized me).',
          'Made user storage 512x bigger.',
        ],
      },
    ],
  },
  {
    version: 'v4.1',
    title: 'Hotfix',
    date: 'Dec 21, 2026',
    sections: [
      {
        title: 'Bug Fixes',
        items: [
          'Fixed the lite download page, where the background image and theme were out of sync.',
          'Fixed the singlefile build not loading icons and images (a new client is needed).',
          'Fixed the public member list sending 20k requests to our backend.',
          'Fixed the Chirp partner image not loading.',
          'Fixed the new hamburger menu crashing the website.',
        ],
      },
      {
        title: 'Additions',
        items: ['Hamburger menu for sidebar main items, so the sidebar fits Chromebook screen sizes.'],
      },
    ],
  },
  {
    version: 'v4',
    date: 'Dec 21, 2026',
    summary:
      'Plutonium v4 is a complete UI overhaul. We redesigned the whole interface for a more unified, desktop-style experience.',
    sections: [
      {
        title: 'UI Redesign',
        items: [
          'Completely redesigned app layout with a new sidebar and navigation system.',
          'New appearance options, including a Catppuccin theme.',
          'A more cohesive windowed interface, similar to the Hyprland window manager.',
          'Redesigned home screen with backgrounds based on your theme.',
          'Updated page layouts, spacing, typography and visual hierarchy.',
          'Refined animations, transparency, blur effects and overall UI consistency.',
        ],
      },
      {
        title: 'Existing Pages',
        items: [
          'The new look covers the whole platform: Games, Web Browser, Settings, Partners, pTransfer and the rest of Plutonium.',
        ],
      },
      {
        title: 'No New Features',
        items: [
          'This release is about how Plutonium looks and how you use it. All existing features still work.',
        ],
      },
    ],
  },
  {
    version: 'v3.3',
    title: 'Small Update',
    date: 'Dec 19, 2026',
    sections: [
      {
        title: 'Drive',
        items: [
          'Added a Drive section to view and manage all your data.',
          'You can upload files and make share links.',
          'User storage is 500 MB per user.',
        ],
      },
    ],
  },
  {
    version: 'v3.2',
    date: 'Dec 18, 2026',
    sections: [
      {
        title: 'Stelena AI',
        items: [
          'Added image generation. Images are encrypted and stored through Stelena.',
          'Added file attachments, client-side tools, memory, chat management and voice improvements.',
          'Added image viewing in chats and a new AI page look.',
        ],
      },
      {
        title: 'Unified App Hubs',
        items: [
          'Games: browser, specialty, cloud and playable games now sit in one searchable hub.',
          'Social: Chats, Members and Calls are now one page. Privacy switches live in the sidebar.',
          'Music: Radio is merged into Music. Station shelves and the radio player sit with playlists.',
          'Members and Calls got cleaner grids, and Call cards are bigger.',
        ],
      },
      {
        title: 'Clips',
        items: [
          'Clips are now encrypted and saved online through Stelena instead of local storage.',
          'Each clip cuts at 9.5 MB. Longer recordings and trims are shortened to fit.',
          'You can share a clip to a friend. It sends as an encrypted chat attachment and plays inline.',
          'Clips need a signed-in account.',
        ],
      },
      {
        title: 'Polish',
        items: [
          'Quick Apps now show a short description above the name on hover.',
          'Radio links and quick app groups are updated for the new layout.',
          'Added seasonal themes and search decorations.',
        ],
      },
    ],
  },
  {
    version: 'v3.1',
    title: 'Social Update',
    date: 'Dec 17, 2026',
    sections: [
      {
        title: 'Members & Profiles',
        items: [
          'Friends is now Members across the app.',
          'Add and remove members, send and answer requests, and find people by @handle.',
          'New profile panel with a short bio, shared between Members and chat.',
          'Rich presence shows what members are doing.',
          'Privacy settings for public listing, direct messages and activity sharing.',
        ],
      },
      {
        title: 'Voice Calls & Phone',
        items: [
          'New 1-to-1 voice calls with mute, end/cancel, call again and call sounds.',
          'New Phone app in the bottom bar, next to Members. Search members, see presence and manage your calls.',
          'Calls use the best online server from the five VCAPI regions.',
        ],
      },
      {
        title: 'Chat & Invites',
        items: [
          'Encrypted pChat file sharing (up to 10 MB).',
          'Encrypted invites for virtual machines, ROUNDS, pTransfer files, listen parties, Playables rooms and voice calls.',
          'Refreshed chat interface and direct links to conversations.',
        ],
      },
      {
        title: 'Quick Send & Parties',
        items: [
          'pTransfer quick send now starts a transfer from a file and a member: it picks an online server and makes the password for you.',
          'Listen parties let members sync music and radio together.',
          'Playables room invites for Chess, Checkers, Connect 4 and Battleship.',
        ],
      },
      {
        title: 'Fixes & Cleanup',
        items: [
          'Renamed US East 1 and US East 2 to US East and US Central.',
          'Fixed clipped text in the welcome greeting (@Mizz).',
        ],
      },
    ],
  },
  {
    version: 'v2',
    date: 'Nov 21, 2026',
    summary:
      'Plutonium was rebuilt in React, with faster performance, a faster proxy and a completely redesigned experience.',
    sections: [
      {
        title: "What's New in v2",
        items: [
          'Compaxy: rebuilt from scratch with multiple engines to make an all-in-one proxy on top of its core.',
          'New UI: a new fluid design with multiple backgrounds, themes, smoother animations and a better experience.',
          'New features: pTransfer, Cloud Gaming, Playables and more (pTransfer still had some bugs).',
          'LuminSDK: a new wrapper for LuminSDK games.',
          'Media Player: fixed and improved.',
          'Backend: static instances of both Wisp, the backend of UV and SJ, and Compaxy, our own proxy.',
        ],
      },
      {
        title: 'To-Do',
        items: ['Encrypted end-to-end chat.', 'Basic quality-of-life and UI improvements.'],
      },
    ],
  },
]
