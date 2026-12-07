// Public projections of queue data. They never carry phone, ids or full names.

export const PUBLIC_CALLED_NAMES_LIMIT = 10;

export function getFirstName(name?: string | null) {
  return (
    String(name ?? "")
      .trim()
      .split(/\s+/)[0] ?? ""
  );
}

interface CalledParticipation {
  participant?: { name?: string | null } | null;
  calledAt?: Date | string | null;
}

// Expects the list sorted by calledAt, newest first. Keeps one item per call
// so the public screen can count them; only the newest carry a first name.
export function toPublicCalledList(called: CalledParticipation[]) {
  return called.map((item, index) =>
    index < PUBLIC_CALLED_NAMES_LIMIT
      ? {
          participant: { name: getFirstName(item.participant?.name) },
          calledAt: item.calledAt,
        }
      : { calledAt: item.calledAt },
  );
}

export function toPublicPosition(data: {
  position: number;
  participant?: { name?: string | null } | null;
}) {
  return data.participant
    ? {
        position: data.position,
        participant: { name: getFirstName(data.participant.name) },
      }
    : { position: data.position };
}

export function toQueueJoinResponse(doc: {
  _id: unknown;
  queueId?: unknown;
  initialPosition?: number | null;
  createdAt?: unknown;
  calledAt?: unknown;
  accessToken?: string;
}) {
  return {
    _id: doc._id,
    queueId: doc.queueId,
    initialPosition: doc.initialPosition,
    createdAt: doc.createdAt,
    calledAt: doc.calledAt,
    ...(doc.accessToken ? { accessToken: doc.accessToken } : {}),
  };
}
