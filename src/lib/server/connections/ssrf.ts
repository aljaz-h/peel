import dns from 'node:dns/promises';
import net from 'node:net';

const ALWAYS_BLOCKED_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
  '169.254.169.254',
  '169.254.170.2',
  'fd00:ec2::254'
]);

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    num = (num << 8) | n;
  }
  return num >>> 0;
}

function inCidrV4(ipInt: number, base: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(base);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

/**
 * Classifies an IP address as:
 * - 'metadata_or_link_local': ALWAYS blocked (cloud metadata, link-local, unspecified, multicast)
 * - 'private': RFC1918, loopback, Tailscale CGNAT, ULA — allowed ONLY if `allowPrivateNetwork` is checked
 * - 'public': routable public IP
 */
export function classifyIpAddress(rawIp: string): 'metadata_or_link_local' | 'private' | 'public' {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');

  // Handle IPv4-mapped IPv6 like ::ffff:169.254.169.254
  const mappedMatch = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mappedMatch) {
    return classifyIpAddress(mappedMatch[1]!);
  }

  if (net.isIPv4(ip)) {
    const n = ipv4ToInt(ip);
    if (n === null) return 'metadata_or_link_local';
    // Always blocked: 0.0.0.0/8 (this network), 169.254.0.0/16 (link-local & cloud metadata), 224.0.0.0/4+
    if (
      inCidrV4(n, '0.0.0.0', 8) ||
      inCidrV4(n, '169.254.0.0', 16) ||
      inCidrV4(n, '224.0.0.0', 4) ||
      inCidrV4(n, '240.0.0.0', 4)
    ) {
      return 'metadata_or_link_local';
    }
    // Private / loopback / CGNAT (Tailscale 100.64.0.0/10)
    if (
      inCidrV4(n, '127.0.0.0', 8) ||
      inCidrV4(n, '10.0.0.0', 8) ||
      inCidrV4(n, '172.16.0.0', 12) ||
      inCidrV4(n, '192.168.0.0', 16) ||
      inCidrV4(n, '100.64.0.0', 10)
    ) {
      return 'private';
    }
    return 'public';
  }

  if (net.isIPv6(ip)) {
    // Always blocked: unspecified ::, AWS IPv6 metadata fd00:ec2::254, link-local fe80::/10, multicast ff00::/8
    if (
      ip === '::' ||
      ip === '0:0:0:0:0:0:0:0' ||
      ip === 'fd00:ec2::254' ||
      /^fe[89ab][0-9a-f]:/.test(ip) ||
      ip.startsWith('ff')
    ) {
      return 'metadata_or_link_local';
    }
    // Private: loopback ::1, unique local fc00::/7 (fc.. / fd..)
    if (ip === '::1' || ip === '0:0:0:0:0:0:0:1' || ip.startsWith('fc') || ip.startsWith('fd')) {
      return 'private';
    }
    return 'public';
  }

  return 'metadata_or_link_local';
}

export async function validateOutboundUrl(
  rawUrl: string,
  options: { allowPrivateNetwork: boolean }
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid webhook URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Webhook URL must use http:// or https://.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname || ALWAYS_BLOCKED_HOSTS.has(hostname)) {
    throw new Error('Blocked URL: cloud metadata and link-local addresses are never allowed.');
  }

  if (net.isIP(hostname)) {
    const cls = classifyIpAddress(hostname);
    if (cls === 'metadata_or_link_local') {
      throw new Error('Blocked URL: cloud metadata and link-local addresses are never allowed.');
    }
    if (cls === 'private' && !options.allowPrivateNetwork) {
      throw new Error(
        'Private network URL blocked. Tick "Allow private network URL" if this points to your local network or Tailscale.'
      );
    }
    return parsed;
  }

  // Resolve DNS and validate EVERY returned address
  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Could not resolve hostname "${hostname}".`);
  }
  if (records.length === 0) {
    throw new Error(`Hostname "${hostname}" resolved to no addresses.`);
  }

  for (const rec of records) {
    const cls = classifyIpAddress(rec.address);
    if (cls === 'metadata_or_link_local') {
      throw new Error('Blocked URL: hostname resolves to a cloud metadata or link-local address.');
    }
    if (cls === 'private' && !options.allowPrivateNetwork) {
      throw new Error(
        'Private network URL blocked. Tick "Allow private network URL" if this points to your local network or Tailscale.'
      );
    }
  }

  return parsed;
}

/**
 * Fetches an outbound URL with strict SSRF validation on the initial URL AND every redirect hop
 * (max 3 redirects), never following redirects into cloud metadata, link-local, or disallowed
 * private network addresses.
 */
export async function safeOutboundFetch(
  rawUrl: string,
  init: RequestInit,
  options: { allowPrivateNetwork: boolean; timeoutMs?: number }
): Promise<Response> {
  let currentUrl = rawUrl;
  const maxRedirects = 3;
  const timeoutMs = options.timeoutMs ?? 8000;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    await validateOutboundUrl(currentUrl, { allowPrivateNetwork: options.allowPrivateNetwork });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(currentUrl, {
        ...init,
        redirect: 'manual',
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return res;
      if (hop === maxRedirects) {
        throw new Error('Too many redirects.');
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    return res;
  }

  throw new Error('Redirect limit exceeded.');
}
