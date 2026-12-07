import type { Types } from "mongoose";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { QueueParticipant } from "../models/queueParticipant";
import { upsertFBDataOnLead } from "./digitalStand";
import { completePhone } from "~/utils/completePhone";

export const getUserQueueParticipations = async (data: {
  phone: string;
  hemocioneId: string;
}) => {
  const { phone, hemocioneId } = data;

  const queueParticipations = await QueueParticipant.find({
    $or: [
      { "participant.hemocioneId": hemocioneId },
      {
        "participant.hemocioneId": null,
        "participant.phone": completePhone(phone),
      },
    ],
  })
    .select({
      _id: 1,
      queueId: 1,
      participant: 1,
      createdAt: 1,
      calledAt: 1,
    })
    .lean();

  return queueParticipations;
};

export type UserQueueParticipations = Awaited<
  ReturnType<typeof getUserQueueParticipations>
>;

const getFullQueueParticipantsPromise = (queueId: string) =>
  QueueParticipant.find({
    queueId,
  })
    .select({
      _id: 1,
      participant: 1,
      createdAt: 1,
      calledAt: 1,
    })
    .sort({
      createdAt: 1,
    })
    .lean();

// type FullQueue = Awaited<ReturnType<typeof getFullQueueParticipantsPromise>>;

// const fullQueueCache: {
//   [queueId: string]: {
//     generatedAt: Date;
//     data: FullQueue;
//   };
// } = {};

// // 30 seconds cache TTL
// const FULL_QUEUE_CACHE_TTL = 1000 * 30;

export async function getParticipantPosition(
  queueId: string,
  participantId: string,
) {
  // TODO: cache with redis or something
  // const previouslyCachedFullQueue = fullQueueCache[queueId];
  // if (
  //   !previouslyCachedFullQueue ||
  //   previouslyCachedFullQueue.generatedAt <
  //     new Date(Date.now() - FULL_QUEUE_CACHE_TTL)
  // ) {
  //   console.log("Cache miss for full queue");
  //   const data = await getFullQueueParticipantsPromise(queueId);
  //   fullQueueCache[queueId] = {
  //     generatedAt: new Date(),
  //     data,
  //   };
  // } else {
  //   console.log("Cache hit for full queue");
  // }

  const queueParticipants = await getFullQueueParticipantsPromise(queueId);
  const queueParticipant = queueParticipants.find(
    (queueParticipant) => String(queueParticipant._id) === participantId,
  );
  const queue = queueParticipants.filter((qp) => !qp.calledAt);
  const position = queue.findIndex((qp) => String(qp._id) === participantId);

  return {
    position: position + 1,
    participant: queueParticipant?.participant,
  };
}

export async function getWaitingQueueParticipants(queueId: string) {
  return await QueueParticipant.find({
    queueId,
    calledAt: null,
  })
    .select({
      _id: 1,
      participant: 1,
      createdAt: 1,
    })
    .sort({
      createdAt: 1,
    })
    .lean();
}

export async function getQueueParticipants(queueId: string) {
  return await QueueParticipant.find({
    queueId,
  })
    .select({
      _id: 1,
      participant: 1,
      createdAt: 1,
      calledAt: 1,
    })
    .lean();
}

export async function getCalledQueueParticipantsByQueueId(queueId: string) {
  return await QueueParticipant.find({
    queueId,
    calledAt: {
      $ne: null,
    },
  })
    .select({
      _id: 1,
      participant: 1,
      calledAt: 1,
      createdAt: 1,
    })
    .sort({
      calledAt: -1,
    })
    .lean();
}

export async function getCalledQueueParticipants(queueIds: string[]) {
  return await QueueParticipant.find({
    queueId: { $in: queueIds },
    calledAt: {
      $ne: null,
    },
  })
    .select({
      _id: 1,
      participant: 1,
      calledAt: 1,
      createdAt: 1,
    })
    .sort({
      calledAt: -1,
    })
    .lean();
}

export async function callQueueParticipants(
  participantIds: string[],
  queueId: string,
  _eventSlug: string,
) {
  await QueueParticipant.updateMany(
    {
      _id: {
        $in: participantIds,
      },
      queueId,
      calledAt: null,
    },
    {
      $set: {
        calledAt: new Date(),
      },
    },
  );

  try {
    // TMP: remove SMS for now
    // await inngest.send({
    //   name: "event/participants.called",
    //   data: {
    //     participantIds,
    //     queueId,
    //     eventSlug,
    //   },
    // });
  } catch (e) {
    console.error(e);
  }
}

interface CreateQueueParticipant {
  participant: {
    phone: string;
    name: string;
    leadId?: string;
    uuid?: string;
    fbc?: string;
    fbp?: string;
    hemocioneId?: string;
  };
  queueId: string;
  eventSlug: string;
  accessToken?: string | null;
}

export async function createQueueParticipant(data: CreateQueueParticipant) {
  const {
    participant,
    queueId,
    eventSlug,
    accessToken: existingAccessToken,
  } = data;
  const participantPhone = completePhone(participant.phone);

  const accessToken = randomBytes(32).toString("base64url");
  let result;
  try {
    result = await QueueParticipant.findOneAndUpdate(
      {
        "participant.phone": participantPhone,
        queueId,
      },
      {
        $setOnInsert: {
          queueId,
          participant: {
            ...participant,
            phone: participantPhone,
          },
          accessTokenHash: hashParticipationToken(accessToken),
        },
      },
      {
        upsert: true,
        new: true,
        includeResultMetadata: true,
      },
    ).select("+accessTokenHash");
  } catch (error) {
    if (isDuplicateKeyError(error)) throw alreadyInQueueError();
    throw error;
  }

  const newParticipant = result?.value;
  const created = result?.lastErrorObject?.updatedExisting === false;
  if (!newParticipant) throw createError({ statusCode: 500 });
  if (
    !created &&
    !matchesParticipationToken(
      existingAccessToken,
      newParticipant.accessTokenHash,
    )
  ) {
    throw alreadyInQueueError();
  }

  if (created) {
    try {
      if (!newParticipant.initialPosition) {
        const currentWaitingParticipants =
          await getWaitingQueueParticipants(queueId);
        const newParticipantPosition =
          currentWaitingParticipants.findIndex(
            (p) => String(p._id) === String(newParticipant._id),
          ) + 1;

        newParticipant.initialPosition = newParticipantPosition;
        await newParticipant.save();
      }
      if (participant.leadId && (participant.fbc || participant.fbp)) {
        const payload = {
          ...(participant.fbc ? { fbc: participant.fbc } : {}),
          ...(participant.fbp ? { fbp: participant.fbp } : {}),
        };
        await upsertFBDataOnLead(participant.leadId, eventSlug, payload);
      }
    } catch (error) {
      console.log("Failed to run optional flows on new participant");
      console.error(error);
    }
  }

  return {
    queueParticipant: newParticipant,
    accessToken: created ? accessToken : undefined,
    created,
  };
}

function hashParticipationToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function matchesParticipationToken(
  token: string | null | undefined,
  storedHash?: string | null,
) {
  if (!token || !storedHash) return false;
  const receivedHash = Buffer.from(hashParticipationToken(token));
  const expectedHash = Buffer.from(storedHash);
  return (
    receivedHash.length === expectedHash.length &&
    timingSafeEqual(receivedHash, expectedHash)
  );
}

function isDuplicateKeyError(error: unknown): error is { code: number } {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

function alreadyInQueueError() {
  return createError({ statusCode: 409, statusMessage: "Already in queue" });
}

export async function hasQueueParticipantAccessToken(
  participantId: string,
  token: string | null | undefined,
) {
  if (!token) return false;
  const participant = await QueueParticipant.findById(participantId)
    .select("+accessTokenHash")
    .lean();
  return matchesParticipationToken(token, participant?.accessTokenHash);
}

export async function setNotifiedCloseToCall(_id: Types.ObjectId | string) {
  await QueueParticipant.updateOne(
    {
      _id,
    },
    {
      $set: {
        notifiedCloseToCallAt: new Date(),
      },
    },
  );
}

export const MAX_CLOSE_TO_CALL = 3;

export async function getCalledAndCloseToCallParticipants(
  calledParticipantsIds: (Types.ObjectId | string)[],
  queueId: string,
  closeToCallToNotify: number = MAX_CLOSE_TO_CALL,
) {
  const toNotifySize = calledParticipantsIds.length + closeToCallToNotify;

  const participants = await QueueParticipant.find({
    $or: [
      {
        _id: {
          $in: calledParticipantsIds,
        },
      },
      {
        queueId,
        calledAt: null,
      },
    ],
  })
    .select({
      _id: 1,
      participant: 1,
      notifiedCloseToCallAt: 1,
    })
    .sort({
      createdAt: 1,
    })
    .limit(toNotifySize)
    .lean();

  let calledParticipants = participants.filter((p) =>
    calledParticipantsIds.includes(String(p._id)),
  );

  if (calledParticipants.length !== calledParticipantsIds.length) {
    const missingParticipantIds = calledParticipantsIds.filter(
      (id) => !calledParticipants.find((p) => String(p._id) === String(id)),
    );

    if (missingParticipantIds.length > 0) {
      const missingParticipants = await QueueParticipant.find({
        _id: {
          $in: missingParticipantIds,
        },
      })
        .select({
          _id: 1,
          participant: 1,
          notifiedCloseToCallAt: 1,
        })
        .lean();

      calledParticipants = calledParticipants.concat(missingParticipants);
    }
  }

  const closeToCallParticipants = participants.filter(
    (p) =>
      !calledParticipantsIds.includes(String(p._id)) &&
      !p.notifiedCloseToCallAt,
  );

  return {
    calledParticipants,
    closeToCallParticipants,
  };
}

export async function getCalledParticipationsForCount(queueIds: string[]) {
  return await QueueParticipant.find({
    queueId: { $in: queueIds },
    calledAt: {
      $ne: null,
    },
  })
    .select({
      _id: 0,
      calledAt: 1,
    })
    .lean();
}
