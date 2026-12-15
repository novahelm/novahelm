// atproto record keys (TIDs): 53 bits of microseconds and 10 bits of clock id, base32-sortable.
const ALPHABET = '234567abcdefghijklmnopqrstuvwxyz';

export function tid(nowMs = Date.now(), clockId = Math.floor(Math.random() * 1024)): string {
  let n = (BigInt(Math.floor(nowMs * 1000)) << 10n) | BigInt(clockId & 1023);
  let s = '';
  for (let i = 0; i < 13; i++) {
    s = ALPHABET[Number(n & 31n)] + s;
    n >>= 5n;
  }
  return s;
}
