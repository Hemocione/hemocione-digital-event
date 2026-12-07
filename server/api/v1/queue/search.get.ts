import { getCalledParticipationsForCount } from "~/server/services/queueParticipants";

const MAX_IDS = 50;
const OBJECT_ID = /^[a-f0-9]{24}$/i;

function readIds(value: unknown) {
  const ids = (Array.isArray(value) ? value : value == null ? [] : [value])
    .map(String)
    .filter((id) => OBJECT_ID.test(id));
  if (ids.length > MAX_IDS) {
    throw createError({ statusCode: 400, statusMessage: "Too many ids" });
  }
  return ids;
}

// Public: no personal data in any answer.
// - queueIds: one item per called participant of the queues (for counting).
export default defineEventHandler(async (event) => {
  const query = getQuery(event);

  if (query.queueIds == null) {
    throw createError({
      statusCode: 400,
      statusMessage: "queueIds is required",
    });
  }

  const queueIds = readIds(query.queueIds);
  return queueIds.length ? await getCalledParticipationsForCount(queueIds) : [];
});
