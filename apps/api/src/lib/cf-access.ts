import { base64UrlToBytes } from "@jobi/shared";

interface JwkKey extends JsonWebKey {
  kid?: string;
}

interface JwksResponse {
  keys?: JwkKey[];
}

interface AccessJwtHeader {
  alg?: string;
  kid?: string;
}

interface AccessJwtPayload {
  email?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
}

const jwksMemCache = new Map<string, { expiresAt: number; keys: JwkKey[] }>();

async function fetchJwks(
  teamDomain: string,
  kv?: KVNamespace,
): Promise<JwkKey[]> {
  const now = Date.now();
  const memHit = jwksMemCache.get(teamDomain);
  if (memHit && memHit.expiresAt > now) {
    return memHit.keys;
  }

  const kvKey = `cf_access_jwks:${teamDomain}`;
  if (kv) {
    const cached = await kv.get(kvKey);
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as JwkKey[];
        jwksMemCache.set(teamDomain, { expiresAt: now + 5 * 60_000, keys: parsed });
        return parsed;
      } catch {
        // ignore bad cache entry
      }
    }
  }

  const normalizedDomain = teamDomain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  const res = await fetch(`https://${normalizedDomain}/cdn-cgi/access/certs`);
  if (!res.ok) {
    throw new Error(`Failed to fetch Cloudflare Access JWKS (${res.status})`);
  }
  const data = (await res.json()) as JwksResponse;
  const keys = data.keys ?? [];

  jwksMemCache.set(teamDomain, { expiresAt: now + 5 * 60_000, keys });
  if (kv && keys.length > 0) {
    await kv.put(kvKey, JSON.stringify(keys), { expirationTtl: 3600 });
  }
  return keys;
}

function decodeJsonSegment<T>(segment: string): T {
  const bytes = base64UrlToBytes(segment);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

/**
 * Verifies a Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`) using RS256 + JWKS.
 * Returns the verified email address or null if invalid.
 */
export async function verifyCloudflareAccessJwt(
  jwt: string,
  teamDomain: string,
  expectedAud: string,
  kv?: KVNamespace,
): Promise<{ email: string } | null> {
  const parts = jwt.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return null;
  }

  let header: AccessJwtHeader;
  let payload: AccessJwtPayload;
  try {
    header = decodeJsonSegment<AccessJwtHeader>(parts[0]);
    payload = decodeJsonSegment<AccessJwtPayload>(parts[1]);
  } catch {
    return null;
  }

  if (header.alg !== "RS256" || !header.kid || !payload.email) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
  if (typeof payload.nbf === "number" && payload.nbf > nowSec + 60) return null;

  const audList = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === "string"
      ? [payload.aud]
      : [];
  if (!audList.includes(expectedAud)) return null;

  const normalizedDomain = teamDomain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (payload.iss !== `https://${normalizedDomain}`) return null;

  const keys = await fetchJwks(normalizedDomain, kv);
  const matchingKey = keys.find((k) => k.kid === header.kid);
  if (!matchingKey) return null;

  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    matchingKey,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToBytes(parts[2]);

  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    signature as Uint8Array<ArrayBuffer>,
    signingInput,
  );

  if (!valid) return null;
  return { email: payload.email.toLowerCase() };
}
