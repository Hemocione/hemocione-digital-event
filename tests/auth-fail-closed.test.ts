import { createError, type H3Event } from "h3";
import jwt from "jsonwebtoken";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

const runtimeConfig = {
  secret: "",
  coletaIntegrationSecret: "",
  hemocioneIdIntegrationSecret: "",
  hemocioneIdJwtSecretKey: "",
};
const unrelatedCredential = () => randomBytes(32).toString("base64url");
const nuxtGlobals = globalThis as typeof globalThis & {
  createError: typeof createError;
  useRuntimeConfig: () => typeof runtimeConfig;
};
nuxtGlobals.createError = createError;
nuxtGlobals.useRuntimeConfig = () => runtimeConfig;

let auth: typeof import("../server/services/auth");
let verifyAndReturnData: typeof import("../server/services/jwt").verifyAndReturnData;

beforeAll(async () => {
  auth = await import("../server/services/auth");
  ({ verifyAndReturnData } = await import("../server/services/jwt"));
});

function eventWithHeaders(headers: Record<string, string>): H3Event {
  return { headers: new Headers(headers) } as H3Event;
}

function expectUnauthorized(action: () => unknown) {
  expect(action).toThrow(expect.objectContaining({ statusCode: 401 }));
}

describe("server secrets fail closed", () => {
  it.each([{}, { "x-secret": "" }, { "x-secret": unrelatedCredential() }])(
    "rejects the global secret when configuration is empty",
    (headers) =>
      expectUnauthorized(() =>
        auth.assertSecretAuth(
          eventWithHeaders(headers as Record<string, string>),
        ),
      ),
  );

  it.each([
    {},
    { "x-secret": unrelatedCredential() },
    { "x-coleta-integration-secret": unrelatedCredential() },
  ])(
    "rejects either event update secret when both configurations are empty",
    (headers) => {
      expectUnauthorized(() =>
        auth.assertSecretAuthOrColetaIntegrationSecret(
          eventWithHeaders(headers as Record<string, string>),
        ),
      );
    },
  );

  it.each([
    [authSecretHeader(), "hemocioneIdIntegrationSecret"],
    [coletaSecretHeader(), "coletaIntegrationSecret"],
  ])("rejects an empty integration secret", (headers, configKey) => {
    expectUnauthorized(() => {
      if (configKey === "hemocioneIdIntegrationSecret") {
        auth.assertHemocioneIdIntegrationSecret(eventWithHeaders(headers));
      } else {
        auth.assertColetaIntegrationSecret(eventWithHeaders(headers));
      }
    });
  });

  it("rejects JWT verification when the signing key is empty", () => {
    const token = jwt.sign({ id: "user" }, unrelatedCredential(), {
      algorithm: "HS256",
    });
    expect(() => verifyAndReturnData(token)).toThrow();
  });

  it("accepts configured values with timing-safe secret comparison", () => {
    runtimeConfig.secret = unrelatedCredential();
    runtimeConfig.coletaIntegrationSecret = unrelatedCredential();
    runtimeConfig.hemocioneIdIntegrationSecret = unrelatedCredential();
    runtimeConfig.hemocioneIdJwtSecretKey = unrelatedCredential();

    expect(() =>
      auth.assertSecretAuth(
        eventWithHeaders({ "x-secret": runtimeConfig.secret }),
      ),
    ).not.toThrow();
    expect(() =>
      auth.assertSecretAuthOrColetaIntegrationSecret(
        eventWithHeaders({
          "x-coleta-integration-secret": runtimeConfig.coletaIntegrationSecret,
        }),
      ),
    ).not.toThrow();
    expect(() =>
      auth.assertHemocioneIdIntegrationSecret(
        eventWithHeaders({
          "x-hemocione-integration-secret":
            runtimeConfig.hemocioneIdIntegrationSecret,
        }),
      ),
    ).not.toThrow();
    expect(() =>
      auth.assertColetaIntegrationSecret(
        eventWithHeaders({
          "x-coleta-integration-secret": runtimeConfig.coletaIntegrationSecret,
        }),
      ),
    ).not.toThrow();
    const token = jwt.sign(
      { id: "user" },
      runtimeConfig.hemocioneIdJwtSecretKey,
      {
        algorithm: "HS256",
      },
    );
    expect(verifyAndReturnData(token)).toMatchObject({ id: "user" });
  });
});

function authSecretHeader() {
  return { "x-hemocione-integration-secret": unrelatedCredential() };
}

function coletaSecretHeader() {
  return { "x-coleta-integration-secret": unrelatedCredential() };
}
