import { buildQueueReply, handleQueuePageInteraction } from "../src/utils/queuePagination.js";
import { EmbedBuilder } from "discord.js";

/**
 * Mock queue object for testing
 */
function createMockQueue(tracks, currentTrack) {
  return {
    tracks: {
      data: tracks,
    },
    currentTrack: currentTrack,
  };
}

/**
 * Mock interaction object for testing
 */
function createMockInteraction(data = {}) {
  return {
    data,
    reply: async (options) => {
      if (options.embeds) {
        return options.embeds[0];
      }
      return options.content;
    },
  };
}

// Test suite for buildQueueReply
const buildQueueReplyTests = [];

buildQueueReplyTests.push({
  name: "Empty queue",
  test: async () => {
    const embed = buildQueueReply({
      queue: createMockQueue([], null),
      noQueueMessage: "There is no song playing",
    });

    assert.strictEqual(embed.description, "There is no song playing");
    assert.strictEqual(embed.footerText, undefined);
    assert.strictEqual(embed.fields.length, 0);
  }
});

buildQueueReplyTests.push({
  name: "Single track queue",
  test: async () => {
    const embed = buildQueueReply({
      queue: createMockQueue(
        [
          {
            title: "Test Song",
            duration: "3:45",
          },
        ],
        null
      ),
      noQueueMessage: "There is no song playing",
    });

    assert.ok(embed.description.includes("Test Song"));
    assert.ok(!embed.description.includes("Page 1"));
    assert.strictEqual(embed.fields.length, 0);
    assert.strictEqual(embed.footerText, "Page 1 of 1");
  }
});

buildQueueReplyTests.push({
  name: "Multi-page queue",
  test: async () => {
    const embed = buildQueueReply({
      queue: createMockQueue(
        [
          { title: "Track 1", duration: "3:00" },
          { title: "Track 2", duration: "4:00" },
          { title: "Track 3", duration: "2:30" },
          { title: "Track 4", duration: "5:00" },
          { title: "Track 5", duration: "3:30" },
          { title: "Track 6", duration: "4:30" },
          { title: "Track 7", duration: "2:45" },
          { title: "Track 8", duration: "3:15" },
          { title: "Track 9", duration: "4:10" },
          { title: "Track 10", duration: "5:30" },
        ],
        null
      ),
      noQueueMessage: "There is no song playing",
    });

    assert.ok(embed.description.includes("Track 1"));
    assert.ok(embed.description.includes("Track 10"));
    assert.ok(embed.description.includes("Page 1"));
    assert.ok(embed.description.includes("Page 2"));
    assert.ok(embed.footerText.match(/Page 1 of 2/));
    assert.strictEqual(embed.fields.length, 2);

    // Check Previous button
    assert.strictEqual(embed.fields[0].name, "Previous");
    assert.strictEqual(embed.fields[0].custom_id, "queue:page:0");

    // Check Next button
    assert.strictEqual(embed.fields[1].name, "Next");
    assert.strictEqual(embed.fields[1].custom_id, "queue:page:1");
  }
});

buildQueueReplyTests.push({
  name: "With current track",
  test: async () => {
    const embed = buildQueueReply({
      queue: createMockQueue(
        [
          { title: "Track 1", duration: "3:00" },
          { title: "Track 2", duration: "4:00" },
        ],
        {
          title: "Currently Playing",
          duration: "2:30",
        }
      ),
      noQueueMessage: "There is no song playing",
    });

    assert.ok(embed.description.includes("Currently Playing"));
    assert.ok(embed.description.includes("Track 1"));
    assert.strictEqual(embed.footerText, "Page 1 of 1");
  }
});

buildQueueReplyTests.push({
  name: "Character limit",
  test: async () => {
    const longTitle = "A".repeat(100);
    const embed = buildQueueReply({
      queue: createMockQueue(
        [
          { title: longTitle, duration: "3:00" },
        ],
        null
      ),
      noQueueMessage: "There is no song playing",
    });

    assert.ok(embed.description.includes(longTitle.slice(0, 47) + "..."));
  }
});

// Test suite for handleQueuePageInteraction
const handleQueuePageInteractionTests = [];

handleQueuePageInteractionTests.push({
  name: "Valid page navigation",
  test: async () => {
    const mockEmbed = new EmbedBuilder()
      .setDescription("Test queue description")
      .setFooter({ text: "Page 2 of 3" });

    const mockInteraction = {
      data: { custom_id: "queue:page:2" },
      reply: async (options) => {
        return mockEmbed;
      },
    };

    await handleQueuePageInteraction(mockInteraction);

    assert.ok(mockInteraction.reply.calledOnce);
    assert.strictEqual(
      mockInteraction.reply.mock.calls[0][0].embeds[0].description,
      "Test queue description"
    );
  }
});

handleQueuePageInteractionTests.push({
  name: "Invalid custom_id",
  test: async () => {
    const mockInteraction = {
      data: { custom_id: "invalid" },
      reply: async (options) => {
        return options.content;
      },
    };

    await handleQueuePageInteraction(mockInteraction);

    assert.ok(mockInteraction.reply.calledOnce);
    assert.strictEqual(mockInteraction.reply.mock.calls[0][0].content, "Invalid page number.");
  }
});

handleQueuePageInteractionTests.push({
  name: "Malformed custom_id format",
  test: async () => {
    const mockInteraction = {
      data: { custom_id: "queue:invalid" },
      reply: async (options) => {
        return options.content;
      },
    };

    await handleQueuePageInteraction(mockInteraction);

    assert.ok(mockInteraction.reply.calledOnce);
    assert.strictEqual(mockInteraction.reply.mock.calls[0][0].content, "Invalid page number.");
  }
});

handleQueuePageInteractionTests.push({
  name: "Custom_id without page number",
  test: async () => {
    const mockInteraction = {
      data: { custom_id: "queue" },
      reply: async (options) => {
        return options.content;
      },
    };

    await handleQueuePageInteraction(mockInteraction);

    assert.ok(mockInteraction.reply.calledOnce);
    assert.strictEqual(mockInteraction.reply.mock.calls[0][0].content, "Invalid page number.");
  }
});

// Run all tests
let passed = 0;
let failed = 0;

buildQueueReplyTests.forEach((test) => {
  try {
    test.test();
    passed++;
    console.log(`✓ ${test.name}`);
  } catch (error) {
    failed++;
    console.error(`✗ ${test.name}: ${error.message}`);
  }
});

handleQueuePageInteractionTests.forEach((test) => {
  try {
    test.test();
    passed++;
    console.log(`✓ ${test.name}`);
  } catch (error) {
    failed++;
    console.error(`✗ ${test.name}: ${error.message}`);
  }
});

console.log(`\n${passed} tests passed, ${failed} tests failed`);

process.exit(failed > 0 ? 1 : 0);
