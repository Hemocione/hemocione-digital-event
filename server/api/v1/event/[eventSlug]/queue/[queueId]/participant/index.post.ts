import { createQueueParticipant } from "~/server/services/queueParticipants";
import { toQueueJoinResponse } from "~/server/services/queuePublicView";

interface Body {
  phone: string;
  name: string;
  leadId?: string;
  uuid?: string;
  fbc?: string;
  fbp?: string;
  hemocioneId?: string;
}

function validateBody(body: any): asserts body is Body {
  if (!body.phone || !body.name) {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid body",
    });
  }
}

export default defineEventHandler(async (event) => {
  const queueId = String(getRouterParam(event, "queueId"));
  const eventSlug = String(getRouterParam(event, "eventSlug"));
  const body = await readBody(event);
  validateBody(body);

  const queueParticipant = await createQueueParticipant({
    participant: body,
    queueId,
    eventSlug,
    accessToken: event.headers.get("x-participation-token"),
  });

  setResponseStatus(event, queueParticipant.created ? 201 : 200);
  // Never return the stored participant: the upsert returns the existing
  // participation when the phone is already in the queue.
  return toQueueJoinResponse({
    _id: queueParticipant.queueParticipant._id,
    queueId: queueParticipant.queueParticipant.queueId,
    initialPosition: queueParticipant.queueParticipant.initialPosition,
    createdAt: queueParticipant.queueParticipant.createdAt,
    calledAt: queueParticipant.queueParticipant.calledAt,
    accessToken: queueParticipant.accessToken,
  });
});
