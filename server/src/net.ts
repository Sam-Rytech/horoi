// Optional DNS override for local development.
// Some ISPs (seen in Lagos) fail to resolve *.bybit.com while public DNS works.
// Set DNS_SERVERS=1.1.1.1,8.8.8.8 in .env to resolve upstream hosts through those
// servers. Unset (e.g. on Fly) → normal system DNS.

import { Resolver } from 'node:dns';
import type { LookupFunction } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';

// Read lazily: scripts load .env after their static imports have run.
let cache: { servers: string[]; lookup?: LookupFunction; dispatcher?: Agent } | null = null;

function cfg() {
  if (cache) return cache;
  const servers = (process.env.DNS_SERVERS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const lookup = makeLookup(servers);
  cache = { servers, lookup, dispatcher: lookup ? new Agent({ connect: { lookup } }) : undefined };
  if (servers.length) console.log(`[net] resolving upstream hosts via ${servers.join(', ')}`);
  return cache;
}

function makeLookup(servers: string[]): LookupFunction | undefined {
  if (!servers.length) return undefined;
  const resolver = new Resolver({ timeout: 4000, tries: 2 });
  resolver.setServers(servers);
  return ((hostname: string, options: any, callback: any) => {
    if (typeof options === 'function') {
      callback = options;
      options = {};
    }
    resolver.resolve4(hostname, (err, addrs) => {
      if (err || !addrs.length) return callback(err ?? new Error(`no A record for ${hostname}`));
      if (options?.all) return callback(null, addrs.map((address) => ({ address, family: 4 })));
      callback(null, addrs[0], 4);
    });
  }) as LookupFunction;
}

/** Pass as `new WebSocket(url, { lookup: dnsLookup() })`. Undefined = system DNS. */
export const dnsLookup = (): LookupFunction | undefined => cfg().lookup;

/** fetch that honours DNS_SERVERS. */
export const httpFetch: typeof undiciFetch = (input, init) => {
  const d = cfg().dispatcher;
  return undiciFetch(input, d ? { ...init, dispatcher: d } : init);
};
