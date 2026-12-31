import { fromBase64Url } from './base64'

/**
 * Biometric unlock (Face ID / fingerprint) via a WebAuthn platform credential. Like the
 * PIN it only hides the screen: there is no server, so the assertion's signature is not
 * verified. We only check that the device reports a successful user verification.
 */

export const BIOMETRIC_TIMEOUT_MS = 60_000

/** Authenticator data layout: 32-byte RP ID hash, then one flags byte. */
const FLAGS_OFFSET = 32
const FLAG_USER_VERIFIED = 0x04

/** True when the authenticator says the user passed biometrics or the device passcode. */
export function isUserVerified(authenticatorData: ArrayBuffer | Uint8Array): boolean {
  const bytes = new Uint8Array(authenticatorData)
  return bytes.length > FLAGS_OFFSET && (bytes[FLAGS_OFFSET] & FLAG_USER_VERIFIED) !== 0
}

/** Options for creating the credential on this device's built-in authenticator. */
export function creationOptions(challenge: Uint8Array<ArrayBuffer>, userId: Uint8Array<ArrayBuffer>): PublicKeyCredentialCreationOptions {
  return {
    challenge,
    // No rp.id: the browser uses the current domain, so the credential is tied to it.
    rp: { name: 'Money Tracker' },
    user: { id: userId, name: 'Money Tracker', displayName: 'Money Tracker' },
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 }, // ES256
      { type: 'public-key', alg: -257 }, // RS256
    ],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    attestation: 'none',
    timeout: BIOMETRIC_TIMEOUT_MS,
  }
}

/** Options for asking the stored credential to verify the user. */
export function requestOptions(challenge: Uint8Array<ArrayBuffer>, credentialId: string): PublicKeyCredentialRequestOptions {
  return {
    challenge,
    allowCredentials: [{ type: 'public-key', id: fromBase64Url(credentialId), transports: ['internal'] }],
    userVerification: 'required',
    timeout: BIOMETRIC_TIMEOUT_MS,
  }
}
