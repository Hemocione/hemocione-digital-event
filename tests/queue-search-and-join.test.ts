import { createError, type H3Event } from "h3";
import { createHash, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { find, findById, findOneAndUpdate, upsertFBDataOnLead } = vi.hoisted(
  () => ({
    find: vi.fn(),
    findById: vi.fn(),
    findOneAndUpdate: vi.fn(),
    upsertFBDataOnLead: vi.fn(),
  }),
);

vi.mock("../server/models/queueParticipant", () => ({
  QueueParticipant: { find, findById, findOneAndUpdate },
}));
vi.mock("../server/inngest/client", () => ({ inngest: {} }));
vi.mock("../server/services/digitalStand", () => ({
  upsertFBDataOnLead,
}));

let lastResponseStatus: number | undefined;

type TestEvent = H3Event & {
  body?: unknown;
  params?: Record<string, string>;
  query?: Record<string, unknown>;
};

const nuxtGlobals = globalThis as typeof globalThis & {
  createError: typeof createError;
  defineEventHandler: (handler: unknown) => unknown;
  getRouterParam: (event: TestEvent, name: string) => string | undefined;
  getQuery: (event: TestEvent) => Record<string, unknown>;
  readBody: (event: TestEvent) => Promise<unknown>;
  setResponseStatus: (event: TestEvent, status: number) => void;
};
nuxtGlobals.createError = createError;
nuxtGlobals.defineEventHandler = (handler) => handler;
nuxtGlobals.getRouterParam = (event, name) => event.params?.[name];
nuxtGlobals.getQuery = (event) => event.query ?? {};
nuxtGlobals.readBody = (event) => Promise.resolve(event.body);
nuxtGlobals.setResponseStatus = (_event, status) => {
  lastResponseStatus = status;
};

const { default: searchHandler } = await import(
  "../server/api/v1/queue/search.get"
);
const { default: joinHandler } = await import(
  "../server/api/v1/event/[eventSlug]/queue/[queueId]/participant/index.post"
);
const { hasQueueParticipantAccessToken } = await import(
  "../server/services/queueParticipants"
);

const QUEUE_A = "aaaaaaaaaaaaaaaaaaaaaaaa";
const QUEUE_B = "bbbbbbbbbbbbbbbbbbbbbbbb";
const PARTICIPATION = "cccccccccccccccccccccccc";

let lastSelect: unknown;
function chain(result: unknown) {
  const query = {
    select: vi.fn((projection: unknown) => {
      lastSelect = projection;
      return query;
    }),
    sort: vi.fn(() => query),
    lean: vi.fn(() => Promise.resolve(result)),
  };
  return query;
}

function searchRequest(query: Record<string, unknown>): TestEvent {
  return { headers: new Headers(), query } as unknown as TestEvent;
}

beforeEach(() => {
  find.mockReset();
  findById.mockReset();
  findOneAndUpdate.mockReset();
  upsertFBDataOnLead.mockReset();
  lastSelect = undefined;
  lastResponseStatus = undefined;
});

describe("participation access token", () => {
  it("matches only the stored hash for the participation", async () => {
    const token = randomBytes(32).toString("base64url");
    const accessTokenHash = createHash("sha256").update(token).digest("hex");
    const query = {
      select: vi.fn(() => query),
      lean: vi.fn().mockResolvedValue({ accessTokenHash }),
    };
    findById.mockReturnValue(query);

    await expect(
      hasQueueParticipantAccessToken(PARTICIPATION, token),
    ).resolves.toBe(true);
    await expect(
      hasQueueParticipantAccessToken(
        PARTICIPATION,
        randomBytes(32).toString("base64url"),
      ),
    ).resolves.toBe(false);
    expect(query.select).toHaveBeenCalledWith("+accessTokenHash");
  });

  it("does not query MongoDB without a token", async () => {
    await expect(
      hasQueueParticipantAccessToken(PARTICIPATION, null),
    ).resolves.toBe(false);
    expect(findById).not.toHaveBeenCalled();
  });
});

describe("GET /api/v1/queue/search", () => {
  it("counts called participants by queue id without personal data", async () => {
    find.mockReturnValue(chain([{ calledAt: "t1" }, { calledAt: "t2" }]));

    const result = await searchHandler(
      searchRequest({ queueIds: [QUEUE_A, QUEUE_B] }),
    );

    expect(find).toHaveBeenCalledWith({
      queueId: { $in: [QUEUE_A, QUEUE_B] },
      calledAt: { $ne: null },
    });
    expect(lastSelect).toEqual({ _id: 0, calledAt: 1 });
    expect(result).toEqual([{ calledAt: "t1" }, { calledAt: "t2" }]);
  });

  it("accepts a single queue id as a string", async () => {
    find.mockReturnValue(chain([]));
    await searchHandler(searchRequest({ queueIds: QUEUE_A }));
    expect(find).toHaveBeenCalledWith({
      queueId: { $in: [QUEUE_A] },
      calledAt: { $ne: null },
    });
  });

  it.each([{}, { queueParticipationIds: [PARTICIPATION] }])(
    "rejects requests without queueIds",
    async (query) => {
      await expect(searchHandler(searchRequest(query))).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(find).not.toHaveBeenCalled();
    },
  );

  it("returns an empty list without querying for empty queueIds", async () => {
    await expect(
      searchHandler(searchRequest({ queueIds: [] })),
    ).resolves.toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });

  it("drops ids that are not ObjectIds and does not query with an empty list", async () => {
    const result = await searchHandler(
      searchRequest({ queueIds: ["{$ne:null}", "x"] }),
    );
    expect(result).toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });

  it("rejects more than 50 ids", async () => {
    const ids = Array.from({ length: 51 }, (_, i) =>
      i.toString(16).padStart(24, "0"),
    );
    await expect(
      searchHandler(searchRequest({ queueIds: ids })),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(find).not.toHaveBeenCalled();
  });
});

describe("POST .../participant (join the queue)", () => {
  function participantRecord(
    accessTokenHash = createHash("sha256")
      .update(randomBytes(32))
      .digest("hex"),
  ) {
    return {
      _id: PARTICIPATION,
      queueId: QUEUE_A,
      initialPosition: 2,
      createdAt: "created",
      calledAt: null,
      participant: {
        name: "participant-fixture",
        phone: "phone-fixture",
        hemocioneId: "identity-fixture",
      },
      accessTokenHash,
      save: vi.fn(),
    };
  }

  function updateResult(value: unknown, updatedExisting: boolean) {
    findOneAndUpdate.mockReturnValue({
      select: vi.fn().mockResolvedValue({
        value,
        lastErrorObject: { updatedExisting },
      }),
    });
  }

  const storedTokenHash = createHash("sha256")
    .update(randomBytes(32))
    .digest("hex");

  it("creates a participation and returns its token once", async () => {
    updateResult(participantRecord(), false);

    const result = await joinHandler({
      headers: new Headers(),
      params: { eventSlug: "event-slug", queueId: QUEUE_A },
      body: { name: "participant-fixture", phone: "phone-fixture" },
    } as unknown as TestEvent);

    const update = findOneAndUpdate.mock.calls[0];
    const accessToken = (result as { accessToken: string }).accessToken;
    expect(accessToken).toMatch(/^[\w-]{43}$/);
    expect(update[1].$setOnInsert.accessTokenHash).toBe(
      createHash("sha256").update(accessToken).digest("hex"),
    );
    expect(update[2]).toMatchObject({
      upsert: true,
      new: true,
      includeResultMetadata: true,
    });
    expect(lastResponseStatus).toBe(201);
    expect(result).toEqual({
      _id: PARTICIPATION,
      queueId: QUEUE_A,
      initialPosition: 2,
      createdAt: "created",
      calledAt: null,
      accessToken,
    });
    expect(JSON.stringify(result)).not.toContain("phone-fixture");
    expect(JSON.stringify(result)).not.toContain("identity-fixture");
  });

  it.each([undefined, randomBytes(32).toString("base64url")])(
    "rejects an existing participation without a matching token",
    async (accessToken) => {
      updateResult(participantRecord(storedTokenHash), true);
      await expect(
        joinHandler({
          headers: new Headers(
            accessToken ? { "x-participation-token": accessToken } : {},
          ),
          params: { eventSlug: "event-slug", queueId: QUEUE_A },
          body: {
            name: "participant-fixture",
            phone: "phone-fixture",
            leadId: "lead-fixture-id",
            fbc: "browser-id",
          },
        } as unknown as TestEvent),
      ).rejects.toMatchObject({ statusCode: 409 });
      expect(lastResponseStatus).toBeUndefined();
      expect(find).not.toHaveBeenCalled();
      expect(upsertFBDataOnLead).not.toHaveBeenCalled();
    },
  );

  it("allows a repeated join with the matching token without exposing it again", async () => {
    const token = randomBytes(32).toString("base64url");
    const hash = createHash("sha256").update(token).digest("hex");
    updateResult(participantRecord(hash), true);

    const result = await joinHandler({
      headers: new Headers({ "x-participation-token": token }),
      params: { eventSlug: "event-slug", queueId: QUEUE_A },
      body: {
        name: "participant-fixture",
        phone: "phone-fixture",
        leadId: "lead-fixture-id",
      },
    } as unknown as TestEvent);

    expect(lastResponseStatus).toBe(200);
    expect(result).not.toHaveProperty("accessToken");
    expect(JSON.stringify(result)).not.toContain("participant-fixture");
    expect(find).not.toHaveBeenCalled();
  });
});
