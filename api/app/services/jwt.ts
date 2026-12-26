import { SignJWT, jwtVerify } from 'jose'
import env from '#start/env'

/** What the token says about the user. Anyone can read it, but only we can sign it. */
export interface LoggedInUser {
  id: number
  organizationId: number
}

const ALGORITHM = 'HS256'
const key = new TextEncoder().encode(env.get('APP_KEY').release())

export function createToken({ id, organizationId }: LoggedInUser): Promise<string> {
  return new SignJWT({ id, organizationId })
    .setProtectedHeader({ alg: ALGORITHM })
    .setExpirationTime('8 hours')
    .sign(key)
}

/** Fails if the token was changed, signed with another key, or has expired. */
export async function readToken(token: string): Promise<LoggedInUser> {
  const { payload } = await jwtVerify<LoggedInUser>(token, key, { algorithms: [ALGORITHM] })
  return { id: payload.id, organizationId: payload.organizationId }
}
