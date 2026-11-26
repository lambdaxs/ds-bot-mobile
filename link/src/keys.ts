import { x25519 } from '@noble/curves/ed25519'
import { hmac } from '@noble/hashes/hmac'
import { sha256 } from '@noble/hashes/sha256'
import { randomBytes } from '@noble/ciphers/webcrypto'

export interface KeyPair {
  publicKey: string
  privateKey: string
}

export function generateKeyPair(privateKeyBytes?: Uint8Array): KeyPair {
  const privateKey = privateKeyBytes ?? x25519.utils.randomPrivateKey()
  if (privateKey.byteLength !== 32) throw new Error('X25519 private keys must be 32 bytes')
  return {
    privateKey: toBase64Url(privateKey),
    publicKey: toBase64Url(x25519.getPublicKey(privateKey)),
  }
}

/** A device's id is derived from its identity key, so the Server can check one against the other. */
export function deviceIdFor(publicKey: string): string {
  const key = fromBase64Url(publicKey)
  if (key.byteLength !== 32) throw new Error('X25519 public keys must be 32 bytes')
  return `d-${toBase64Url(sha256(key).slice(0, 16))}`
}

/** Shared X25519 secret between a local private key and a peer's public key. */
export function sharedSecret(privateKey: string, peerPublicKey: string): Uint8Array {
  const priv = fromBase64Url(privateKey)
  const pub = fromBase64Url(peerPublicKey)
  if (priv.byteLength !== 32 || pub.byteLength !== 32) throw new Error('X25519 keys must be 32 bytes')
  return x25519.getSharedSecret(priv, pub)
}

/** Sign a gateway HTTP request with the paired device's X25519 shared secret (HMAC-SHA256). */
export function signGatewayRequest(input: {
  privateKey: string
  hostKey: string
  deviceId: string
  method: string
  pathname: string
  timestamp?: number
  nonce?: string
}): { device: string; timestamp: string; nonce: string; signature: string } {
  const secret = sharedSecret(input.privateKey, input.hostKey)
  const timestamp = String(input.timestamp ?? Date.now())
  const nonce = input.nonce ?? randomToken(16)
  const message = `dsbot-mobile-v1\n${input.method.toUpperCase()}\n${input.pathname}\n${input.deviceId}\n${timestamp}\n${nonce}`
  const sig = hmac(sha256, secret, new TextEncoder().encode(message))
  return { device: input.deviceId, timestamp, nonce, signature: toBase64Url(sig) }
}

export function randomToken(bytes = 32): string {
  return toBase64Url(randomBytes(bytes))
}

export function toBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, byte => String.fromCharCode(byte)).join('')
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

export function fromBase64Url(value: string): Uint8Array {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/')
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0))
}
