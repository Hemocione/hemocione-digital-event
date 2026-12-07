import { getCalledQueueParticipantsByQueueId } from "~/server/services/queueParticipants";
import {
  assertQueueOperator,
  hasQueueCredentials,
} from "~/server/services/queueAccess";
import { toPublicCalledList } from "~/server/services/queuePublicView";

export default defineEventHandler(async (event) => {
  const queueId = String(getRouterParam(event, "queueId"));
  const eventSlug = String(getRouterParam(event, "eventSlug"));

  // Without credentials: the public screen (bloodbag) gets a minimal list.
  // With credentials: they must be valid; never fall back to the public list.
  if (!hasQueueCredentials(event)) {
    return toPublicCalledList(
      await getCalledQueueParticipantsByQueueId(queueId),
    );
  }

  await assertQueueOperator(event, eventSlug, queueId);
  return await getCalledQueueParticipantsByQueueId(queueId);
});
