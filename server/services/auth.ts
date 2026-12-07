import type { H3Event } from "h3";
import { timingSafeEqual } from "node:crypto";
import { verifyAndReturnData } from "./jwt";
const config = useRuntimeConfig();

function secretMatches(received: string | null, expected: string) {
  if (!received || !expected) return false;
  const receivedBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return (
    receivedBytes.length === expectedBytes.length &&
    timingSafeEqual(receivedBytes, expectedBytes)
  );
}

export function assertSecretAuth(event: H3Event) {
  const headers = event.headers;
  const secret = headers.get("x-secret");

  if (!secretMatches(secret, config.secret)) {
    throw createError({
      statusCode: 401,
      statusMessage: "Unauthorized",
    });
  }
}

export function assertSecretAuthOrColetaIntegrationSecret(event: H3Event) {
  const headers = event.headers;
  const secret = headers.get("x-secret");
  const coletaIntegrationSecret = headers.get("x-coleta-integration-secret");

  if (
    !secretMatches(secret, config.secret) &&
    !secretMatches(coletaIntegrationSecret, config.coletaIntegrationSecret)
  ) {
    throw createError({
      statusCode: 401,
      statusMessage: "Unauthorized",
    });
  }
}

const BLOODTYPES = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export type BloodType = (typeof BLOODTYPES)[number];

const GENDERS = ["M", "F", "O"] as const;
export type Gender = (typeof GENDERS)[number];

export interface HemocioneUserAuthTokenData {
  id: string;
  givenName: string;
  surName: string;
  bloodType: BloodType;
  email: string;
  phone: string;
  document: string;
  gender: Gender;
  bloodBankRoles?: { bloodBanksLocationId: string; role: string }[];
  institutionRoles?: { institutionId: string; role: string }[];
}

export function useHemocioneUserAuth(event: H3Event) {
  const headers = event.headers;
  const token = headers.get("Authorization")?.replace("Bearer", "").trim();
  if (!token) {
    throw createError({
      statusCode: 401,
      statusMessage: "Unauthorized - Missing Token",
    });
  }

  try {
    const hemocioneUser =
      verifyAndReturnData<HemocioneUserAuthTokenData>(token);
    return {
      ...hemocioneUser,
      bloodBankRoles: hemocioneUser.bloodBankRoles ?? [],
      institutionRoles: hemocioneUser.institutionRoles ?? [],
    };
  } catch (error) {
    throw createError({
      statusCode: 401,
      statusMessage: "Unauthorized - Invalid Token",
    });
  }
}

export function useHemocioneUserAuthOrSecret(event: H3Event) {
  try {
    assertSecretAuth(event);
    return null;
  } catch {
    return useHemocioneUserAuth(event);
  }
}

export function assertUserBelongsToInstitution(
  user: { institutionRoles?: { institutionId: string; role: string }[] },
  institutionId: string,
) {
  const hasRole = (user.institutionRoles ?? []).some(
    (role) => role.institutionId === institutionId,
  );
  if (!hasRole) {
    throw createError({
      statusCode: 403,
      statusMessage: "User does not belong to this institution",
    });
  }
}

export function assertHemocioneIdIntegrationSecret(event: H3Event) {
  const headers = event.headers;
  const secret = headers.get("x-hemocione-integration-secret");
  if (!secretMatches(secret, config.hemocioneIdIntegrationSecret)) {
    throw createError({
      statusCode: 401,
      statusMessage: "Unauthorized",
    });
  }
}

export function assertColetaIntegrationSecret(event: H3Event) {
  const headers = event.headers;
  const secret = headers.get("x-coleta-integration-secret");
  if (!secretMatches(secret, config.coletaIntegrationSecret)) {
    throw createError({
      statusCode: 401,
      statusMessage: "Unauthorized",
    });
  }
}

export function useHemocioneUserAuthOrHemocioneIdIntegrationSecret(
  event: H3Event,
) {
  try {
    return useHemocioneUserAuth(event);
  } catch (e) {
    assertHemocioneIdIntegrationSecret(event);
  }
}
