import {
  addressesLine,
  memoryOf,
  parseAddresses,
  parsePorts,
  parsePublicIpv4Addresses,
  portOf,
  portsLine,
} from './node-settings';

describe('the Nodes pages’ forms', () => {
  it('takes a memory limit from 64 to 4096 MB', () => {
    expect(['64', ' 128 ', '4096'].map(memoryOf)).toEqual([64, 128, 4096]);
    expect(['63', '4097', '', '1e3', '12.5', '-1'].map(memoryOf)).toEqual(Array(6).fill(null));
  });

  it('takes a port from 1 to 65535', () => {
    expect(['1', '65535'].map(portOf)).toEqual([1, 65535]);
    expect(['0', '65536', 'ssh'].map(portOf)).toEqual([null, null, null]);
  });

  it('reads and writes allowed ports', () => {
    const typed = parsePorts('tcp/22, UDP/53');
    expect(typed).toEqual({
      value: [
        { protocol: 'tcp', port: 22 },
        { protocol: 'udp', port: 53 },
      ],
    });
    expect('value' in typed && portsLine(typed.value)).toBe('tcp/22, udp/53');
    expect(parsePorts('  ')).toEqual({ value: [] });
    expect(parsePorts('tcp/22 icmp/1')).toEqual({
      problem: '“icmp/1” is no port. Write it as tcp/22 or udp/53.',
    });
    expect(parsePorts('tcp/70000')).toHaveProperty('problem');
  });

  it('reads and writes public addresses, IPv6 in brackets', () => {
    const typed = parseAddresses('203.0.113.7:27812, [2001:db8::7]:27812');
    expect(typed).toEqual({
      value: [
        { address: '203.0.113.7', port: 27812 },
        { address: '2001:db8::7', port: 27812 },
      ],
    });
    expect('value' in typed && addressesLine(typed.value)).toBe(
      '203.0.113.7:27812, [2001:db8::7]:27812',
    );
    expect(parseAddresses('203.0.113.7')).toHaveProperty('problem');
    expect(parseAddresses('2001:db8::7:27812')).toHaveProperty('problem');
  });

  it('reads 1 to 8 public IPv4 addresses for a public endpoint (qits-5995)', () => {
    expect(parsePublicIpv4Addresses('203.0.113.10, 198.51.100.4')).toEqual({
      value: ['203.0.113.10', '198.51.100.4'],
    });
    expect(parsePublicIpv4Addresses('  ')).toHaveProperty('problem');
    expect(parsePublicIpv4Addresses('203.0.113.999')).toHaveProperty('problem');
    expect(parsePublicIpv4Addresses('2001:db8::1')).toHaveProperty('problem');
    expect(
      parsePublicIpv4Addresses(
        '203.0.113.1 203.0.113.2 203.0.113.3 203.0.113.4 203.0.113.5 203.0.113.6 203.0.113.7 203.0.113.8 203.0.113.9',
      ),
    ).toHaveProperty('problem');
  });
});
