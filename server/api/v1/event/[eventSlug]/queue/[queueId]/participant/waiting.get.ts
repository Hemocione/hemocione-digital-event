import { getWaitingQueueParticipants } from "~/server/services/queueParticipants";
import { assertQueueOperator } from "~/server/services/queueAccess";

export default defineEventHandler(async (event) => {
  const queueId = String(getRouterParam(event, "queueId"));
  const eventSlug = String(getRouterParam(event, "eventSlug"));
  await assertQueueOperator(event, eventSlug, queueId);
  return await getWaitingQueueParticipants(queueId);
});
