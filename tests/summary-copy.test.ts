import { describe, expect, it } from "bun:test";

import { buildDailySummaryText } from "../src/summary/build-summary-copy";

describe("buildDailySummaryText", () => {
  it("renders headline counts and leaderboard", () => {
    const text = buildDailySummaryText({
      openedCount: 68,
      closedCount: 54,
      backlogClearedCount: 12,
      assignedOpenCount: 5,
      openCount: 9,
      leaderboard: [
        { userId: "U1", closedCount: 16 },
        { userId: "U2", closedCount: 11 },
      ],
      staleTickets: [
        {
          title: "Old ticket",
          permalink: "https://slack.com/archives/C_HELP/p123456",
          createdAt: new Date("2026-02-07T00:00:00Z"),
          lastActivityAt: new Date("2026-02-08T00:00:00Z"),
        },
      ],
    });

    expect(text).toContain("you fixed 54 out of 68 tickets opened in the last 24 hours");
    expect(text).toContain(
      "12 backlog tickets (opened before the last 24 hours) were cleared in the last 24 hours",
    );
    expect(text).toContain("you managed to resolve 54 of today's new tickets");
    expect(text).toContain("1. <@U1> - 16 fixed tickets");
    expect(text).toContain("2. <@U2> - 11 fixed tickets");
    expect(text).toContain("<https://slack.com/archives/C_HELP/p123456|Old ticket>");
  });
});
