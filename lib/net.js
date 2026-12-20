// Keeps requests made for invited users out of the server's own network.
import { lookup } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { Agent, fetch as agentFetch } from 'undici';

const internal = new BlockList();
for (const [address, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16]]) internal.addSubnet(address, bits);
internal.addAddress('::', 'ipv6');
internal.addAddress('::1', 'ipv6');
internal.addSubnet('fc00::', 7, 'ipv6');
internal.addSubnet('fe80::', 10, 'ipv6');

export const isInternal = (address) => internal.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');

const PRIVATE = 'That address is on a private network. Only the admin can save those.';

// Checked as the connection is made, so a name can't give a different answer the second time it is asked.
const agent = new Agent({
  connect: {
    lookup(hostname, options, done) {
      lookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) return done(err);
        if (addresses.some((a) => isInternal(a.address))) return done(new Error(PRIVATE));
        if (options.all) return done(null, addresses);
        done(null, addresses[0].address, addresses[0].family);
      });
    },
  },
});

// Like fetch, for public addresses only. Each redirect is checked too.
export async function fetchPublic(address, options) {
  let url = new URL(address);
  for (let hop = 0; hop < 6; hop++) {
    // An address written as numbers is never looked up, so it is checked here.
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!['http:', 'https:'].includes(url.protocol) || (isIP(host) && isInternal(host))) throw new Error(PRIVATE);
    const res = await agentFetch(url, { ...options, redirect: 'manual', dispatcher: agent })
      .catch((err) => { throw err.cause?.message === PRIVATE ? err.cause : err; });
    const location = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (!location) return res;
    await res.body?.cancel();
    url = new URL(location, url);
  }
  throw new Error('The page redirected too many times.');
}
