import { SignJWT, jwtVerify } from "jose";

export type UserRole = "student" | "admin";

export interface AuthPrincipal {
  sub: string;
  role: UserRole;
}

export interface JwtConfig {
  secret: Uint8Array;
  issuer: string;
  audience: string;
}

export async function issueTestToken(
  principal: AuthPrincipal,
  config: JwtConfig,
  overrides?: {
    issuer?: string;
    audience?: string;
    expiresIn?: string | number;
    secret?: Uint8Array;
  }
): Promise<string> {
  const jwt = new SignJWT({ role: principal.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(principal.sub)
    .setIssuer(overrides?.issuer ?? config.issuer)
    .setAudience(overrides?.audience ?? config.audience)
    .setIssuedAt();

  if (typeof overrides?.expiresIn === "number") {
    jwt.setExpirationTime(overrides.expiresIn);
  } else {
    jwt.setExpirationTime(overrides?.expiresIn ?? "10m");
  }

  return jwt.sign(overrides?.secret ?? config.secret);
}

export async function verifyAccessToken(
  token: string,
  config: JwtConfig
): Promise<AuthPrincipal> {
  const { payload } = await jwtVerify(token, config.secret, {
    algorithms: ["HS256"],
    issuer: config.issuer,
    audience: config.audience,
  });

  if (typeof payload.sub !== "string" || !payload.sub.trim()) {
    throw new Error("Missing sub claim");
  }
  if (payload.role !== "student" && payload.role !== "admin") {
    throw new Error("Invalid role claim");
  }

  return { sub: payload.sub, role: payload.role };
}