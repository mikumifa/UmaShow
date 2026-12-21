import { createHash, createHmac } from 'crypto';
import { createSocket } from 'dgram';
import { networkInterfaces } from 'os';
import { isIPv4 } from 'net';
import { connect, type TLSSocket } from 'tls';

const PORT = 4640;
const BEACON = Buffer.from('UmaShow/1');
export type PhoneStatus = {
  enabled: boolean;
  paired: boolean;
  address?: string;
  code?: string;
  connected?: boolean;
  error?: string;
};

export function isNearby(ip: string, interfaces = networkInterfaces()) {
  if (!isIPv4(ip)) return false;
  return Object.values(interfaces)
    .flat()
    .some((net) => {
      if (
        !net ||
        net.internal ||
        net.family !== 'IPv4' ||
        net.address === ip ||
        net.netmask === '0.0.0.0'
      )
        return false;
      const local = net.address.split('.');
      const mask = net.netmask.split('.');
      return ip
        .split('.')
        .every(
          (octet, i) =>
            (Number(octet) & Number(mask[i])) ===
            (Number(local[i]) & Number(mask[i])),
        );
    });
}

// A single length-prefixed frame may cross many TLS records. Allocate only
// after checking the length. Zero is a heartbeat, -1 means pending approval.
export function frameReader(
  consume: (packet: Buffer | null) => void,
  pending?: () => void,
) {
  let part = Buffer.alloc(4);
  let offset = 0;
  let header = true;
  return (chunk: Buffer) => {
    let pos = 0;
    while (pos < chunk.length) {
      const n = chunk.copy(part, offset, pos);
      offset += n;
      pos += n;
      if (offset !== part.length) break;
      offset = 0;
      if (header) {
        const size = part.readInt32BE();
        if (size < -1 || size > 8 * 1024 * 1024)
          throw new Error('无效的数据长度');
        if (size === 0) consume(null);
        if (size === -1) pending?.();
        if (size <= 0) continue;
        part = Buffer.alloc(size);
        header = false;
      } else {
        consume(part);
        part = Buffer.alloc(4);
        header = true;
      }
    }
  };
}

export type PhoneSettings = { secret: string; pin?: string; enabled: boolean };

export function startPhoneLink(
  settings: PhoneSettings,
  save: (value: PhoneSettings) => void,
  notify: (status: PhoneStatus) => void,
  consume: (packet: Buffer) => void,
) {
  let socket: TLSSocket | undefined;
  let discovery: ReturnType<typeof createSocket> | undefined;
  let fingerprint = '';
  let authorized = false;
  let status: PhoneStatus = {
    enabled: settings.enabled,
    paired: !!settings.pin,
  };
  const update = (state: Partial<PhoneStatus> = {}) => {
    status = { enabled: settings.enabled, paired: !!settings.pin, ...state };
    notify(status);
  };
  const stop = () => {
    const old = discovery;
    discovery = undefined;
    try {
      old?.close();
    } catch (error) {
      // A failed bind can leave the discovery socket already closed.
      if (
        (error as NodeJS.ErrnoException).code !== 'ERR_SOCKET_DGRAM_NOT_RUNNING'
      )
        throw error;
    }
    socket?.destroy();
    socket = undefined;
    fingerprint = '';
    authorized = false;
  };
  const listen = () => {
    if (!settings.enabled || discovery) return;
    const udp = createSocket('udp4');
    discovery = udp;
    udp.on('error', () => {
      if (discovery !== udp) return;
      stop();
      update({ error: '无法监听 UDP 4640，请检查端口后重新启用' });
    });
    udp.on('message', (data, from) => {
      const { address } = from;
      if (
        socket ||
        discovery !== udp ||
        !data.equals(BEACON) ||
        !isNearby(address)
      )
        return;
      // Android uses a per-install self-signed certificate. Pin its SHA-256
      // fingerprint on first approval, and derive a different token per phone.
      const client = connect({
        host: address,
        port: PORT,
        rejectUnauthorized: false,
        minVersion: 'TLSv1.2',
      });
      socket = client;
      client.setTimeout(10000, () => client.destroy());
      client.on('error', () => client.destroy());
      client.once('close', () => {
        if (socket !== client) return;
        socket = undefined;
        fingerprint = '';
        authorized = false;
        update();
      });
      client.once('secureConnect', () => {
        if (client !== socket) return;
        const cert = client.getPeerCertificate();
        if (
          !cert?.fingerprint256 ||
          (settings.pin && cert.fingerprint256 !== settings.pin)
        ) {
          client.destroy();
          return;
        }
        fingerprint = cert.fingerprint256;
        const token = createHmac('sha256', Buffer.from(settings.secret, 'hex'))
          .update(fingerprint)
          .digest();
        const code = createHash('sha256')
          .update(token)
          .digest('hex')
          .slice(0, 6)
          .toUpperCase();
        update({ address, code: settings.pin ? undefined : code });
        client.write(token);
        const read = frameReader(
          (packet) => {
            if (client !== socket) return;
            authorized = true;
            if (fingerprint !== settings.pin) return;
            if (!status.connected) update({ address, connected: true });
            if (packet) consume(packet);
          },
          () => {
            if (
              client === socket &&
              settings.pin &&
              !status.code &&
              !authorized
            )
              update({ address, code });
          },
        );
        client.on('data', (chunk: Buffer) => {
          try {
            read(chunk);
          } catch {
            client.destroy();
          }
        });
      });
    });
    udp.bind(PORT);
  };
  listen();
  return {
    stop,
    status: () => status,
    configure(
      action: 'enable' | 'disable' | 'forget' | 'trust',
      code?: string,
    ) {
      if (action === 'trust') {
        if (!socket || !fingerprint || !code || code !== status.code)
          return status;
        settings.pin = fingerprint;
        update({ address: status.address, connected: authorized });
      } else {
        stop();
        if (action === 'forget') settings.pin = undefined;
        if (action !== 'forget') settings.enabled = action !== 'disable';
        update();
        listen();
      }
      save(settings);
      return status;
    },
  };
}
