import { frameReader, isNearby } from './PhoneLink';

test('TLS records can split headers and combine frames', () => {
  const received = jest.fn();
  const pending = jest.fn();
  const read = frameReader(received, pending);
  const data = Buffer.from('ffffffff0000000000000003616263000000017a', 'hex');
  read(data.subarray(0, 1));
  read(data.subarray(1, 13));
  read(data.subarray(13));
  expect(pending).toHaveBeenCalledTimes(1);
  expect(
    received.mock.calls.map(([value]) => value?.toString() ?? null),
  ).toEqual([null, 'abc', 'z']);
});

test.each([-2, 8 * 1024 * 1024 + 1])('rejects frame length %i', (size) => {
  const bytes = Buffer.alloc(4);
  bytes.writeInt32BE(size);
  expect(() => frameReader(jest.fn())(bytes)).toThrow();
});

test('discovery requires an address on the local subnet', () => {
  const networks = {
    wifi: [
      {
        address: '192.168.8.101',
        family: 'IPv4' as const,
        netmask: '255.255.254.0',
        internal: false,
        cidr: '192.168.8.101/23',
        mac: '',
      },
    ],
  };
  expect(isNearby('192.168.9.10', networks)).toBe(true);
  expect(isNearby('192.168.8.101', networks)).toBe(false);
  expect(isNearby('192.168.10.10', networks)).toBe(false);
  expect(isNearby('127.0.0.1', networks)).toBe(false);
});
