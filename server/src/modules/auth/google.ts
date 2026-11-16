import { OAuth2Client } from 'google-auth-library';

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  /** The Google Workspace domain (the `hd` claim), when the account belongs to one. */
  hostedDomain: string | null;
  name: string;
  nonce: string | undefined;
}

export interface GoogleVerifier {
  verify(credential: string): Promise<GoogleIdentity>;
}

export class GoogleTokenError extends Error {}

export function createGoogleVerifier(clientId: string): GoogleVerifier {
  const client = new OAuth2Client({ clientId });
  return {
    async verify(credential) {
      if (!clientId) throw new GoogleTokenError('Google sign-in is not configured');
      let payload;
      try {
        // Checks the signature against Google's keys, the audience, the issuer and expiry.
        const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
        payload = ticket.getPayload();
      } catch {
        throw new GoogleTokenError('Google could not verify this sign-in');
      }
      if (!payload?.sub || !payload.email)
        throw new GoogleTokenError('Google sign-in is missing account details');
      return {
        sub: payload.sub,
        email: payload.email.toLowerCase(),
        emailVerified: payload.email_verified === true,
        hostedDomain: payload.hd ?? null,
        name: payload.name ?? payload.email,
        nonce: payload.nonce,
      };
    },
  };
}
