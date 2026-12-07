import {
  getParticipantPosition,
  hasQueueParticipantAccessToken,
} from "~/server/services/queueParticipants";
import { assertSecretAuth } from "~/server/services/auth";
import { toPublicPosition } from "~/server/services/queuePublicView";

export default defineEventHandler(async (event) => {
  const queueId = String(getRouterParam(event, "queueId"));
  const participantId = String(getRouterParam(event, "participantId"));
  const isBackoffice = event.headers.has("x-secret");
  if (isBackoffice) assertSecretAuth(event);

  const result = await getParticipantPosition(queueId, participantId);
  const hasParticipationAccess = await hasQueueParticipantAccessToken(
    participantId,
    event.headers.get("x-participation-token"),
  );
  return isBackoffice || hasParticipationAccess
    ? isBackoffice
      ? result
      : toPublicPosition(result)
    : { position: result.position };
});
