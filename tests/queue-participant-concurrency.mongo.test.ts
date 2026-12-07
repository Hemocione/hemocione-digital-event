import { createError } from "h3";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { QueueParticipant } from "../server/models/queueParticipant";

const mongoGlobals = globalThis as typeof globalThis & {
  createError: typeof createError;
  useRuntimeConfig: () => {
    digitalStandApiUrl: string;
    digitalStandApiSecret: string;
  };
};
mongoGlobals.createError = createError;
mongoGlobals.useRuntimeConfig = () => ({
  digitalStandApiUrl: "http://localhost",
  digitalStandApiSecret: "",
});

let mongo: MongoMemoryServer;
let createQueueParticipant: typeof import("../server/services/queueParticipants").createQueueParticipant;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri(), {
    dbName: "queue-participation-test",
  });
  await QueueParticipant.syncIndexes();
  ({ createQueueParticipant } = await import(
    "../server/services/queueParticipants"
  ));
}, 120_000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

beforeEach(async () => {
  await QueueParticipant.deleteMany({});
});

describe("queue participation token with a MongoDB unique index", () => {
  it("allows one concurrent join to receive the token and rejects the other", async () => {
    const indexes = await QueueParticipant.collection.indexes();
    expect(
      indexes.some(
        (index) =>
          index.unique === true &&
          index.key.queueId === 1 &&
          index.key["participant.phone"] === 1,
      ),
    ).toBe(true);

    const queueId = new mongoose.Types.ObjectId().toString();
    const join = (name: string) =>
      createQueueParticipant({
        participant: { phone: "1", name },
        queueId,
        eventSlug: "fixture-event",
      });

    const results = await Promise.allSettled([
      join("participant-fixture-a"),
      join("participant-fixture-b"),
    ]);
    const winners = results.filter((result) => result.status === "fulfilled");
    const losers = results.filter((result) => result.status === "rejected");

    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(1);
    expect(losers[0]).toMatchObject({
      reason: { statusCode: 409, statusMessage: "Already in queue" },
    });

    const winner = (
      winners[0] as PromiseFulfilledResult<
        Awaited<ReturnType<typeof createQueueParticipant>>
      >
    ).value;
    expect(winner.accessToken).toMatch(/^[\w-]{43}$/);

    const stored = await QueueParticipant.findById(
      winner.queueParticipant._id,
    ).select("+accessTokenHash");
    expect(stored?.accessTokenHash).not.toBe(winner.accessToken);
    expect(stored?.accessTokenHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
