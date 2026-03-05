import { describe, expect, it } from "bun:test";

import type { BotConfig } from "../src/config/bot-config";
import type { TicketsRepository } from "../src/db/tickets-repository";
import type { ChannelMembershipService } from "../src/slack/channel-membership";
import type { SlackClient } from "../src/slack/client-types";
import { ResolveTicketService } from "../src/slack/resolve-ticket";

type MockTicket = {
  helpChannelId: string;
  threadTs: string;
  openerUserId: string;
  status: "open" | "resolved";
  assigneeUserId: string | null;
  forwardedMessageTs: string | null;
};

function createMockClient(): SlackClient {
  return {
    reactions: {
      add: async () => ({}),
      remove: async () => ({}),
    },
    chat: {
      postMessage: async () => ({}),
      postEphemeral: async () => ({}),
      delete: async () => ({}),
      getPermalink: async () => ({}),
    },
    conversations: {
      members: async () => ({}),
      replies: async () => ({}),
    },
  };
}

function createMockConfig(): BotConfig {
  return {
    helpChannelId: "C_HELP",
    helpBtsChannelId: "C_BTS",
    ticketsChannelId: "C_TICKETS",
    hackatimeHelpChannel: "#hackatime-help",
    summaryTimezone: "Europe/London",
    openaiModel: "gpt-4o-mini",
  };
}

function createResolveService(options: {
  ticket: MockTicket;
  isInBts: boolean;
  onResolvedBy: (resolvedByUserId: string | null) => void;
}): ResolveTicketService {
  const repo = {
    getByThreadTs: async () => options.ticket,
    resolveTicket: async (_threadTs: string, resolvedByUserId: string | null) => {
      options.onResolvedBy(resolvedByUserId);
      return {
        ...options.ticket,
        status: "resolved",
        resolvedByUserId,
      };
    },
  } as unknown as TicketsRepository;

  const membershipService = {
    isInBts: async () => options.isInBts,
  } as unknown as ChannelMembershipService;

  return new ResolveTicketService({
    repo,
    membershipService,
    config: createMockConfig(),
  });
}

describe("ResolveTicketService attribution", () => {
  it("credits the assignee when the opener resolves", async () => {
    const attribution = {
      resolvedByUserId: null as string | null,
    };
    const service = createResolveService({
      ticket: {
        helpChannelId: "C_HELP",
        threadTs: "123.456",
        openerUserId: "U_OPENER",
        status: "open",
        assigneeUserId: "U_HELPER",
        forwardedMessageTs: null,
      },
      isInBts: false,
      onResolvedBy: (resolvedBy) => {
        attribution.resolvedByUserId = resolvedBy;
      },
    });

    const result = await service.resolve(createMockClient(), "123.456", "U_OPENER");

    expect(result.outcome).toBe("resolved");
    expect(attribution.resolvedByUserId).toBe("U_HELPER");
  });

  it("credits nobody when the opener resolves an unassigned ticket", async () => {
    const attribution = {
      resolvedByUserId: "placeholder" as string | null,
    };
    const service = createResolveService({
      ticket: {
        helpChannelId: "C_HELP",
        threadTs: "123.456",
        openerUserId: "U_OPENER",
        status: "open",
        assigneeUserId: null,
        forwardedMessageTs: null,
      },
      isInBts: false,
      onResolvedBy: (resolvedBy) => {
        attribution.resolvedByUserId = resolvedBy;
      },
    });

    const result = await service.resolve(createMockClient(), "123.456", "U_OPENER");

    expect(result.outcome).toBe("resolved");
    expect(attribution.resolvedByUserId).toBeNull();
  });

  it("credits the resolver when a BTS member resolves", async () => {
    const attribution = {
      resolvedByUserId: null as string | null,
    };
    const service = createResolveService({
      ticket: {
        helpChannelId: "C_HELP",
        threadTs: "123.456",
        openerUserId: "U_OPENER",
        status: "open",
        assigneeUserId: "U_HELPER",
        forwardedMessageTs: null,
      },
      isInBts: true,
      onResolvedBy: (resolvedBy) => {
        attribution.resolvedByUserId = resolvedBy;
      },
    });

    const result = await service.resolve(createMockClient(), "123.456", "U_MOD");

    expect(result.outcome).toBe("resolved");
    expect(attribution.resolvedByUserId).toBe("U_MOD");
  });
});