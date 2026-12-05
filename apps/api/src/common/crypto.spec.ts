import { decrypt, deriveKey, encrypt, normalizeText, sha256, uuidV5 } from './crypto';

describe('crypto', () => {
  const key = deriveKey('a'.repeat(64));
  it('round-trips and uses a fresh IV each time', () => {
    const a = encrypt('héllo CV', key);
    expect(a).not.toContain('héllo');
    expect(decrypt(a, key)).toBe('héllo CV');
    expect(encrypt('héllo CV', key)).not.toBe(a);
  });
  it('round-trips empty and large text', () => {
    expect(decrypt(encrypt('', key), key)).toBe('');
    const big = 'x'.repeat(100_000);
    expect(decrypt(encrypt(big, key), key)).toBe(big);
  });
  it('rejects tampering and wrong keys', () => {
    const ct = encrypt('secret', key).split('.');
    ct[3] = Buffer.from('tampered!').toString('base64url');
    expect(() => decrypt(ct.join('.'), key)).toThrow();
    expect(() => decrypt(encrypt('secret', key), deriveKey('b'.repeat(64)))).toThrow();
    expect(() => decrypt('garbage', key)).toThrow(/format/);
  });
  it('derives 32-byte keys from hex, base64 or any string', () => {
    expect(deriveKey('ab'.repeat(32))).toHaveLength(32);
    expect(deriveKey(Buffer.alloc(32, 7).toString('base64'))).toEqual(Buffer.alloc(32, 7));
    expect(deriveKey('some long passphrase of arbitrary length........')).toHaveLength(32);
  });
  it('hashes whitespace-insensitively after normalising', () => {
    expect(sha256(normalizeText(' a  b\n c '))).toBe(sha256(normalizeText('a b c')));
  });
  it('uuidV5 is deterministic and well-formed', () => {
    const u = uuidV5('https://example.com');
    expect(u).toBe(uuidV5('https://example.com'));
    expect(u).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(uuidV5('a')).not.toBe(uuidV5('b'));
    expect(uuidV5('https://developer.mozilla.org/en-US/docs/Web/HTTP/Overview', '6ba7b811-9dad-11d1-80b4-00c04fd430c8')).toBeDefined();
  });
});
