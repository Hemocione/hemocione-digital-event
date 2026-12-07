import type { H3Event } from "h3";
import { useHemocioneUserAuthOrSecret } from "./auth";
import { getEventBySlug } from "./event";

export function hasQueueCredentials(event: H3Event) {
  return Boolean(
    event.headers.get("x-secret") || event.headers.get("Authorization"),
  );
}

// Backoffice access to a queue: the global secret, or a hemocione-id user
// linked to the institution or blood bank of the event that owns the queue.
export async function assertQueueOperator(
  event: H3Event,
  eventSlug: string,
  queueId: string,
) {
  const user = useHemocioneUserAuthOrSecret(event);
  if (!user) return;

  const hemoEvent = await getEventBySlug(eventSlug);
  if (!hemoEvent) {
    throw createError({ statusCode: 404, statusMessage: "Event not found" });
  }
  if (String(hemoEvent.queue?._id) !== String(queueId)) {
    throw createError({
      statusCode: 403,
      statusMessage: "User cannot access this queue",
    });
  }

  const hasInstitutionAccess = user.institutionRoles.some(
    ({ institutionId }) => institutionId === hemoEvent.institutionId,
  );
  const hasBloodBankAccess = user.bloodBankRoles.some(
    ({ bloodBanksLocationId }) =>
      bloodBanksLocationId === hemoEvent.bloodBanksLocationId,
  );
  if (!hasInstitutionAccess && !hasBloodBankAccess) {
    throw createError({
      statusCode: 403,
      statusMessage: "User cannot access this event",
    });
  }
}
