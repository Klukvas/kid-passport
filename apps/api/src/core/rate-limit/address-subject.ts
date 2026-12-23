import { isIPv6 } from 'node:net';

/**
 * What a per-address limit counts. One subscriber usually holds a whole IPv6 /64, so the /64 is
 * the subject; an IPv4-mapped address is its IPv4 address. Anything else is returned unchanged.
 */
export function addressSubject(address: string): string {
  const bare = address.replace(/%.*$/, '');
  if (!isIPv6(bare)) return address;
  // The URL parser writes every IPv6 address in one canonical hexadecimal form.
  const canonical = new URL(`http://[${bare}]`).hostname.slice(1, -1);
  const [head = '', tail] = canonical.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = Array<string>(8 - left.length - right.length).fill('0');
  const groups = [...left, ...zeros, ...right];
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
    return groups
      .slice(6)
      .flatMap((group) => {
        const value = parseInt(group, 16);
        return [value >> 8, value & 0xff];
      })
      .join('.');
  }
  return `${groups.slice(0, 4).join(':')}::/64`;
}
