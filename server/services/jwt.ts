import jwt from "jsonwebtoken";
import type { JwtPayload } from "jsonwebtoken";
type JwtData<T> = JwtPayload & T;

const config = useRuntimeConfig();
export function verifyAndReturnData<T>(token: string): JwtData<T> {
  if (!config.hemocioneIdJwtSecretKey) {
    throw new Error("JWT signing key is not configured");
  }
  const data = jwt.verify(token, config.hemocioneIdJwtSecretKey, {
    algorithms: ["HS256"],
  });
  return data as JwtData<T>;
}
