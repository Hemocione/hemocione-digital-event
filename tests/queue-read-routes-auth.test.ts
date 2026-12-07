import { createError, type H3Event } from "h3";
import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  getWaitingQueueParticipants,
  getCalledQueueParticipantsByQueueId,
  getParticipantPosition,
  hasQueueParticipantAccessToken,
  getEventBySlug,
} = vi.hoisted(() => ({
  getWaitingQueueParticipants: vi.fn(),
  getCalledQueueParticipantsByQueueId: vi.fn(),
  getParticipantPosition: vi.fn(),
  hasQueueParticipantAccessToken: vi.fn(),
  getEventBySlug: vi.fn(),
}));

vi.mock("../server/services/queueParticipants", () => ({
  getWaitingQueueParticipants,
  getCalledQueueParticipantsByQueueId,
  getParticipantPosition,
  hasQueueParticipantAccessToken,
}));

vi.mock("../server/services/event", () => ({ getEventBySlug }));

vi.mock("../server/services/jwt", () => ({
  verifyAndReturnData: vi.fn(),
}));

const runtimeConfig = { secret: "lowcoder-secret" };

type TestEvent = H3Event & { params?: Record<string, string> };

const nuxtGlobals = globalThis as typeof globalThis & {
  createError: typeof createError;
  defineEventHandler: (handler: unknown) => unknown;
  getRouterParam: (event: TestEvent, name: string) => string | undefined;
  useRuntimeConfig: () => typeof runtimeConfig;
};
nuxtGlobals.createError = createError;
nuxtGlobals.defineEventHandler = (handler) => handler;
nuxtGlobals.getRouterParam = (event, name) => event.params?.[name];
nuxtGlobals.useRuntimeConfig = () => runtimeConfig;

const { verifyAndReturnData } = await import("../server/services/jwt");
const { default: waitingHandler } = await import(
  "../server/api/v1/event/[eventSlug]/queue/[queueId]/participant/waiting.get"
);
const { default: calledHandler } = await import(
  "../server/api/v1/event/[eventSlug]/queue/[queueId]/participant/called.get"
);
const { default: positionHandler } = await import(
  "../server/api/v1/queue/[queueId]/participant/[participantId]/position.get"
);

// Fictitious fixture. No real person.
const SENSITIVE = {
  phone: "+5521900000000",
  leadId: "lead-fixture-id",
  uuid: "uuid-fixture-id",
  fbc: "fbc-fixture-value",
  fbp: "fbp-fixture-value",
  hemocioneId: "hemocione-fixture-id",
  surname: "Sobrenomefixture",
};

function participant(index: number) {
  return {
    _id: `participation-${index}`,
    participant: {
      name: `Doador${index} ${SENSITIVE.surname}`,
      phone: SENSITIVE.phone,
      leadId: SENSITIVE.leadId,
      uuid: SENSITIVE.uuid,
      fbc: SENSITIVE.fbc,
      fbp: SENSITIVE.fbp,
      hemocioneId: SENSITIVE.hemocioneId,
    },
    calledAt: new Date(Date.UTC(2026, 10, 12, 12, 0, 60 - index)),
    createdAt: new Date(Date.UTC(2026, 10, 12, 11, 0, index)),
  };
}

const fullList = Array.from({ length: 15 }, (_, i) => participant(i));

function expectNoSensitiveData(payload: unknown) {
  const serialized = JSON.stringify(payload);
  for (const value of Object.values(SENSITIVE)) {
    expect(serialized).not.toContain(value);
  }
  expect(serialized).not.toContain("participation-");
}

function request(
  headers: Record<string, string> = {},
  params: Record<string, string> = {},
): TestEvent {
  return {
    headers: new Headers(headers),
    params: {
      eventSlug: "event-slug",
      queueId: "queue-id",
      participantId: "participation-3",
      ...params,
    },
  } as unknown as TestEvent;
}

function affiliatedUser() {
  vi.mocked(verifyAndReturnData).mockReturnValue({
    id: "user-id",
    institutionRoles: [{ institutionId: "institution-id", role: "member" }],
  } as never);
}

beforeEach(() => {
  getWaitingQueueParticipants.mockReset();
  getWaitingQueueParticipants.mockResolvedValue(fullList);
  getCalledQueueParticipantsByQueueId.mockReset();
  getCalledQueueParticipantsByQueueId.mockResolvedValue(fullList);
  getParticipantPosition.mockReset();
  getParticipantPosition.mockResolvedValue({
    position: 4,
    participant: fullList[3].participant,
  });
  hasQueueParticipantAccessToken.mockReset();
  hasQueueParticipantAccessToken.mockResolvedValue(false);
  getEventBySlug.mockReset();
  getEventBySlug.mockResolvedValue({
    institutionId: "institution-id",
    bloodBanksLocationId: "blood-bank-id",
    queue: { _id: "queue-id" },
  });
  vi.mocked(verifyAndReturnData).mockReset();
  vi.mocked(verifyAndReturnData).mockImplementation(() => {
    throw new Error("invalid token");
  });
});

describe("GET .../participant/waiting", () => {
  it("rejects a request without credentials", async () => {
    await expect(waitingHandler(request())).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(getWaitingQueueParticipants).not.toHaveBeenCalled();
  });

  it("rejects a wrong secret", async () => {
    await expect(
      waitingHandler(request({ "x-secret": "wrong" })),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(getWaitingQueueParticipants).not.toHaveBeenCalled();
  });

  it("rejects an invalid token", async () => {
    await expect(
      waitingHandler(request({ authorization: "Bearer forged" })),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(getWaitingQueueParticipants).not.toHaveBeenCalled();
  });

  it("rejects a user without a link to the event", async () => {
    vi.mocked(verifyAndReturnData).mockReturnValue({
      id: "user-id",
      institutionRoles: [{ institutionId: "other", role: "admin" }],
      bloodBankRoles: [{ bloodBanksLocationId: "other", role: "admin" }],
    } as never);
    await expect(
      waitingHandler(request({ authorization: "Bearer token" })),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(getWaitingQueueParticipants).not.toHaveBeenCalled();
  });

  it("rejects a linked user that asks for a queue of another event", async () => {
    affiliatedUser();
    await expect(
      waitingHandler(
        request({ authorization: "Bearer token" }, { queueId: "other-queue" }),
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(getWaitingQueueParticipants).not.toHaveBeenCalled();
  });

  it("gives the full list to the backoffice secret", async () => {
    await expect(
      waitingHandler(request({ "x-secret": "lowcoder-secret" })),
    ).resolves.toEqual(fullList);
  });

  it("gives the full list to a user linked to the institution", async () => {
    affiliatedUser();
    await expect(
      waitingHandler(request({ authorization: "Bearer token" })),
    ).resolves.toEqual(fullList);
  });

  it("gives the full list to a user linked to the blood bank", async () => {
    vi.mocked(verifyAndReturnData).mockReturnValue({
      id: "user-id",
      bloodBankRoles: [{ bloodBanksLocationId: "blood-bank-id", role: "x" }],
    } as never);
    await expect(
      waitingHandler(request({ authorization: "Bearer token" })),
    ).resolves.toEqual(fullList);
  });
});

describe("GET .../participant/called", () => {
  it("gives the public screen only first names of the 10 latest and the call times", async () => {
    const result = (await calledHandler(request())) as Array<{
      participant?: { name: string };
      calledAt: Date;
    }>;

    expect(result).toHaveLength(15);
    expect(result.filter((item) => item.participant)).toHaveLength(10);
    expect(result[0]).toEqual({
      participant: { name: "Doador0" },
      calledAt: fullList[0].calledAt,
    });
    expect(result[14]).toEqual({ calledAt: fullList[14].calledAt });
    for (const item of result) {
      expect(Object.keys(item).sort()).toEqual(
        item.participant ? ["calledAt", "participant"] : ["calledAt"],
      );
    }
    expectNoSensitiveData(result);
  });

  it("gives the full list to the backoffice secret", async () => {
    await expect(
      calledHandler(request({ "x-secret": "lowcoder-secret" })),
    ).resolves.toEqual(fullList);
  });

  it("gives the full list to a linked user", async () => {
    affiliatedUser();
    await expect(
      calledHandler(request({ authorization: "Bearer token" })),
    ).resolves.toEqual(fullList);
  });

  it("does not fall back to the public list with an invalid token", async () => {
    await expect(
      calledHandler(request({ authorization: "Bearer forged" })),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("does not fall back to the public list with a wrong secret", async () => {
    await expect(
      calledHandler(request({ "x-secret": "wrong" })),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("rejects a user without a link to the event", async () => {
    vi.mocked(verifyAndReturnData).mockReturnValue({
      id: "user-id",
    } as never);
    await expect(
      calledHandler(request({ authorization: "Bearer token" })),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe("GET /api/v1/queue/:queueId/participant/:participantId/position", () => {
  it("returns only the position without a credential", async () => {
    const result = await positionHandler(request());
    expect(result).toEqual({ position: 4 });
    expectNoSensitiveData(result);
  });

  it("gives the token holder the first name", async () => {
    hasQueueParticipantAccessToken.mockResolvedValue(true);
    const token = randomBytes(32).toString("base64url");
    const result = await positionHandler(
      request({ "x-participation-token": token }),
    );
    expect(hasQueueParticipantAccessToken).toHaveBeenCalledWith(
      "participation-3",
      token,
    );
    expect(result).toEqual({ position: 4, participant: { name: "Doador3" } });
    expectNoSensitiveData(result);
  });

  it("keeps the shape when the participation does not exist", async () => {
    getParticipantPosition.mockResolvedValue({
      position: 0,
      participant: undefined,
    });
    await expect(positionHandler(request())).resolves.toEqual({
      position: 0,
    });
  });

  it("gives the full answer to the backoffice secret", async () => {
    await expect(
      positionHandler(request({ "x-secret": "lowcoder-secret" })),
    ).resolves.toEqual({ position: 4, participant: fullList[3].participant });
  });

  it("rejects a wrong secret", async () => {
    await expect(
      positionHandler(request({ "x-secret": "wrong" })),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it("rejects an explicitly empty backoffice secret", async () => {
    await expect(
      positionHandler(request({ "x-secret": "" })),
    ).rejects.toMatchObject({ statusCode: 401 });
  });
});
