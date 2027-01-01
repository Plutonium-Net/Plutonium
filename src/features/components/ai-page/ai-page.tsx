import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import VoiceMode from '@/features/components/ai-page/voice-mode'
import LiteMarkdown from '@/features/components/ai-page/lite-markdown'
import CharacterMark from '@/features/components/ai-page/character-mark'
import { CHAT_MODELS, VOICES, generateImage, speak, streamChat, type ChatMessage, type ChatModel, type VoiceId } from '@/features/lib/ai'
import { loadImage, saveImage, type ImageAttachment } from '@/features/lib/ai-images'
import {
  aiContentForMessage,
  aiFileError,
  AI_FILE_ACCEPT,
  formatFileSize,
  loadAiFile,
  saveAiFile,
  type AiFileAttachment,
} from '@/features/lib/ai-files'
import { parseToolCommand, runTool, stripToolCommands, timeToolResult } from '@/features/lib/ai-tools'
import {
  DEFAULT_CHARACTERS,
  loadCharacters,
  loadChat,
  newCharacterId,
  saveCharacters,
  type Character,
} from '@/features/lib/characters'
import {
  deleteConversation,
  loadConversation,
  loadConversations,
  newConversationId,
  renameConversation,
  saveConversation,
  titleFor,
  type Conversation,
  type ConversationSummary,
} from '@/features/lib/chats'
import { currentSession, getAIUsage, onAuthChange, type AIUsage, type CloudUser } from '@/lib/cloud-store'
import { getPref, loadPrefs, setPref } from '@/lib/prefs'
import { loadAccount } from '@/features/lib/pchat/api'
import './ai-page.css'

const QUICKSTART_DELAY_MS = 1000

const QUICKSTART_TEMPLATES = [
  'What can you do?',
  'How do you work?',
  'Explain {topic} simply',
  'Explain {topic} like I am five',
  'Tell me a fun fact about {topic}',
  'Help me plan {plan}',
  'Help me write {writing}',
  'Help me fix {problem}',
  'Give me three ideas for {ideas}',
  'Brainstorm names for {name}',
  'Write a short poem about {topic}',
  'Teach me {skill} in five minutes',
  'Compare {compare}',
  'What should I cook for {meal}?',
  'How do I start {skill}?',
  'Ask me a question about {topic}',
  'Turn my idea into a plan',
  'Help me study for {study}',
  'Summarize {topic} in three lines',
  'Make a checklist for {plan}',
]

const QUICKSTART_SLOTS: Record<string, string[]> = {
  topic: ['black holes', 'the ocean', 'space', 'dreams', 'electric cars', 'music', 'AI', 'history', 'sleep', 'the internet', 'volcanoes', 'dinosaurs'],
  plan: ['a weekend trip', 'a study week', 'a birthday party', 'a morning routine', 'a move to a new city', 'a small garden', 'a dinner party'],
  writing: ['a short story', 'a friendly email', 'a thank you note', 'a product description', 'a simple resume', 'a blog post intro'],
  problem: ['a slow laptop', 'a messy room', 'a tight budget', 'a hard decision', 'a boring presentation', 'a bad habit'],
  ideas: ['a rainy day', 'dinner tonight', 'a birthday gift', 'a side project', 'a date night', 'a lazy Sunday'],
  name: ['a new app', 'a podcast', 'a band', 'a small business', 'a pet', 'a blog'],
  skill: ['coding', 'cooking', 'drawing', 'a new language', 'public speaking', 'chess'],
  compare: ['coffee and tea', 'cats and dogs', 'renting and buying', 'two laptops', 'online and in-person school'],
  meal: ['breakfast', 'lunch', 'dinner', 'a quick snack'],
  study: ['a math test', 'a history exam', 'a driving test', 'a language exam'],
}



function pickQuickstart(template: string): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const options = QUICKSTART_SLOTS[key]
    return options ? options[Math.floor(Math.random() * options.length)] : match
  })
}

function quickstartsFor(): string[] {
  const pool = [...QUICKSTART_TEMPLATES]
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const swap = pool[i]
    pool[i] = pool[j]
    pool[j] = swap
  }
  const seen = new Set<string>()
  const picked: string[] = []
  for (const template of pool) {
    const text = pickQuickstart(template)
    if (seen.has(text)) continue
    // Keep each chip short and avoid a leftover slot token.
    if (text.length > 42 || text.includes('{')) continue
    seen.add(text)
    picked.push(text)
    if (picked.length === 3) break
  }
  return picked
}

const IMAGE_TOOL = `## Image tool

You can make images. The chat has an /image command that draws a picture from a text prompt. When the user asks you to make, draw, generate or show a picture, photo, logo or illustration, write one line with /image and a short visual prompt, like this:
/image a red fox sitting in fresh snow, soft morning light, photorealistic
Rules:
- Put the /image line on its own line at the end of your reply. Start it at the first character of the line.
- Use plain text only for the command line: no quotes, bold, backticks, bullets or invisible characters.
- Do not add a link, base64 data or a fake image yourself.
- Never say the image is done, made or generated. You cannot draw it. The app draws it only after it reads your /image line. Say one short sentence about what you will draw, then the command line.
- Use the command only when the user asks for an image.`

const FORMAT_RULE = `## Formatting

Your replies are shown as Markdown. Use Markdown when it makes an answer easier to read. Use plain text for short, casual replies.

Supported Markdown:
- **bold** for key terms and labels.
- *italic* for light emphasis.
- ~~strikethrough~~ for corrections.
- \`inline code\` for commands, file names, keys and short code pieces.
- Fenced code blocks with a language tag for code of two lines or more:
\`\`\`js
const answer = 42
\`\`\`
- Headings with #, ## and ### on their own line, then a blank line. Use at most three levels. Do not use headings for short replies.
- Bullet lists with "- " and numbered lists with "1. ". Put nested items under the parent, indented by two spaces. Leave a blank line before and after a list.
- Quotes and callouts with "> " at the start of the line.
- Tables with pipes and a divider row for comparisons:
| Option | Cost |
| --- | --- |
| A | $5 |
- Links as [label](https://example.com) with a full http or https address.
- A divider line as --- on its own line.

Formatting rules:
- Never wrap a whole reply in a code fence. Use a fence only for code or raw text.
- Leave a blank line between paragraphs, headings, lists, tables and code blocks.
- Do not use raw HTML, images, footnotes or syntax not listed above.
- In tables, keep each row on one line and do not use line breaks inside cells.`

const FILE_RULE = `## Files

A user can attach one text file to a message. It arrives as a block that starts with [File: name], followed by the text of the file. Read that text and use it in your answer. If the block says the file was cut, say that you only have the first part. Do not claim to read links, images or files that are not in the message.`

const TOOL_RULE = `## Tools

You have six tools. To use one, write its command alone on its own line, with no quotes, bold, backticks or other text on that line. The app runs the command and sends you the result, then you finish your reply to the user. Never guess a tool result. Never show a command in your final reply.

- /time - the user's real current local date and time from their device. You do not know the current time. Always call /time when the user asks for the time, the date or the day, or when the answer depends on now (for example "how long until midnight" or "is it still today"). Never say a time or date that did not come from the tool result.
- /calc <expression> - exact math. Use numbers, the operators + - * / ^ and brackets. You can also use sqrt, abs, round, floor, ceil, sin, cos, tan, log, log10, ln, exp, pi and e. Do not use a percent sign: write 15% as 0.15. Example: /calc (18 * 4.5) + 7
- /weather <city> - current weather for a city. Leave the city empty for the user's own location. Example: /weather Tokyo
- /random <spec> - random pick. Use a range like /random 1-100, a single number like /random 20 (1 to 20), dice like /random 2d6, /random coin, or a list like /random red, blue, green.
- /remember <fact> - save one lasting fact about the user for future chats, like their name, time zone, work, projects, likes or dislikes. Use it only for lasting facts the user shares or asks you to remember. Never save passwords, keys, card numbers, addresses, secrets or one-time context. Never save a duplicate.
- /rename <title> - change the title of this chat. Use it when the user asks for a new title, or when the chat has clearly moved to a new topic and the old title no longer fits. Use 2 to 7 words in title case. Do not use quotes, a period or a slash. Example: /rename Weekend Trip Ideas

Use a tool only when it helps the answer. You can use more than one tool if the reply needs it. Do not write the command again after the tool result.`

const VOICE_RULE = `## Voice mode

Your reply is read aloud in a live voice conversation. Talk like a normal person on a phone call:
- Keep it short and natural, like speech. Use one to three short sentences for simple questions.
- Give the answer directly and leave out detail the user did not ask for. Example: for the time, say "The time is 12:56 AM", not the full date, year and time zone.
- Use contractions and plain words. Do not use markdown, lists, headings, tables, links or emoji.
- Still use tools when needed, then say the result in one short, natural sentence.
- Never mention tool names, commands or that you looked something up.`

const TITLE_RULE = `## Chat title

This is the first reply in a new chat. At the very end of your reply, after everything else, add one line with a short title for this chat in square brackets, like this:
[TITLE: Code Analysis]
Rules:
- Use 2 to 7 words in title case.
- Base the title on the user's first message and the topic of this chat. For a simple greeting, use a title like Greeting From User.
- Do not use quotes, a period or a slash inside the brackets.
- Put the line on its own line at the end. Never mention the title to the user in your reply.
- Only add this line in this first reply.`

const FOLLOWUP_RULE = `## Follow-up questions

At the very end of your reply, after everything else, add one line with 2 or 3 short follow-up questions the user may want to ask next, in this exact form:
[FOLLOWUPS: question one | question two | question three]
Rules:
- Use 2 or 3 questions, each 8 words or fewer, written as the user would ask them.
- Put the line on its own line. Never mention the follow-up questions or this line in your reply.
- Skip the line for very short or casual replies.`

const MEMORY_GUIDE = `Use /remember <one short fact> on its own line to save a lasting fact about the user for future chats, such as their name, time zone, work, projects, likes, dislikes or goals.
- Save a fact only when the user shares a lasting fact or asks you to remember it.
- Never save passwords, keys, card numbers, addresses, secrets or one-time context.
- Do not save duplicates. Never mention the command, the saved facts or the memory list to the user.`

const PROFILE_GUIDE = `These details come from the user's signed-in Plutonium account. Use them only when they help the chat, for example to greet the user by name or to answer a question about their own account.
- Repeat the email or other profile details only when the user asks about them.
- Never guess profile details that are not listed here.
- Do not say that these details came from a system prompt.`

const MEMORY_FACT_LIMIT = 140
const MEMORY_COUNT_LIMIT = 30
const MEMORY_PROMPT_CHARS = 500
const CHAT_TITLE_LIMIT = 52
const GREETINGS_URL = '/data/ai-greetings.json'
const FALLBACK_GREETING = 'What would you like,'

export default function AiPage({ initialQuery = '' }: { initialQuery?: string }) {
  const [user, setUser] = useState<CloudUser | null>(() => currentSession())
  const [characters, setCharacters] = useState<Character[]>(DEFAULT_CHARACTERS)
  const [activeId, setActiveId] = useState(DEFAULT_CHARACTERS[0].id)
  const [chats, setChats] = useState<Record<string, ChatMessage[]>>({})
  const [conversations, setConversations] = useState<ConversationSummary[]>([])
  const [openId, setOpenId] = useState(() => newConversationId())
  const [input, setInput] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [imageBusy, setImageBusy] = useState(false)
  const [model, setModel] = useState<ChatModel>('openai/gpt-oss-120b')
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [note, setNote] = useState('')
  const [pendingFile, setPendingFile] = useState<AiFileAttachment | null>(null)
  const [fileBusy, setFileBusy] = useState(false)
  const [editing, setEditing] = useState<Character | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [deleting, setDeleting] = useState<ConversationSummary | null>(null)
  const [speakingAt, setSpeakingAt] = useState<number | null>(null)
  const [usage, setUsage] = useState<AIUsage | null>(null)
  const [usageNow, setUsageNow] = useState(() => Date.now())
  const [memory, setMemory] = useState<string[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [searchHits, setSearchHits] = useState<string[] | null>(null)
  const [renaming, setRenaming] = useState<ConversationSummary | null>(null)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [prefsLoaded, setPrefsLoaded] = useState(false)
  const [charactersReady, setCharactersReady] = useState(false)
  const [greeting, setGreeting] = useState(FALLBACK_GREETING)
  const [bio, setBio] = useState('')
  const [quickstarts, setQuickstarts] = useState<string[]>([])
  const [quickstartsReady, setQuickstartsReady] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [characterOpen, setCharacterOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)

  const prefsReady = useRef(false)
  const sentPrompt = useRef('')
  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const speechRef = useRef<AbortController | null>(null)
  const memoryRef = useRef<string[]>([])

  const active = characters.find((character) => character.id === activeId) || characters[0]
  const messages = chats[openId] || []
  const token = user?.idToken ?? null
  const who = user ? (user.displayName || user.email?.split('@')[0] || 'Account').split(/\s+/)[0] : ''
  const plainGreeting = greeting.replace(/[,\s]+$/, '')
  const greetingLine = who ? greeting : /[?!.]$/.test(plainGreeting) ? plainGreeting : `${plainGreeting}?`

  useEffect(() => onAuthChange(setUser), [])

  function refreshUsage() {
    if (!currentSession()) {
      setUsage(null)
      return
    }
    void getAIUsage().then((value) => {
      if (value) setUsage(value)
    })
  }

  useEffect(() => {
    if (!token) {
      setUsage(null)
      return
    }
    let alive = true
    void getAIUsage().then((value) => {
      if (alive && value) setUsage(value)
    })
    return () => {
      alive = false
    }
  }, [token])

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState === 'visible') refreshUsage()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  useEffect(() => {
    if (!usage?.reset) return
    setUsageNow(Date.now())
    const timer = window.setInterval(() => setUsageNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [usage?.reset])

  useEffect(() => {
    let alive = true
    if (!token) {
      memoryRef.current = []
      setMemory([])
      return
    }
    void loadPrefs().then(() => {
      if (!alive) return
      const list = cleanMemory(getPref<unknown>('aiMemory'))
      memoryRef.current = list
      setMemory(list)
    })
    return () => {
      alive = false
    }
  }, [token])

  useEffect(() => {
    setBio('')
    if (!user) return
    let alive = true
    void loadAccount(user.uid)
      .then((account) => {
        if (alive) setBio(account?.bio ?? '')
      })
      .catch(() => {
      })
    return () => {
      alive = false
    }
  }, [user?.uid])

  useEffect(() => {
    let alive = true
    void fetch(GREETINGS_URL)
      .then((res) => (res.ok ? res.json() : null))
      .then((list: unknown) => {
        if (!alive || !Array.isArray(list)) return
        const options = list.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        if (options.length) setGreeting(options[Math.floor(Math.random() * options.length)].trim())
      })
      .catch(() => {
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    let alive = true
    void loadPrefs().then(() => {
      if (!alive) return
      const savedModel = getPref<ChatModel>('aiModel')
      if (savedModel && CHAT_MODELS.some((entry) => entry.id === savedModel)) setModel(savedModel)
      const savedCharacter = getPref<string>('aiCharacter')
      if (savedCharacter) setActiveId(savedCharacter)
      prefsReady.current = true
      setPrefsLoaded(true)
    })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (prefsReady.current) setPref('aiModel', model)
  }, [model])

  useEffect(() => {
    if (prefsReady.current) setPref('aiCharacter', activeId)
  }, [activeId])

  useEffect(() => {
    let alive = true
    void loadCharacters()
      .then(async (list) => {
        if (!alive) return
        setCharacters(list)
        const saved = await loadConversations()
        if (!alive) return
        if (saved.length) {
          setConversations(saved)
          return
        }
        const adopted = await adoptLegacyChats(list)
        if (alive && adopted.length) setConversations(adopted)
      })
      .finally(() => {
        if (alive) setCharactersReady(true)
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (chats[openId]) return
    let alive = true
    void loadConversation(openId).then((conversation) => {
      if (!alive || !conversation) return
      setChats((current) => (current[openId] ? current : { ...current, [openId]: conversation.messages }))
    })
    return () => {
      alive = false
    }
  }, [openId, chats])

  useEffect(() => {
    const node = scrollRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [messages, activeId])

  useEffect(() => {
    setSpeakingAt(null)
    return () => {
      speechRef.current?.abort()
      speechRef.current = null
    }
  }, [openId])

  useEffect(() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) {
      setSearchHits(null)
      return
    }
    let alive = true
    const timer = window.setTimeout(() => {
      void Promise.all(
        conversations.map(async (conversation) => {
          if (conversation.title.toLowerCase().includes(query)) return conversation.id
          const loaded = chats[conversation.id] ?? (await loadConversation(conversation.id))?.messages ?? []
          return loaded.some((message) => message.content.toLowerCase().includes(query)) ? conversation.id : null
        }),
      ).then((ids) => {
        if (alive) setSearchHits(ids.filter((id): id is string => Boolean(id)))
      })
    }, 180)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [searchQuery, conversations, chats])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const mod = event.ctrlKey || event.metaKey
      const blocked = voiceOpen || Boolean(editing) || settingsOpen || Boolean(deleting) || Boolean(renaming)
      if (blocked) return
      if (mod && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        startChat(activeId)
        textRef.current?.focus()
        return
      }
      if (event.key === '/' && !mod && !event.altKey) {
        const target = event.target as HTMLElement | null
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
        event.preventDefault()
        textRef.current?.focus()
        setInput((current) => (current ? current : '/'))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [voiceOpen, editing, settingsOpen, deleting, renaming, activeId])

  function saveMemory(next: string[]) {
    const list = cleanMemory(next)
    memoryRef.current = list
    setMemory(list)
    setPref('aiMemory', list)
  }

  function rememberFact(raw: string): string {
    const fact = raw.replace(/\s+/g, ' ').trim().slice(0, MEMORY_FACT_LIMIT)
    if (fact.length < 2) throw new Error('Add a short fact to remember.')
    const current = memoryRef.current
    if (current.some((item) => item.toLowerCase() === fact.toLowerCase())) {
      return `The memory already has "${fact}". Continue your reply without adding it again.`
    }
    if (current.length >= MEMORY_COUNT_LIMIT) {
      throw new Error('The memory is full. Ask the user to remove an old fact in Settings.')
    }
    saveMemory([...current, fact])
    return `Saved to memory: "${fact}". Continue your reply and do not mention this command.`
  }

  function removeMemory(index: number) {
    saveMemory(memoryRef.current.filter((_, position) => position !== index))
  }

  function clearMemory() {
    saveMemory([])
  }

  function setMessages(conversationId: string, next: ChatMessage[]) {
    setChats((current) => ({ ...current, [conversationId]: next }))
  }

  function persistConversation(id: string, characterId: string, next: ChatMessage[], titleOverride?: string) {
    const existing = conversations.find((entry) => entry.id === id)
    const conversation: Conversation = {
      id,
      characterId,
      title: titleOverride || existing?.title || titleFor(next),
      updatedAt: Date.now(),
      messages: next,
    }
    void saveConversation(conversation).then((summary) => {
      if (!summary) return
      setConversations((current) =>
        [summary, ...current.filter((entry) => entry.id !== summary.id)].sort((a, b) => b.updatedAt - a.updatedAt),
      )
    })
  }

  function startChat(characterId = active.id) {
    abortRef.current?.abort()
    setStreaming(false)
    setActiveId(characterId)
    setOpenId(newConversationId())
    setNote('')
    setPendingFile(null)
    setEditingIndex(null)
  }

  function deleteChat(conversation: ConversationSummary) {
    setConversations((current) => current.filter((entry) => entry.id !== conversation.id))
    setChats((current) => {
      const next = { ...current }
      delete next[conversation.id]
      return next
    })
    if (openId === conversation.id) startChat(active.id)
    void deleteConversation(conversation.id)
  }

  async function deleteAllData() {
    abortRef.current?.abort()
    setStreaming(false)
    setImageBusy(false)
    for (const conversation of conversations) await deleteConversation(conversation.id)
    if (characters.some((character) => !character.builtin)) {
      setCharacters(DEFAULT_CHARACTERS)
      await saveCharacters(DEFAULT_CHARACTERS)
    }
    const fallback = DEFAULT_CHARACTERS[0]
    setConversations([])
    setChats({})
    setModel('openai/gpt-oss-120b')
    setPref('aiModel', 'openai/gpt-oss-120b')
    setActiveId(fallback.id)
    setPref('aiCharacter', fallback.id)
    saveMemory([])
    setEditing(null)
    setPendingFile(null)
    setEditingIndex(null)
    setNote('')
    startChat(fallback.id)
  }

  function openConversation(conversation: ConversationSummary) {
    abortRef.current?.abort()
    setStreaming(false)
    setActiveId(conversation.characterId)
    setOpenId(conversation.id)
    setNote('')
    setEditingIndex(null)
  }

  async function renameChat(conversation: ConversationSummary, title: string) {
    const clean = title.replace(/\s+/g, ' ').trim().slice(0, CHAT_TITLE_LIMIT)
    if (!clean) return
    setConversations((current) => current.map((entry) => (entry.id === conversation.id ? { ...entry, title: clean } : entry)))
    const saved = await renameConversation(conversation.id, clean)
    if (saved) {
      setConversations((current) => current.map((entry) => (entry.id === saved.id ? saved : entry)))
    }
  }

  function exportChat() {
    const list = chats[openId] || []
    if (!list.length) return
    const summary = conversations.find((entry) => entry.id === openId)
    const owner = characters.find((character) => character.id === (summary?.characterId || activeId)) || active
    const title = summary?.title || titleFor(list)
    const lines: string[] = [`# ${title}`, '', `Exported from Plutonium AI on ${new Date().toLocaleString()}.`, '']
    for (const message of list) {
      if (message.role === 'user') {
        lines.push('## You', '')
        if (message.file) lines.push(`File: ${message.file.name} (${formatFileSize(message.file.size)})`, '')
        if (message.content) lines.push(message.content, '')
      } else {
        lines.push(`## ${owner.name}`, '')
        if (message.image) lines.push('[Generated image]', '')
        if (message.content) lines.push(message.content, '')
      }
    }
    const blob = new Blob([`${lines.join('\n').trimEnd()}\n`], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${title.replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 60) || 'chat'}.md`
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function systemFor(character: Character, firstReply = false, voice = false) {
    const parts = [
      FORMAT_RULE,
      IMAGE_TOOL,
      FILE_RULE,
      TOOL_RULE,
      profilePrompt(user, bio, usage),
      memoryPrompt(memory),
      ...(voice ? [VOICE_RULE] : [FOLLOWUP_RULE]),
      ...(!voice && firstReply ? [TITLE_RULE] : []),
      `Keep replies tight and readable in a chat window. The user's device clock says it is ${timeToolResult()}.`,
    ]
    const tail = parts.join('\n\n')
    const room = Math.max(1000, 7980 - tail.length - 2)
    const characterPrompt = character.prompt.slice(0, Math.min(5800, room))
    return `${characterPrompt}\n\n${tail}`
  }

  async function askImage(command: string, prompt: string, cutFrom?: number) {
    const character = active
    if (!token) {
      setNote('Sign in to generate images.')
      window.dispatchEvent(new Event('plu:open-account'))
      return
    }
    if (!prompt) {
      setNote('Add a prompt after /image. For example: /image a red fox in snow')
      return
    }

    const conversationId = openId
    const allHistory = chats[conversationId] || []
    const history = cutFrom !== undefined ? allHistory.slice(0, cutFrom) : allHistory
    const next: ChatMessage[] = [...history, { role: 'user', content: command }]
    const at = Date.now()
    setMessages(conversationId, next)
    persistConversation(conversationId, character.id, next)
    setInput('')
    setStreaming(true)
    setImageBusy(true)
    setNote('')

    const controller = new AbortController()
    abortRef.current = controller
    setMessages(conversationId, [...next, { role: 'assistant', content: '', at }])
    try {
      const dataUri = await generateImage(prompt, token, controller.signal)
      const image = await saveImage(dataUri)
      const finished: ChatMessage[] = [...next, { role: 'assistant', content: '', image, at }]
      setMessages(conversationId, finished)
      persistConversation(conversationId, character.id, finished)
    } catch (error) {
      setMessages(conversationId, next)
      if (!controller.signal.aborted) setNote(error instanceof Error ? error.message : 'The image failed')
    } finally {
      abortRef.current = null
      setStreaming(false)
      setImageBusy(false)
      refreshUsage()
    }
  }

  async function ask(
    text: string,
    onToken?: (token: string) => void,
    attach?: AiFileAttachment,
    voice = false,
    signal?: AbortSignal,
    cutFrom?: number,
  ): Promise<string> {
    const trimmed = text.trim()
    if (!trimmed && !attach) return ''
    const command = attach ? null : /^\/image(?:\s+([\s\S]*))?$/i.exec(trimmed)
    if (command) {
      await askImage(trimmed, (command[1] || '').trim(), cutFrom)
      return ''
    }
    const character = active
    if (!token) {
      setNote('Sign in to chat with a character.')
      window.dispatchEvent(new Event('plu:open-account'))
      return ''
    }

    const conversationId = openId
    const allHistory = chats[conversationId] || []
    const history = cutFrom !== undefined ? allHistory.slice(0, cutFrom) : allHistory
    const firstReply = !history.some((message) => message.role === 'assistant')
    const next: ChatMessage[] = [...history, { role: 'user', content: trimmed, ...(attach ? { file: attach } : {}) }]
    const at = Date.now()
    setMessages(conversationId, next)
    persistConversation(conversationId, character.id, next)
    setInput('')
    setPendingFile(null)
    setStreaming(true)
    setNote('')

    const controller = new AbortController()
    const abortFromSignal = () => controller.abort()
    if (signal) {
      if (signal.aborted) controller.abort()
      else signal.addEventListener('abort', abortFromSignal, { once: true })
    }
    abortRef.current = controller
    const baseMessages = next
      .map((message) => ({ role: message.role, content: aiContentForMessage(message) }))
      .filter((message) => message.content.trim())
    const system = systemFor(character, firstReply, voice)
    let renamedTitle = ''
    const cleanVisible = (value: string) => cleanReply(stripToolCommands(parseImageCommand(value).text))
    let growing = ''
    let rawAll = ''
    let spoken = ''
    let committed = ''
    const show = (raw: string) => {
      const visible = [committed, cleanVisible(raw)].filter(Boolean).join('\n\n')
      if (visible.length > spoken.length && visible.startsWith(spoken)) {
        onToken?.(visible.slice(spoken.length))
      }
      spoken = visible
      setMessages(conversationId, [...next, { role: 'assistant', content: visible, at }])
    }
    try {
      const apiMessages = [...baseMessages]
      for (let round = 0; ; round += 1) {
        let raw = ''
        await streamChat({
          token,
          model,
          system,
          messages: apiMessages,
          signal: controller.signal,
          onToken: (chunk) => {
            raw += chunk
            growing = raw
            show(raw)
          },
        })
        rawAll = [rawAll, raw].filter(Boolean).join('\n\n')
        const command = parseToolCommand(raw)
        if (!command || controller.signal.aborted || round >= 4) break
        const before = cleanVisible(raw)
        if (before) committed = [committed, before].filter(Boolean).join('\n\n')
        const result = await runTool(
          command.tool,
          command.arg,
          controller.signal,
          rememberFact,
          async (rawTitle: string) => {
            const title = cleanRenameTitle(rawTitle)
            if (!title) throw new Error('Use 1 to 7 words for the chat title.')
            const current = conversations.find((entry) => entry.id === conversationId)?.title ?? ''
            if (title === current) {
              return `This chat is already called "${title}". Continue your reply and do not mention this command.`
            }
            renamedTitle = title
            setConversations((list) => list.map((entry) => (entry.id === conversationId ? { ...entry, title } : entry)))
            await renameConversation(conversationId, title)
            return `Renamed this chat to "${title}". Continue your reply and do not mention this command.`
          },
        )
        apiMessages.push(...(before ? [{ role: 'assistant' as const, content: before }] : []))
        apiMessages.push({ role: 'user' as const, content: result })
        growing = ''
        show('')
      }

      const finalRaw = growing
      const finalVisible = [committed, cleanVisible(finalRaw)].filter(Boolean).join('\n\n')
      if (finalVisible.length > spoken.length && finalVisible.startsWith(spoken)) {
        onToken?.(finalVisible.slice(spoken.length))
      }
      spoken = finalVisible
      setMessages(conversationId, [...next, { role: 'assistant', content: finalVisible, at }])
      const aiTitle = firstReply ? cleanTitle(parseTitle(rawAll).title) : ''
      const titleOverride = renamedTitle || aiTitle || undefined
      growing = stripToolCommands(finalRaw)

      const { text: replyText, prompt } = parseImageCommand(growing)
      if (!prompt) {
        const followups = voice ? [] : parseFollowups(rawAll).followups
        const finished: ChatMessage[] = [
          ...next,
          { role: 'assistant', content: finalVisible, at, ...(followups.length ? { followups } : {}) },
        ]
        setMessages(conversationId, finished)
        persistConversation(conversationId, character.id, finished, titleOverride)
        return finalVisible
      }

      const replyWithPrefix = [committed, cleanReply(replyText)].filter(Boolean).join('\n\n')
      const said: ChatMessage[] = replyWithPrefix ? [...next, { role: 'assistant', content: replyWithPrefix, at }] : next
      setMessages(conversationId, [...said, { role: 'assistant', content: '', at }])
      setImageBusy(true)
      try {
        const dataUri = await generateImage(prompt, token, controller.signal)
        const image = await saveImage(dataUri)
        const finished: ChatMessage[] = [...said, { role: 'assistant', content: '', image, at }]
        setMessages(conversationId, finished)
        persistConversation(conversationId, character.id, finished, titleOverride)
      } catch (error) {
        if (controller.signal.aborted) {
          setMessages(conversationId, said)
          if (replyText) persistConversation(conversationId, character.id, said, titleOverride)
        } else {
          const finished: ChatMessage[] = [
            ...said,
            {
              role: 'assistant',
              content: `Could not generate that image: ${error instanceof Error ? error.message : 'unknown error'}`,
              at: Date.now(),
            },
          ]
          setMessages(conversationId, finished)
          persistConversation(conversationId, character.id, finished, titleOverride)
        }
      } finally {
        setImageBusy(false)
      }
      return replyWithPrefix
    } catch (error) {
      const clean = [committed, cleanVisible(growing)].filter(Boolean).join('\n\n')
      if (controller.signal.aborted) return clean
      setNote(error instanceof Error ? error.message : 'The reply failed')
      return clean
    } finally {
      signal?.removeEventListener('abort', abortFromSignal)
      abortRef.current = null
      setStreaming(false)
      refreshUsage()
    }
  }

  useEffect(() => {
    if (!prefsLoaded || !charactersReady || streaming) return
    const prompt = initialQuery.trim()
    if (!prompt || sentPrompt.current === prompt) return
    if (!token) {
      void ask(prompt)
      return
    }
    sentPrompt.current = prompt
    void ask(prompt)
  }, [initialQuery, prefsLoaded, charactersReady, streaming, token])

  function stop() {
    abortRef.current?.abort()
    setStreaming(false)
  }

  function stopSpeaking() {
    speechRef.current?.abort()
    speechRef.current = null
    setSpeakingAt(null)
  }

  function regenerate() {
    if (streaming || fileBusy) return
    const history = chats[openId] || []
    let lastUser = -1
    for (let i = history.length - 1; i >= 0; i -= 1) {
      if (history[i].role === 'user') {
        lastUser = i
        break
      }
    }
    if (lastUser < 0) return
    const message = history[lastUser]
    if (!message.content.trim() && !message.file) return
    stopSpeaking()
    setEditingIndex(null)
    void ask(message.content, undefined, message.file, false, undefined, lastUser)
  }

  function startEdit(index: number, value: string) {
    if (streaming || fileBusy) return
    stopSpeaking()
    setEditingIndex(index)
    setInput(value)
    setNote('')
    setPendingFile(null)
    window.requestAnimationFrame(() => {
      const node = textRef.current
      if (!node) return
      node.focus()
      const end = node.value.length
      node.setSelectionRange(end, end)
    })
  }

  function cancelEdit() {
    setEditingIndex(null)
    setInput('')
    setPendingFile(null)
  }

  function speakMessage(index: number, text: string) {
    if (speakingAt === index) {
      stopSpeaking()
      return
    }
    stopSpeaking()
    if (!token) {
      setNote('Sign in to listen to replies.')
      window.dispatchEvent(new Event('plu:open-account'))
      return
    }
    const controller = new AbortController()
    speechRef.current = controller
    setSpeakingAt(index)
    setNote('')
    void speak(text, active.voice, token, controller.signal)
      .catch((error) => {
        if (!controller.signal.aborted) {
          setNote(error instanceof Error ? error.message : 'Could not read that reply.')
        }
      })
      .finally(() => {
        if (speechRef.current === controller) {
          speechRef.current = null
          setSpeakingAt(null)
        }
      })
  }



  function saveCharacter(character: Character) {
    setCharacters((current) => {
      const next = current.some((item) => item.id === character.id)
        ? current.map((item) => (item.id === character.id ? character : item))
        : [...current, character]
      void saveCharacters(next)
      return next
    })
    setActiveId(character.id)
    setEditing(null)
  }

  function deleteCharacter(id: string) {
    setCharacters((current) => {
      const next = current.filter((character) => character.id !== id || character.builtin)
      void saveCharacters(next)
      return next
    })
    setConversations((current) => current.filter((entry) => entry.characterId !== id))
    setChats((current) => {
      const next = { ...current }
      for (const [key, value] of Object.entries(next)) {
        if (conversations.find((entry) => entry.id === key)?.characterId === id) delete next[key]
      }
      return next
    })
    if (activeId === id) startChat(DEFAULT_CHARACTERS[0].id)
    setEditing(null)
  }

  function submit() {
    if (streaming || fileBusy) return
    if (!input.trim() && !pendingFile) return
    if (editingIndex !== null) {
      const index = editingIndex
      const original = messages[index]
      setEditingIndex(null)
      void ask(input, undefined, pendingFile ?? original?.file, false, undefined, index)
      return
    }
    void ask(input, undefined, pendingFile ?? undefined)
  }

  function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!token) {
      setNote('Sign in to upload files.')
      window.dispatchEvent(new Event('plu:open-account'))
      return
    }
    const problem = aiFileError(file)
    if (problem) {
      setNote(problem)
      return
    }
    setNote('')
    setFileBusy(true)
    void saveAiFile(file)
      .then((saved) => setPendingFile(saved))
      .catch((error) => setNote(error instanceof Error ? error.message : 'The file upload failed'))
      .finally(() => setFileBusy(false))
  }

  useEffect(() => {
    let alive = true
    // Build the quickstarts on the client after a short delay so a page
    // refresh loop cannot flood any server with requests.
    const timer = window.setTimeout(() => {
      if (!alive) return
      setQuickstarts(quickstartsFor())
      setQuickstartsReady(true)
    }, QUICKSTART_DELAY_MS)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [activeId])

  const visibleConversations =
    searchHits === null ? conversations : conversations.filter((entry) => searchHits.includes(entry.id))
  const usageLow = Boolean(usage && usage.remaining <= Math.max(2, Math.ceil(usage.max * 0.2)))
  const usageReset = usage?.reset ? resetLabel(usage.reset, usageNow) : ''

  function toggleSidebar() {
    setSidebarOpen((open) => !open)
    setCharacterOpen(false)
    setMoreOpen(false)
  }

  const composer = (
    <>
      {editingIndex !== null && (
        <div className="ai-composer__edit">
          <span>Editing your message</span>
          <button type="button" onClick={cancelEdit}>
            Cancel
          </button>
        </div>
      )}
      {note && <p className="ai-note">{note}</p>}
      <div className="ai-composer">
        <div className="ai-composer__box">
          {pendingFile ? (
            <div className="ai-composer__file-row">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                <path d="M14 3v5h5" />
              </svg>
              <span className="ai-composer__file-name">{pendingFile.name}</span>
              <span className="ai-composer__file-size">{formatFileSize(pendingFile.size)}</span>
              <button
                type="button"
                className="ai-composer__file-remove"
                onClick={() => setPendingFile(null)}
                aria-label={`Remove ${pendingFile.name}`}
                title="Remove file"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
          ) : fileBusy ? (
            <p className="ai-composer__file-status">Uploading file…</p>
          ) : null}
          <textarea
            ref={textRef}
            className="ai-composer__input"
            rows={1}
            value={input}
            placeholder={`Message ${active.name}`}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                submit()
              }
            }}
          />
          <div className="ai-composer__row">
            <div className="ai-composer__side">
              <button
                type="button"
                className="ai-composer__mic"
                onClick={() => fileRef.current?.click()}
                disabled={fileBusy || streaming}
                title="Attach a text file (10 MB max)"
                aria-label="Attach a file"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                </svg>
              </button>
              <input
                ref={fileRef}
                type="file"
                className="ai-composer__file-input"
                accept={AI_FILE_ACCEPT}
                onChange={pickFile}
                tabIndex={-1}
                aria-hidden="true"
              />
              <button
                type="button"
                className="ai-composer__mic"
                onClick={() => {
                  stopSpeaking()
                  setVoiceOpen(true)
                }}
                title="Talk instead"
                aria-label="Talk instead"
              >
                <svg viewBox="0 0 24 24" className="ai-composer__mic-big" aria-hidden="true">
                  <rect x="9" y="3.5" width="6" height="10.5" rx="3" />
                  <path d="M6 11.5a6 6 0 0 0 12 0M12 17.5V21M8.5 21h7" />
                </svg>
              </button>
            </div>
            <div className="ai-composer__side">
              {streaming || speakingAt !== null ? (
                <button
                  type="button"
                  className="ai-composer__send is-stop"
                  onClick={() => {
                    if (streaming) stop()
                    if (speakingAt !== null) stopSpeaking()
                  }}
                  aria-label="Stop"
                  title="Stop"
                >
                  <span />
                </button>
              ) : (
                <button
                  type="button"
                  className="ai-composer__send"
                  onClick={submit}
                  disabled={(!input.trim() && !pendingFile) || fileBusy}
                  aria-label="Send"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 19V5M6 11l6-6 6 6" />
                  </svg>
                </button>
              )}
            </div>
          </div>
        </div>
        <p className="ai-composer__hint">Enter to send · Shift+Enter for a new line · /image makes a picture · Ctrl+K new chat</p>
      </div>
    </>
  )

  return (
    <div className="ai-page">
      <aside
        className={`ai-sidebar${sidebarOpen ? ' is-open' : ''}`}
        aria-label="AI sidebar"
        aria-hidden={!sidebarOpen}
        inert={!sidebarOpen}
      >
        <div className="ai-sidebar__inner">
          <div className="ai-sidebar__brand">
            <CharacterMark character={active} className="ai-sidebar__brand-orb" />
            <span className="ai-sidebar__brand-copy">
              <span className="ai-sidebar__brand-name">{active.name}</span>
              <span className="ai-sidebar__brand-vibe">{active.vibe}</span>
            </span>
            <button
              type="button"
              className="ai-burger is-open"
              onClick={toggleSidebar}
              aria-label="Close sidebar"
              title="Close sidebar"
            >
              <span />
              <span />
              <span />
            </button>
          </div>
          <button type="button" className="ai-new" onClick={() => startChat()}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>New chat</span>
          </button>

          <div className="ai-sidebar__search">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="6.5" />
              <path d="M16 16l4 4" />
            </svg>
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search chats"
              aria-label="Search chats"
            />
          </div>

          <div className="ai-sidebar__scroll">
            <div className="ai-sidebar__head">
              <span className="ai-sidebar__label">Chats</span>
            </div>
            <div className="ai-sidebar__list">
              {visibleConversations.length === 0 ? (
                <p className="ai-sidebar__empty">
                  {conversations.length === 0 ? 'Your chats will show up here.' : 'No chats match your search.'}
                </p>
              ) : (
                visibleConversations.map((conversation) => {
                  const owner = characters.find((character) => character.id === conversation.characterId) || active
                  return (
                    <div
                      key={conversation.id}
                      className={`ai-chat-item${conversation.id === openId ? ' is-active' : ''}`}
                    >
                      <button
                        type="button"
                        className="ai-chat-item__open"
                        onClick={() => openConversation(conversation)}
                      >
                        <CharacterMark character={owner} className="ai-chat-item__orb" />
                        <span className="ai-chat-item__copy">
                          <span className="ai-chat-item__title">{conversation.title}</span>
                          <span className="ai-chat-item__meta">
                            {owner.name} · {when(conversation.updatedAt)}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className="ai-chat-item__delete ai-chat-item__rename"
                        onClick={() => setRenaming(conversation)}
                        title="Rename chat"
                        aria-label={`Rename ${conversation.title}`}
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M4 20h4l9.5-9.5-4-4L4 16z" />
                          <path d="M13.5 6.5l4 4" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="ai-chat-item__delete"
                        onClick={() => setDeleting(conversation)}
                        title="Delete chat"
                        aria-label={`Delete ${conversation.title}`}
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M4 7h16M9 7V5h6v2M6.5 7l1 12.5h9L17.5 7M10 11v5M14 11v5" />
                        </svg>
                      </button>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          <div className="ai-sidebar__foot">
            <div className="ai-current">
              <CharacterMark character={active} className="ai-current__orb" />
              <span className="ai-current__copy">
                <span className="ai-current__label">Chatting with</span>
                <span className="ai-current__name">{active.name}</span>
              </span>
            </div>
            <div className="ai-sidebar__actions">
              <button
                type="button"
                className={`ai-icon-btn${characterOpen ? ' is-active' : ''}`}
                onClick={() => {
                  setCharacterOpen((open) => !open)
                  setMoreOpen(false)
                }}
                title="Characters"
                aria-label="Characters"
                aria-expanded={characterOpen}
              >
                <svg viewBox="0 0 640 512" className="ai-icon-solid" aria-hidden="true">
                  <path d="M74.6 373.2c41.7 36.1 108 82.5 166.1 73.7c6.1-.9 12.1-2.5 18-4.5c-9.2-12.3-17.3-24.4-24.2-35.4c-21.9-35-28.8-75.2-25.9-113.6c-20.6 4.1-39.2 13-54.7 25.4c-6.5 5.2-16.3 1.3-14.8-7c6.4-33.5 33-60.9 68.2-66.3c2.6-.4 5.3-.7 7.9-.8l19.4-131.3c2-13.8 8-32.7 25-45.9C278.2 53.2 310.5 37 363.2 32.2c-.8-.7-1.6-1.4-2.4-2.1C340.6 14.5 288.4-11.5 175.7 5.6S20.5 63 5.7 83.9C0 91.9-.8 102 .6 111.8L24.8 276.1c5.5 37.3 21.5 72.6 49.8 97.2zm87.7-219.6c4.4-3.1 10.8-2 11.8 3.3c.1 .5 .2 1.1 .3 1.6c3.2 21.8-11.6 42-33.1 45.3s-41.5-11.8-44.7-33.5c-.1-.5-.1-1.1-.2-1.6c-.6-5.4 5.2-8.4 10.3-6.7c9 3 18.8 3.9 28.7 2.4s19.1-5.3 26.8-10.8zM261.6 390c29.4 46.9 79.5 110.9 137.6 119.7s124.5-37.5 166.1-73.7c28.3-24.5 44.3-59.8 49.8-97.2l24.2-164.3c1.4-9.8 .6-19.9-5.1-27.9c-14.8-20.9-57.3-61.2-170-78.3S299.4 77.2 279.2 92.8c-7.8 6-11.5 15.4-12.9 25.2L242.1 282.3c-5.5 37.3-.4 75.8 19.6 107.7zM404.5 235.3c-7.7-5.5-16.8-9.3-26.8-10.8s-19.8-.6-28.7 2.4c-5.1 1.7-10.9-1.3-10.3-6.7c.1-.5 .1-1.1 .2-1.6c3.2-21.8 23.2-36.8 44.7-33.5s36.3 23.5 33.1 45.3c-.1 .5-.2 1.1-.3 1.6c-1 5.3-7.4 6.4-11.8 3.3zm136.2 15.5c-1 5.3-7.4 6.4-11.8 3.3c-7.7-5.5-16.8-9.3-26.8-10.8s-19.8-.6-28.7 2.4c-5.1 1.7-10.9-1.3-10.3-6.7c.1-.5 .1-1.1 .2-1.6c3.2-21.8 23.2-36.8 44.7-33.5s36.3 23.5 33.1 45.3c-.1 .5-.2 1.1-.3 1.6zM530 350.2c-19.6 44.7-66.8 72.5-116.8 64.9s-87.1-48.2-93-96.7c-1-8.3 8.9-12.1 15.2-6.7c23.9 20.8 53.6 35.3 87 40.3s66.1 .1 94.9-12.8c7.6-3.4 16 3.2 12.6 10.9z" />
                </svg>
              </button>
              <button
                type="button"
                className="ai-icon-btn"
                onClick={() => {
                  setCharacterOpen(false)
                  setMoreOpen(false)
                  setSettingsOpen(true)
                }}
                title="Settings"
                aria-label="Settings"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
              <button
                type="button"
                className={`ai-icon-btn${moreOpen ? ' is-active' : ''}`}
                onClick={() => {
                  setMoreOpen((open) => !open)
                  setCharacterOpen(false)
                }}
                title="More"
                aria-label="More options"
                aria-expanded={moreOpen}
              >
                <svg viewBox="0 0 24 24" className="ai-icon-dots" aria-hidden="true">
                  <circle cx="5.5" cy="12" r="1.6" />
                  <circle cx="12" cy="12" r="1.6" />
                  <circle cx="18.5" cy="12" r="1.6" />
                </svg>
              </button>
            </div>
            {usage && usage.max > 0 && (
              <div
                className={`ai-usage${usageLow ? ' is-low' : ''}`}
                title={`${usage.remaining} of ${usage.max} AI requests left${
                  usage.reset ? ` · resets ${new Date(usage.reset * 1000).toLocaleString()}` : ''
                }`}
              >
                <div className="ai-usage__head">
                  <span className="ai-usage__label">AI usage</span>
                  <span className="ai-usage__text">
                    {usage.remaining === 0 ? 'None left' : `${usage.remaining} of ${usage.max} left`}
                  </span>
                </div>
                <span className="ai-usage__track">
                  <span
                    className="ai-usage__bar"
                    style={{
                      width: `${Math.max(0, Math.min(100, Math.round((usage.remaining / usage.max) * 100)))}%`,
                    }}
                  />
                </span>
                {(usageReset || usageLow) && (
                  <div className="ai-usage__foot">
                    <span>{usageReset}</span>
                    {usageLow && (
                      <span className="ai-usage__warn">{usage.remaining === 0 ? 'Limit reached' : 'Running low'}</span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>

      {sidebarOpen && characterOpen && (
        <div className="ai-panel" role="dialog" aria-label="Characters">
          <div className="ai-panel__head">
            <span className="ai-panel__title">Characters</span>
            <button
              type="button"
              className="ai-panel__add"
              onClick={() => {
                setCharacterOpen(false)
                setEditing(blankCharacter())
              }}
              title="New character"
              aria-label="New character"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
          </div>
          <div className="ai-panel__list">
            {characters.map((character) => (
              <button
                key={character.id}
                type="button"
                className={`ai-char${character.id === activeId ? ' is-active' : ''}`}
                onClick={() => {
                  startChat(character.id)
                  setCharacterOpen(false)
                }}
                onDoubleClick={() => {
                  setCharacterOpen(false)
                  setEditing(character)
                }}
              >
                <CharacterMark character={character} className="ai-char__orb" />
                <span className="ai-char__copy">
                  <span className="ai-char__name">{character.name}</span>
                  <span className="ai-char__vibe">{character.vibe}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {sidebarOpen && moreOpen && (
        <div className="ai-panel ai-panel--menu" role="menu" aria-label="More options">
          <button
            type="button"
            className="ai-menu__item"
            role="menuitem"
            onClick={() => {
              setMoreOpen(false)
              stopSpeaking()
              setVoiceOpen(true)
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="9.5" y="4" width="5" height="9" rx="2.5" />
              <path d="M6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3" />
            </svg>
            Voice mode
          </button>
          <button
            type="button"
            className="ai-menu__item"
            role="menuitem"
            disabled={messages.length === 0}
            onClick={() => {
              setMoreOpen(false)
              exportChat()
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14" />
            </svg>
            Export as Markdown
          </button>
          <button
            type="button"
            className="ai-menu__item"
            role="menuitem"
            onClick={() => {
              setMoreOpen(false)
              setEditing(blankCharacter())
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
            New character
          </button>
          {!active.builtin && (
            <button
              type="button"
              className="ai-menu__item"
              role="menuitem"
              onClick={() => {
                setMoreOpen(false)
                setEditing(active)
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 20h4l9.5-9.5-4-4L4 16z" />
                <path d="M13.5 6.5l4 4" />
              </svg>
              Edit character
            </button>
          )}
        </div>
      )}
      <main className="ai-main">
        {!sidebarOpen && (
          <button
            type="button"
            className="ai-burger ai-burger--float"
            onClick={toggleSidebar}
            aria-label="Open sidebar"
            aria-expanded={sidebarOpen}
            title="Open sidebar"
          >
            <span />
            <span />
            <span />
          </button>
        )}

        {messages.length === 0 ? (
          <div className="ai-home">
            <div className="ai-home__inner">
              <div className="ai-greeting">
                {who && <p className="ai-greeting__hello">{greeting}</p>}
                <p className="ai-greeting__name">{who ? `${who}.` : greetingLine}</p>
              </div>
              {composer}
              <div className="ai-home__chips" aria-busy={!quickstartsReady}>
                {quickstartsReady
                  ? quickstarts.map((suggestion) => (
                      <button key={suggestion} type="button" className="ai-chip" onClick={() => void ask(suggestion)}>
                        {suggestion}
                      </button>
                    ))
                  : [0, 1, 2].map((slot) => (
                      <span key={slot} className="ai-chip ai-chip--loading" aria-hidden="true" />
                    ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="ai-thread" ref={scrollRef}>
              <div className="ai-thread__inner">
                {messages.map((message, index) => (
                  <article key={`${message.role}-${index}`} className={`ai-msg ai-msg--${message.role}`}>
                    {message.role === 'assistant' && <CharacterMark character={active} className="ai-msg__orb" />}
                    <div className="ai-msg__bubble">
                      {message.role === 'assistant' ? (
                        <>
                          {message.image ? (
                            <GeneratedImage image={message.image} />
                          ) : message.content ? (
                            <LiteMarkdown text={message.content} />
                          ) : (
                            <p className="ai-msg__status">{imageBusy ? 'Generating image…' : '…'}</p>
                          )}
                          {streaming && !message.image && index === messages.length - 1 && <span className="ai-msg__caret" />}
                          {!(streaming && index === messages.length - 1) && (
                            <div className="ai-msg__foot">
                              {message.at && (
                                <time
                                  className="ai-msg__time"
                                  dateTime={new Date(message.at).toISOString()}
                                  title={new Date(message.at).toLocaleString()}
                                >
                                  {clock(message.at)}
                                </time>
                              )}
                              {message.content.trim() && (
                                <button
                                  type="button"
                                  className={`ai-msg__listen${speakingAt === index ? ' is-speaking' : ''}`}
                                  onClick={() => speakMessage(index, message.content)}
                                  aria-label={speakingAt === index ? 'Stop reading' : 'Read reply aloud'}
                                  title={speakingAt === index ? 'Stop reading' : 'Read aloud'}
                                >
                                  {speakingAt === index ? (
                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                      <rect x="7" y="7" width="10" height="10" rx="2" />
                                    </svg>
                                  ) : (
                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
                                      <path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" />
                                    </svg>
                                  )}
                                  <span>{speakingAt === index ? 'Stop' : 'Listen'}</span>
                                </button>
                              )}
                              {index === messages.length - 1 &&
                                !streaming &&
                                !imageBusy &&
                                messages.some((item) => item.role === 'user') && (
                                  <button
                                    type="button"
                                    className="ai-msg__listen"
                                    onClick={regenerate}
                                    aria-label="Try again"
                                    title="Try again"
                                  >
                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                      <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
                                    </svg>
                                    <span>Try again</span>
                                  </button>
                                )}
                            </div>
                          )}
                          {index === messages.length - 1 &&
                            !streaming &&
                            !imageBusy &&
                            message.followups &&
                            message.followups.length > 0 && (
                              <div className="ai-followups">
                                {message.followups.map((question) => (
                                  <button
                                    key={question}
                                    type="button"
                                    className="ai-followups__chip"
                                    onClick={() => void ask(question)}
                                  >
                                    {question}
                                  </button>
                                ))}
                              </div>
                            )}
                        </>
                      ) : (
                        <>
                          {message.file && <UserFileCard file={message.file} />}
                          {message.content && <p>{message.content}</p>}
                          {message.content.trim() && !streaming && !imageBusy && (
                            <div className="ai-msg__foot ai-msg__foot--user">
                              <button
                                type="button"
                                className="ai-msg__listen"
                                onClick={() => startEdit(index, message.content)}
                                aria-label="Edit message"
                                title="Edit message"
                              >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                  <path d="M4 20h4l9.5-9.5-4-4L4 16z" />
                                  <path d="M13.5 6.5l4 4" />
                                </svg>
                                <span>Edit</span>
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </div>

            <div className="ai-composer-dock">{composer}</div>
          </>
        )}
      </main>

      {voiceOpen &&
        createPortal(
          <VoiceMode
            character={active}
            token={token}
            onClose={() => setVoiceOpen(false)}
            onTurn={(text, onToken, signal) => ask(text, onToken, undefined, true, signal)}
          />,
          document.body,
        )}

      {editing && (
        <CharacterDialog
          character={editing}
          onClose={() => setEditing(null)}
          onSave={saveCharacter}
          onDelete={editing.builtin ? undefined : () => deleteCharacter(editing.id)}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete chat?"
          message={`${deleting.title} and its messages will be deleted. This cannot be undone.`}
          confirmLabel="Delete"
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            deleteChat(deleting)
            setDeleting(null)
          }}
        />
      )}

      {renaming && (
        <RenameDialog
          title={renaming.title}
          onCancel={() => setRenaming(null)}
          onSave={(title) => {
            const target = renaming
            setRenaming(null)
            void renameChat(target, title)
          }}
        />
      )}

      {settingsOpen && (
        <SettingsDialog
          model={model}
          onModel={setModel}
          memory={memory}
          onRemoveMemory={removeMemory}
          onClearMemory={clearMemory}
          chatCount={conversations.length}
          customCharacterCount={characters.filter((character) => !character.builtin).length}
          onDeleteAll={deleteAllData}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  )
}

function normalizeText(raw: string): string {
  return raw
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '')
    .replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, ' ')
}

function parseImageCommand(raw: string): { text: string; prompt: string } {
  const clean = normalizeText(raw)
  const match =
    /(^|\n)[ \t]*(?:>[ \t]*)?(?:[-*][ \t]+)?(?:\*\*|__|`)?[ \t]*\/image(?!\w)(?:\*\*|__|`)?(?:[ \t]*:)?[ \t]*(?:(?:\*\*|__|`)?[ \t]+)?([^\n]*?)[ \t]*(?:\*\*|__|`)?[ \t]*(?=\r?\n|$)/i.exec(
      clean,
    )
  if (!match) return { text: raw, prompt: '' }
  const prompt = (match[2] || '').replace(/(?:\*\*|__|`)+$/, '').trim()
  const before = clean.slice(0, match.index).replace(/\s+$/, '')
  const after = clean.slice(match.index + match[0].length).replace(/^\r?\n/, '').replace(/^\s+/, '')
  const text = [before, after].filter(Boolean).join('\n')
  return { text, prompt }
}

function cleanMemory(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const fact = item.replace(/\s+/g, ' ').trim().slice(0, MEMORY_FACT_LIMIT)
    if (fact.length < 2) continue
    const key = fact.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(fact)
    if (out.length >= MEMORY_COUNT_LIMIT) break
  }
  return out
}

function profilePrompt(user: CloudUser | null, bio: string, usage: AIUsage | null): string {
  if (!user) return ''
  const lines: string[] = []
  const name = user.displayName.replace(/\s+/g, ' ').trim()
  if (name) lines.push(`- Name: ${name}`)
  if (user.email) lines.push(`- Email: ${user.email}`)
  const cleanBio = bio.replace(/\s+/g, ' ').trim().slice(0, 300)
  if (cleanBio) lines.push(`- Bio: ${cleanBio}`)
  if (usage) {
    // This reply uses one message, so report the count after it is sent.
    const left = Math.max(0, usage.remaining - 1)
    const used = typeof usage.used === 'number' ? usage.used + 1 : usage.max - left
    const reset = usage.reset
      ? ` The window resets at ${new Date(usage.reset * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} local time.`
      : ''
    lines.push(`- AI chat messages: ${used} of ${usage.max} used, ${left} left in this 12-hour window.${reset}`)
  }
  if (!lines.length) return ''
  return `## About the user\n\n${PROFILE_GUIDE}\n\n${lines.join('\n')}`
}

function memoryPrompt(facts: string[]): string {
  if (!facts.length) return `## Memory\n\n${MEMORY_GUIDE}`
  const lines: string[] = []
  let used = 0
  for (let i = facts.length - 1; i >= 0; i -= 1) {
    const line = `- ${facts[i]}`
    if (used + line.length > MEMORY_PROMPT_CHARS) break
    lines.push(line)
    used += line.length + 1
  }
  lines.reverse()
  return `## Memory\n\nFacts saved from earlier chats about the user. Use them when they help:\n${lines.join('\n')}\n\n${MEMORY_GUIDE}`
}

function resetLabel(resetSeconds: number, now: number): string {
  const remainingMs = resetSeconds * 1000 - now
  if (remainingMs <= 0) return 'Resets soon'
  const minutes = Math.ceil(remainingMs / 60_000)
  if (minutes < 60) return `Resets in ${minutes}m`
  const totalHours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (totalHours >= 24) {
    const days = Math.floor(totalHours / 24)
    const hours = totalHours % 24
    return hours ? `Resets in ${days}d ${hours}h` : `Resets in ${days}d`
  }
  return rest ? `Resets in ${totalHours}h ${rest}m` : `Resets in ${totalHours}h`
}

function parseFollowups(raw: string): { text: string; followups: string[] } {
  const match = /(^|\n)[ \t]*\[FOLLOWUPS:[ \t]*([^\]\n]+?)[ \t]*\][ \t]*(?=\r?\n|$)/i.exec(raw)
  if (!match) return { text: raw, followups: [] }
  const before = raw.slice(0, match.index).replace(/\s+$/, '')
  const after = raw.slice(match.index + match[0].length).replace(/^\s+/, '')
  const followups = match[2]
    .split('|')
    .map((item) =>
      item
        .replace(/^[\s"'“”‘’\-]+|[\s"'“”‘’\-]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 100),
    )
    .filter(Boolean)
    .slice(0, 3)
  return { text: [before, after].filter(Boolean).join('\n\n').trim(), followups: followups.length >= 2 ? followups : [] }
}

function parseTitle(raw: string): { text: string; title: string } {
  const match = /(^|\n)[ \t]*\[TITLE:[ \t]*([^\]\n]+?)[ \t]*\][ \t]*(?=\r?\n|$)/i.exec(raw)
  if (!match) return { text: raw, title: '' }
  const before = raw.slice(0, match.index).replace(/\s+$/, '')
  const after = raw.slice(match.index + match[0].length).replace(/^\s+/, '')
  return { text: [before, after].filter(Boolean).join('\n\n').trim(), title: match[2] }
}

function cleanRenameTitle(raw: string): string {
  const words = raw
    .replace(/[\[\]`*_#]/g, '')
    .replace(/^[\s"'“”‘’]+|[\s"'“”‘’.!?,:;-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  if (!words.length) return ''
  return words.slice(0, 7).join(' ').slice(0, 52).trim()
}

function cleanTitle(raw: string): string {
  const words = raw
    .replace(/[\[\]`*_#]/g, '')
    .replace(/^[\s"'“”‘’]+|[\s"'“”‘’.!?,:;-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  if (words.length < 2) return ''
  return words.slice(0, 7).join(' ').slice(0, 52).trim()
}

function cleanReply(text: string): string {
  const { text: withoutTitle } = parseTitle(text)
  const { text: withoutFollowups } = parseFollowups(withoutTitle)
  const partial = /(^|\n)[ \t]*\[(?:TITLE|FOLLOWUPS)[^\n]*$/i.exec(withoutFollowups)
  return (partial ? withoutFollowups.slice(0, partial.index) : withoutFollowups).trim()
}

async function adoptLegacyChats(characters: Character[]): Promise<ConversationSummary[]> {
  const adopted: ConversationSummary[] = []
  for (const character of characters) {
    const messages = await loadChat(character.id)
    if (!messages.length) continue
    const summary = await saveConversation({
      id: `t_${character.id}`,
      characterId: character.id,
      title: titleFor(messages),
      updatedAt: Date.now(),
      messages,
    })
    if (summary) adopted.push(summary)
  }
  return adopted
}

function UserFileCard({ file }: { file: AiFileAttachment }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function download() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const blob = await loadAiFile(file)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = file.name || 'file'
      link.rel = 'noopener'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load that file.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ai-msg__file">
      <span className="ai-msg__file-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
        </svg>
      </span>
      <span className="ai-msg__file-copy">
        <span className="ai-msg__file-name">{file.name}</span>
        <span className={`ai-msg__file-meta${error ? ' is-error' : ''}`}>
          {error || formatFileSize(file.size)}
        </span>
      </span>
      <button
        type="button"
        className="ai-msg__file-download"
        onClick={() => void download()}
        disabled={busy}
        aria-label={busy ? 'Loading file' : `Download ${file.name}`}
        title={`Download ${file.name}`}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14" />
        </svg>
      </button>
    </div>
  )
}

const imageCache = new Map<string, Promise<string>>()

function cachedImage(image: ImageAttachment): Promise<string> {
  let pending = imageCache.get(image.id)
  if (!pending) {
    pending = loadImage(image).catch((error) => {
      imageCache.delete(image.id)
      throw error
    })
    imageCache.set(image.id, pending)
  }
  return pending
}

function downloadFilename() {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
  return `stelena-image-${stamp}.jpg`
}

function GeneratedImage({ image }: { image: ImageAttachment }) {
  const [src, setSrc] = useState('')
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let alive = true
    setSrc('')
    setFailed(false)
    void cachedImage(image)
      .then((url) => {
        if (alive) setSrc(url)
      })
      .catch(() => {
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [image.id])

  // Keep the viewer mounted for its short close animation, then remove it.
  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(() => {
      setOpen(false)
      setClosing(false)
    }, 180)
    return () => window.clearTimeout(timer)
  }, [closing])

  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setClosing(true)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open])

  if (failed) return <p className="ai-msg__status">Could not load this image.</p>
  if (!src) return <p className="ai-msg__status">Loading image…</p>

  function download() {
    const link = document.createElement('a')
    link.href = src
    link.download = downloadFilename()
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  return (
    <>
      <button
        type="button"
        className="ai-msg__image-button"
        onClick={() => setOpen(true)}
        aria-label="Open image in full size"
        title="Click to enlarge"
      >
        <img className="ai-msg__image" src={src} alt="Generated image" />
      </button>
      {open &&
        createPortal(
          <div
            className={`ai-image-viewer${closing ? ' is-closing' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label="Image viewer"
            onClick={(event) => {
              if (event.target === event.currentTarget) setClosing(true)
            }}
          >
            <div className="ai-image-viewer__bar">
              <button
                type="button"
                className="ai-image-viewer__btn"
                onClick={download}
                title="Download image"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 4v11" />
                  <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
                  <path d="M5 19h14" />
                </svg>
                Download
              </button>
              <button
                ref={closeRef}
                type="button"
                className="ai-image-viewer__btn ai-image-viewer__btn--close"
                onClick={() => setClosing(true)}
                aria-label="Close image viewer"
                title="Close"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            <img
              className="ai-image-viewer__image"
              src={src}
              alt="Generated image"
              onClick={(event) => event.stopPropagation()}
            />
          </div>,
          document.body,
        )}
    </>
  )
}

function when(timestamp: number) {
  if (!timestamp) return 'just now'
  const minutes = Math.floor((Date.now() - timestamp) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function clock(timestamp: number) {
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function blankCharacter(): Character {
  return {
    id: newCharacterId(),
    name: '',
    emoji: '✦',
    hue: 268,
    vibe: '',
    prompt: '',
    voice: 'hannah',
  }
}

function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  title: string
  message: string
  confirmLabel: string
  onCancel: () => void
  onConfirm: () => void
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  return (
    <div
      className="ai-dialog"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <div className="ai-dialog__panel ai-dialog__panel--confirm">
        <div className="ai-confirm">
          <h2>{title}</h2>
          <p>{message}</p>
          <div className="ai-confirm__actions">
            <button type="button" className="ai-dialog__ghost" onClick={onCancel} autoFocus>
              Cancel
            </button>
            <button type="button" className="ai-dialog__save" onClick={onConfirm}>
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function RenameDialog({
  title,
  onCancel,
  onSave,
}: {
  title: string
  onCancel: () => void
  onSave: (title: string) => void
}) {
  const [value, setValue] = useState(title)
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onCancel()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  const clean = value.replace(/\s+/g, ' ').trim()

  return (
    <div
      className="ai-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Rename chat"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
    >
      <div className="ai-dialog__panel ai-dialog__panel--confirm">
        <form
          className="ai-confirm"
          onSubmit={(event) => {
            event.preventDefault()
            if (clean) onSave(clean)
          }}
        >
          <h2>Rename chat</h2>
          <label className="ai-field">
            <span>Chat title</span>
            <input
              value={value}
              maxLength={CHAT_TITLE_LIMIT}
              autoFocus
              placeholder="Chat title"
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
          <div className="ai-confirm__actions">
            <button type="button" className="ai-dialog__ghost" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="ai-dialog__save" disabled={!clean}>
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function SettingsDialog({
  model,
  onModel,
  memory,
  onRemoveMemory,
  onClearMemory,
  chatCount,
  customCharacterCount,
  onDeleteAll,
  onClose,
}: {
  model: ChatModel
  onModel: (model: ChatModel) => void
  memory: string[]
  onRemoveMemory: (index: number) => void
  onClearMemory: () => void
  chatCount: number
  customCharacterCount: number
  onDeleteAll: () => Promise<void>
  onClose: () => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  async function removeAll() {
    if (busy) return
    setBusy(true)
    try {
      await onDeleteAll()
      setConfirming(false)
      setDone(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="ai-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="ai-dialog__panel">
        <div className="ai-dialog__body">
          <header className="ai-dialog__head">
            <span className="ai-dialog__orb ai-set__orb" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            </span>
            <h2>Settings</h2>
            <button type="button" className="ai-dialog__close" onClick={onClose} aria-label="Close">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>

          <section className="ai-set__group">
            <h3>AI model</h3>
            <div className="ai-set__models" role="radiogroup" aria-label="AI model">
              {CHAT_MODELS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="radio"
                  aria-checked={entry.id === model}
                  className={`ai-set__model${entry.id === model ? ' is-active' : ''}`}
                  onClick={() => onModel(entry.id)}
                >
                  <span className="ai-set__model-copy">
                    <span className="ai-set__model-name">{entry.label}</span>
                    <span className="ai-set__model-hint">{entry.hint}</span>
                  </span>
                  {entry.id === model && (
                    <svg className="ai-set__tick" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  )}
                </button>
              ))}
            </div>
          </section>

          <section className="ai-set__group">
            <h3>AI memory</h3>
            {memory.length === 0 ? (
              <p className="ai-set__text">Facts you ask the AI to remember show up here.</p>
            ) : (
              <>
                <ul className="ai-set__memory">
                  {memory.map((fact, index) => (
                    <li key={`${index}-${fact}`}>
                      <span>{fact}</span>
                      <button
                        type="button"
                        className="ai-set__memory-remove"
                        onClick={() => onRemoveMemory(index)}
                        aria-label={`Remove memory: ${fact}`}
                        title="Remove"
                      >
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M6 6l12 12M18 6L6 18" />
                        </svg>
                      </button>
                    </li>
                  ))}
                </ul>
                <button type="button" className="ai-set__cancel" onClick={onClearMemory}>
                  Clear memory
                </button>
              </>
            )}
          </section>

          <section className="ai-set__group">
            <h3>Data</h3>
            <p className="ai-set__text">
              {chatCount} chat{chatCount === 1 ? '' : 's'}, {customCharacterCount} custom character
              {customCharacterCount === 1 ? '' : 's'} and {memory.length} {memory.length === 1 ? 'memory' : 'memories'}{' '}
              saved to your account.
            </p>
            {done ? (
              <p className="ai-set__done">All chats, custom characters, AI memory and AI preferences were deleted.</p>
            ) : confirming ? (
              <div className="ai-set__confirm">
                <p className="ai-set__text">
                  This deletes every chat, every custom character, your AI memory and your AI preferences. This cannot
                  be undone.
                </p>
                <div className="ai-set__confirm-row">
                  <button type="button" className="ai-set__cancel" onClick={() => setConfirming(false)} disabled={busy}>
                    Cancel
                  </button>
                  <button type="button" className="ai-set__danger" onClick={() => void removeAll()} disabled={busy}>
                    {busy ? 'Deleting…' : 'Delete everything'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="ai-set__danger"
                onClick={() => setConfirming(true)}
                disabled={chatCount === 0 && customCharacterCount === 0 && memory.length === 0}
              >
                Delete all data
              </button>
            )}
          </section>

          <footer className="ai-dialog__foot">
            <button type="button" className="ai-dialog__save" onClick={onClose}>
              Done
            </button>
          </footer>
        </div>
      </div>
    </div>
  )
}

function CharacterDialog({
  character,
  onClose,
  onSave,
  onDelete,
}: {
  character: Character
  onClose: () => void
  onSave: (character: Character) => void
  onDelete?: () => void
}) {
  const [draft, setDraft] = useState<Character>(character)
  const isNew = !character.name

  function update<K extends keyof Character>(key: K, value: Character[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
  }

  return (
    <div
      className="ai-dialog"
      role="dialog"
      aria-modal="true"
      aria-label={isNew ? 'New character' : 'Edit character'}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="ai-dialog__panel">
        <div className="ai-dialog__body">
        <header className="ai-dialog__head">
          <CharacterMark character={draft} className="ai-dialog__orb" />
          <h2>{isNew ? 'New character' : draft.name}</h2>
          <button type="button" className="ai-dialog__close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        <label className="ai-field">
          <span>Name</span>
          <input
            value={draft.name}
            maxLength={32}
            placeholder="e.g. Juniper"
            onChange={(event) => update('name', event.target.value)}
          />
        </label>

        <label className="ai-field">
          <span>Vibe</span>
          <input
            value={draft.vibe}
            maxLength={40}
            placeholder="One line, shown under the name"
            onChange={(event) => update('vibe', event.target.value)}
          />
        </label>

        <label className="ai-field">
          <span>Personality</span>
          <textarea
            rows={4}
            value={draft.prompt}
            placeholder="How they think, speak and what they refuse to do. This becomes the system prompt."
            onChange={(event) => update('prompt', event.target.value)}
          />
        </label>

        <div className="ai-dialog__row">
          <div className="ai-field ai-field--voices">
            <span>Voice</span>
            <div className="ai-voices">
              {VOICES.map((voice) => (
                <button
                  key={voice.id}
                  type="button"
                  className={`ai-voice${draft.voice === voice.id ? ' is-active' : ''}`}
                  onClick={() => update('voice', voice.id as VoiceId)}
                >
                  {voice.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <footer className="ai-dialog__foot">
          {onDelete && (
            <button type="button" className="ai-dialog__delete" onClick={onDelete}>
              Delete
            </button>
          )}
          <button type="button" className="ai-dialog__ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="ai-dialog__save"
            disabled={!draft.name.trim() || !draft.prompt.trim()}
            onClick={() =>
              onSave({
                ...draft,
                name: draft.name.trim().slice(0, 32),
                emoji: (draft.emoji || '✦').slice(0, 2),
                vibe: draft.vibe.trim() || 'Custom character',
                prompt: draft.prompt.trim(),
              })
            }
          >
            {isNew ? 'Create' : 'Save'}
          </button>
        </footer>
        </div>
      </div>
    </div>
  )
}
