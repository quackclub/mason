import { describe, expect, it } from "bun:test";

import { extractMessageImageUrls, toUserMessageEvent } from "../src/slack/message-types";

describe("toUserMessageEvent", () => {
  it("keeps file_share messages and provides fallback text", () => {
    const message = toUserMessageEvent({
      type: "message",
      channel: "C123",
      user: "U123",
      ts: "123.456",
      subtype: "file_share",
      text: "",
      files: [{ title: "Screenshot.png" }],
    });

    expect(message).toEqual({
      type: "message",
      channel: "C123",
      user: "U123",
      ts: "123.456",
      text: "Shared Screenshot.png",
      thread_ts: undefined,
    });
  });
});

describe("extractMessageImageUrls", () => {
  it("extracts image URLs from files, image blocks, and attachments", () => {
    const urls = extractMessageImageUrls({
      files: [
        {
          mimetype: "image/png",
          url_private_download: "https://files.slack.com/files-pri/T123/F123/example.png",
        },
        {
          mimetype: "application/pdf",
          url_private_download: "https://files.slack.com/files-pri/T123/F124/example.pdf",
        },
      ],
      blocks: [
        {
          type: "image",
          image_url: "https://cdn.example.com/inline.png",
        },
      ],
      attachments: [
        {
          image_url: "https://cdn.example.com/attachment.png",
        },
      ],
    });

    expect(urls).toEqual([
      "https://files.slack.com/files-pri/T123/F123/example.png",
      "https://cdn.example.com/inline.png",
      "https://cdn.example.com/attachment.png",
    ]);
  });

  it("deduplicates repeated image URLs", () => {
    const urls = extractMessageImageUrls({
      files: [
        {
          mimetype: "image/png",
          url_private_download: "https://files.slack.com/files-pri/T123/F123/example.png",
        },
      ],
      attachments: [
        {
          image_url: "https://files.slack.com/files-pri/T123/F123/example.png",
        },
      ],
    });

    expect(urls).toEqual(["https://files.slack.com/files-pri/T123/F123/example.png"]);
  });
});
