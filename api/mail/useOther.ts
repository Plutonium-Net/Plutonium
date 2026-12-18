// DummyInbox client — https://dummyinbox.com/api
// usage:
//   const box = await createMailbox();
//   const msg = await box.waitForMessage({ from: "noreply@example.com" });

const BASE_URL = "https://dummyinbox.com/api/v1";

export interface Domain {
  id: string;
  domain: string;
  isActive: boolean;
  isPrivate: boolean;
}

export interface Address {
  address: string;
  name: string;
}

export interface MessageSummary {
  id: string;
  from: Address;
  to: Address[];
  subject: string;
  intro: string;
  createdAt: string;
}

export interface Message extends MessageSummary {
  text: string;
  html: string[];
}

export interface WaitOptions {
  from?: string;
  subject?: string | RegExp;
  filter?: (msg: MessageSummary) => boolean;
  timeout?: number;
  interval?: number;
}

export class MailError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = "MailError";
  }
}

interface DummyInboxSummary {
  id: string;
  from: string;
  fromName: string | null;
  to: string[];
  subject: string;
  snippet: string;
  receivedAt: string;
}

interface DummyInboxMessage extends DummyInboxSummary {
  text?: string;
  html?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
  retries = 3,
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(BASE_URL + path, {
    method: init.method ?? "GET",
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });

  if ((res.status === 429 || res.status >= 500) && retries > 0) {
    await sleep(1000);
    return request<T>(path, init, retries - 1);
  }

  if (!res.ok) {
    const body = await res.json().catch(() => undefined);
    const detail =
      (body as { error?: string; message?: string } | undefined)?.error ??
      (body as { message?: string } | undefined)?.message ??
      res.statusText;
    throw new MailError(
      `dummyinbox ${init.method ?? "GET"} ${path} failed (${res.status}): ${detail}`,
      res.status,
      body,
    );
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function mapSummary(msg: DummyInboxSummary): MessageSummary {
  return {
    id: msg.id,
    from: { address: msg.from, name: msg.fromName ?? "" },
    to: msg.to.map((address) => ({ address, name: "" })),
    subject: msg.subject,
    intro: msg.snippet,
    createdAt: msg.receivedAt,
  };
}

function mapMessage(msg: DummyInboxMessage): Message {
  return {
    ...mapSummary(msg),
    text: msg.text ?? "",
    html: msg.html ? [msg.html] : [],
  };
}

export async function getDomains(): Promise<Domain[]> {
  const data = await request<{ domains?: string[] }>("/domains");
  return (data.domains ?? []).map((domain) => ({
    id: domain,
    domain,
    isActive: true,
    isPrivate: false,
  }));
}

export class Mailbox {
  constructor(public readonly address: string) {}

  async messages(waitSeconds?: number): Promise<MessageSummary[]> {
    const query = waitSeconds ? `?wait=${waitSeconds}` : "";
    const data = await request<{ messages?: DummyInboxSummary[] }>(
      `/inboxes/${encodeURIComponent(this.address)}/messages${query}`,
    );
    return (data.messages ?? []).map(mapSummary);
  }

  async read(id: string): Promise<Message> {
    const data = await request<{ message: DummyInboxMessage }>(
      `/inboxes/${encodeURIComponent(this.address)}/messages/${encodeURIComponent(id)}`,
    );
    return mapMessage(data.message);
  }

  async waitForMessage(opts: WaitOptions = {}): Promise<Message> {
    const { timeout = 60_000, interval = 3_000 } = opts;
    const deadline = Date.now() + timeout;

    while (Date.now() < deadline) {
      const remaining = deadline - Date.now();
      const waitSeconds = Math.min(30, Math.max(1, Math.ceil(remaining / 1000)));
      const started = Date.now();
      const match = (await this.messages(waitSeconds)).find((m) => matches(m, opts));
      if (match) return this.read(match.id);
      // If the server answered immediately, avoid a tight polling loop.
      if (Date.now() - started < 500) {
        await sleep(Math.min(interval, Math.max(0, deadline - Date.now())));
      }
    }

    throw new MailError(`no matching message for ${this.address} within ${timeout}ms`, 408);
  }
}

function matches(msg: MessageSummary, opts: WaitOptions): boolean {
  if (opts.from && msg.from.address.toLowerCase() !== opts.from.toLowerCase()) return false;
  if (opts.subject) {
    const ok =
      typeof opts.subject === "string" ? msg.subject.includes(opts.subject) : opts.subject.test(msg.subject);
    if (!ok) return false;
  }
  return opts.filter ? opts.filter(msg) : true;
}

export interface CreateMailboxOptions {
  username?: string;
  domain?: string;
  password?: string;
}

export async function createMailbox(opts: CreateMailboxOptions = {}): Promise<Mailbox> {
  const data = await request<{ address: string }>("/inboxes", {
    method: "POST",
    body: opts.domain ? { domain: opts.domain } : {},
  });
  if (!data.address) throw new MailError("dummyinbox returned no address", 503);
  return new Mailbox(data.address);
}
