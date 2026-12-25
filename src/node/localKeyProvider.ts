/**
 * LocalKeyProvider — OS-backed (Windows DPAPI) user-scoped key lifecycle.
 *
 * - Generates a 256-bit random key once on first-time setup.
 * - Protects it at rest using Windows DPAPI (CurrentUser scope) in %LOCALAPPDATA%\Atom\memory.key.dpapi.
 * - Fails closed if an existing key file is corrupted or inaccessible (never silently regenerates).
 * - Supports explicit key rotation.
 */

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export function getDefaultKeyPath(): string {
  const base = process.env.LOCALAPPDATA || homedir();
  return join(base, 'Atom', 'memory.key.dpapi');
}

function dpapiProtect(plaintext: string): string {
  if (process.platform !== 'win32') {
    throw new Error('DPAPI key protection is only supported on Windows.');
  }
  const ps = `
    $sec = ConvertTo-SecureString -String ${JSON.stringify(plaintext)} -AsPlainText -Force
    ConvertFrom-SecureString -SecureString $sec
  `;
  const res = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8',
  });
  if (res.status !== 0 || !res.stdout.trim()) {
    throw new Error(`DPAPI protect failed: ${res.stderr || 'unknown error'}`);
  }
  return res.stdout.trim();
}

function dpapiUnprotect(protectedText: string): string {
  if (process.platform !== 'win32') {
    throw new Error('DPAPI key unprotection is only supported on Windows.');
  }
  const ps = `
    $sec = ConvertTo-SecureString -String ${JSON.stringify(protectedText.trim())}
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try { [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr) }
    finally { [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  `;
  const res = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    encoding: 'utf8',
  });
  if (res.status !== 0 || !res.stdout.trim()) {
    throw new Error(`DPAPI unprotect failed: ${res.stderr || 'key corrupted or inaccessible'}`);
  }
  return res.stdout.trim();
}

export class LocalKeyProvider {
  constructor(private readonly keyPath: string = getDefaultKeyPath()) {}

  /**
   * Load existing DPAPI-protected key, or initialize once if `createIfMissing` is true.
   * Fails closed if the key file exists but cannot be decrypted or is invalid.
   */
  getOrCreateKey(createIfMissing = true): string {
    if (existsSync(this.keyPath)) {
      const protectedText = readFileSync(this.keyPath, 'utf8').trim();
      if (!protectedText) {
        throw new Error('Protected key file is empty; failing closed.');
      }
      const key = dpapiUnprotect(protectedText);
      if (key.length < 32) {
        throw new Error('Unprotected key is invalid; failing closed.');
      }
      return key;
    }

    if (!createIfMissing) {
      throw new Error(`Protected key missing at ${this.keyPath}; failing closed.`);
    }

    const newKey = randomBytes(32).toString('hex');
    this.writeProtectedKey(newKey);
    return newKey;
  }

  rotateKey(): string {
    const newKey = randomBytes(32).toString('hex');
    this.writeProtectedKey(newKey);
    return newKey;
  }

  private writeProtectedKey(plaintextKey: string): void {
    const dir = dirname(this.keyPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    const protectedText = dpapiProtect(plaintextKey);
    const tmpPath = `${this.keyPath}.tmp.${process.pid}`;
    writeFileSync(tmpPath, protectedText, 'utf8');
    renameSync(tmpPath, this.keyPath);
  }
}
