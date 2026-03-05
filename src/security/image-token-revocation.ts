const UUID_TOKEN_STRICT_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_TOKEN_CANDIDATE_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

type OcrClientOptions = {
  apiKey?: string;
  slackBotToken?: string;
  endpoint?: string;
  model?: string;
  fetchImpl?: typeof fetch;
};

type RevokerClientOptions = {
  endpoint?: string;
  submitter?: string;
  fetchImpl?: typeof fetch;
};

type OcrResponse = {
  pages?: Array<{ markdown?: string }>;
};

type Logger = {
  debug: (message: string, ...args: unknown[]) => void;
  warn: (message: string, ...args: unknown[]) => void;
  error: (message: string, ...args: unknown[]) => void;
};

type ScanMessageOptions = {
  channelId: string;
  messageTs: string;
  threadTs?: string;
  imageUrls: string[];
  logger: Logger;
};

function parseJsonResponse<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function maskToken(token: string): string {
  if (token.length <= 12) {
    return "[redacted]";
  }

  return `${token.slice(0, 8)}...${token.slice(-4)}`;
}

export function extractUuidTokens(text: string): string[] {
  const matches = text.match(UUID_TOKEN_CANDIDATE_REGEX) ?? [];
  const unique = new Set<string>();

  for (const candidate of matches) {
    if (UUID_TOKEN_STRICT_REGEX.test(candidate)) {
      unique.add(candidate);
    }
  }

  return Array.from(unique);
}

export class HackClubOcrClient {
  private readonly endpoint: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly apiKey: string;
  private readonly slackBotToken: string;

  constructor(options: OcrClientOptions) {
    this.endpoint = options.endpoint ?? "https://ai.hackclub.com/proxy/v1/ocr";
    this.model = options.model ?? "mistral-ocr-latest";
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.apiKey = options.apiKey?.trim() ?? "";
    this.slackBotToken = options.slackBotToken?.trim() ?? "";
  }

  get isEnabled(): boolean {
    return this.apiKey.length > 0;
  }

  async extractMarkdown(imageUrl: string): Promise<string> {
    if (!this.isEnabled) {
      return "";
    }

    try {
      return await this.runOcrRequest(imageUrl);
    } catch (error) {
      if (!this.isSlackFileUrl(imageUrl) || this.slackBotToken.length === 0) {
        throw error;
      }
    }

    const dataUrl = await this.convertSlackImageToDataUrl(imageUrl);
    return this.runOcrRequest(dataUrl);
  }

  private async runOcrRequest(imageUrl: string): Promise<string> {
    const response = await this.fetchImpl(this.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.model,
        document: {
          type: "image_url",
          image_url: imageUrl,
        },
      }),
    });

    const bodyText = await response.text();
    if (!response.ok) {
      throw new Error(`OCR request failed (${response.status}): ${bodyText.slice(0, 400)}`);
    }

    const parsed = parseJsonResponse<OcrResponse>(bodyText);
    if (!parsed?.pages || parsed.pages.length === 0) {
      return "";
    }

    return parsed.pages
      .map((page) => (typeof page?.markdown === "string" ? page.markdown : ""))
      .filter((pageText) => pageText.length > 0)
      .join("\n");
  }

  private isSlackFileUrl(imageUrl: string): boolean {
    try {
      const url = new URL(imageUrl);
      return /(^|\.)slack\.com$/i.test(url.hostname);
    } catch {
      return false;
    }
  }

  private async convertSlackImageToDataUrl(imageUrl: string): Promise<string> {
    const response = await this.fetchImpl(imageUrl, {
      headers: {
        Authorization: `Bearer ${this.slackBotToken}`,
      },
    });

    if (!response.ok) {
      const bodyText = await response.text();
      throw new Error(
        `Slack image download failed (${response.status}): ${bodyText.slice(0, 400)}`,
      );
    }

    const mimeType = response.headers.get("content-type")?.split(";")[0] ?? "image/png";
    const buffer = Buffer.from(await response.arrayBuffer());
    const base64 = buffer.toString("base64");
    return `data:${mimeType};base64,${base64}`;
  }
}

export class RevokerClient {
  private readonly endpoint: string;
  private readonly submitter: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: RevokerClientOptions = {}) {
    this.endpoint = options.endpoint ?? "https://revoke.hackclub.com/api/v1/revocations";
    this.submitter = options.submitter ?? "mason-helpbot";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async revoke(token: string, comment: string): Promise<void> {
    const response = await this.fetchImpl(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        token,
        submitter: this.submitter,
        comment,
      }),
    });

    if (response.status === 201) {
      return;
    }

    const bodyText = await response.text();
    throw new Error(`Revoker request failed (${response.status}): ${bodyText.slice(0, 400)}`);
  }
}

export class ImageTokenRevocationService {
  private readonly disabledLogged = new WeakSet<Logger>();

  constructor(
    private readonly options: {
      ocrClient: HackClubOcrClient;
      revokerClient: RevokerClient;
    },
  ) {}

  async scanMessage(options: ScanMessageOptions): Promise<void> {
    if (options.imageUrls.length === 0) {
      return;
    }

    if (!this.options.ocrClient.isEnabled) {
      if (!this.disabledLogged.has(options.logger)) {
        options.logger.warn(
          "OCR is disabled: set HACKCLUB_AI_API_KEY to scan uploaded images for tokens.",
        );
        this.disabledLogged.add(options.logger);
      }
      return;
    }

    const detectedTokens = new Set<string>();

    for (const imageUrl of options.imageUrls) {
      try {
        const markdown = await this.options.ocrClient.extractMarkdown(imageUrl);
        for (const token of extractUuidTokens(markdown)) {
          detectedTokens.add(token);
        }
      } catch (error) {
        options.logger.warn(`OCR failed for image URL ${imageUrl}`, error);
      }
    }

    if (detectedTokens.size === 0) {
      return;
    }

    const locationLabel = options.threadTs
      ? `thread ${options.threadTs} (message ${options.messageTs})`
      : `message ${options.messageTs}`;

    for (const token of detectedTokens) {
      try {
        await this.options.revokerClient.revoke(
          token,
          `Found via OCR in Slack help channel ${options.channelId}, ${locationLabel}`,
        );
        options.logger.debug(
          `Submitted token ${maskToken(token)} to revoker from channel ${options.channelId}.`,
        );
      } catch (error) {
        options.logger.error(
          `Failed revoker submission for token ${maskToken(token)} from channel ${options.channelId}.`,
          error,
        );
      }
    }
  }
}
