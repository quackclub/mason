export type UserMessageEvent = {
  type: "message";
  channel: string;
  user: string;
  text: string;
  ts: string;
  thread_ts?: string;
  subtype?: string;
  bot_id?: string;
};

const IMAGE_FILE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "tif",
  "tiff",
  "avif",
  "heic",
  "heif",
  "svg",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function isImageFile(file: Record<string, unknown>): boolean {
  const mimetype = readString(file.mimetype)?.toLowerCase();
  if (mimetype?.startsWith("image/")) {
    return true;
  }

  const filetype = readString(file.filetype)?.toLowerCase();
  if (filetype && IMAGE_FILE_EXTENSIONS.has(filetype)) {
    return true;
  }

  const name = readString(file.name)?.toLowerCase() ?? "";
  const extension = name.split(".").pop();
  return typeof extension === "string" && IMAGE_FILE_EXTENSIONS.has(extension);
}

function pickImageFileUrl(file: Record<string, unknown>): string | null {
  const candidates = [
    readString(file.url_private_download),
    readString(file.url_private),
    readString(file.permalink_public),
    readString(file.external_url),
    readString(file.permalink),
  ];

  for (const candidate of candidates) {
    if (candidate && isHttpUrl(candidate)) {
      return candidate;
    }
  }

  return null;
}

function addUniqueUrl(urls: Set<string>, candidate: unknown): void {
  const value = readString(candidate);
  if (value && isHttpUrl(value)) {
    urls.add(value);
  }
}

export function extractMessageImageUrls(event: Record<string, unknown>): string[] {
  const urls = new Set<string>();

  const files = Array.isArray(event.files) ? event.files : [];
  for (const file of files) {
    if (!isRecord(file) || !isImageFile(file)) {
      continue;
    }

    const imageUrl = pickImageFileUrl(file);
    if (imageUrl) {
      urls.add(imageUrl);
    }
  }

  const blocks = Array.isArray(event.blocks) ? event.blocks : [];
  for (const block of blocks) {
    if (!isRecord(block)) {
      continue;
    }

    if (block.type === "image") {
      addUniqueUrl(urls, block.image_url);
    }
  }

  const attachments = Array.isArray(event.attachments) ? event.attachments : [];
  for (const attachment of attachments) {
    if (!isRecord(attachment)) {
      continue;
    }

    addUniqueUrl(urls, attachment.image_url);
  }

  return Array.from(urls);
}

export function toUserMessageEvent(event: Record<string, unknown>): UserMessageEvent | null {
  if (event.type !== "message") {
    return null;
  }

  const channel = event.channel;
  const user = event.user;
  const text = typeof event.text === "string" ? event.text : "";
  const ts = event.ts;

  if (typeof channel !== "string" || typeof user !== "string" || typeof ts !== "string") {
    return null;
  }

  const subtype = typeof event.subtype === "string" ? event.subtype : undefined;
  const botId = typeof event.bot_id === "string" ? event.bot_id : undefined;

  const allowedSubtypes = new Set(["file_share"]);
  if (botId || (subtype && !allowedSubtypes.has(subtype))) {
    return null;
  }

  let resolvedText = text;
  if (subtype === "file_share" && !text.trim()) {
    const files = Array.isArray(event.files) ? event.files : [];
    const first = files[0] as Record<string, unknown> | undefined;
    const fileLabel =
      typeof first?.title === "string"
        ? first.title
        : typeof first?.name === "string"
          ? first.name
          : "a file";
    resolvedText = `Shared ${fileLabel}`;
  }

  return {
    type: "message",
    channel,
    user,
    text: resolvedText,
    ts,
    thread_ts: typeof event.thread_ts === "string" ? event.thread_ts : undefined,
  };
}
