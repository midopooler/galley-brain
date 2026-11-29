import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildMesh, nearestBrain, type PeerLike } from '../src/mesh/topology.ts'

const peer = (key: string, meta: Record<string, unknown>, conns: [string, string, string][]): PeerLike => ({
  peerKey: key,
  deviceName: `${key}-host`,
  peerMetadata: meta,
  isConnectedToDittoServer: false,
  connections: conns.map(([a, b, t]) => ({ id: `${a}<->${b}:${t}`, connectionType: t, peer1: a, peer2: b })),
})

// A (local) —BLE— B —BLE— PI ; A —AWDL+BLE— C ; C —BLE— PI ; D isolated (known via gossip, no path)
const graph = {
  localPeer: peer('A', { n: 'Priya', r: 'crew' }, [['A', 'B', 'Bluetooth'], ['A', 'C', 'P2PWiFi'], ['A', 'C', 'Bluetooth']]),
  remotePeers: [
    peer('B', { n: 'Sam', r: 'crew' }, [['A', 'B', 'Bluetooth'], ['B', 'PI', 'Bluetooth']]),
    peer('C', { r: 'crew' }, [['A', 'C', 'P2PWiFi'], ['C', 'PI', 'Bluetooth']]),
    peer('PI', { n: 'Galley Brain', r: 'brain' }, [['B', 'PI', 'Bluetooth']]),
    peer('D', {}, []),
  ],
}

test('direct links carry their transports, deduped and sorted', () => {
  const v = buildMesh(graph)
  const c = v.peers.find((p) => p.peerKey === 'C')!
  assert.deepEqual(c.direct, ['Bluetooth', 'P2PWiFi'])
  assert.equal(c.hops, 1)
  assert.equal(c.name, 'C-host', 'falls back to deviceName when metadata has no name')
})

test('hop counts and next hop come from BFS over all known links', () => {
  const v = buildMesh(graph)
  const pi = v.peers.find((p) => p.peerKey === 'PI')!
  assert.equal(pi.hops, 2)
  assert.deepEqual(pi.direct, [])
  assert.equal(pi.via, 'B', 'ties broken by sorted peer key')
  assert.equal(v.local.hops, 0)
})

test('known-but-unreachable peers have null hops and sort last', () => {
  const v = buildMesh(graph)
  assert.equal(v.peers.at(-1)!.peerKey, 'D')
  assert.equal(v.peers.at(-1)!.hops, null)
})

test('links are unique per peer pair', () => {
  const v = buildMesh(graph)
  assert.equal(v.links.length, 4)
  assert.deepEqual(v.links.find((l) => l.a === 'A' && l.b === 'C')!.types, ['Bluetooth', 'P2PWiFi'])
})

test('nearestBrain finds the reachable brain', () => {
  assert.equal(nearestBrain(buildMesh(graph))?.name, 'Galley Brain')
  const lonely = { localPeer: peer('A', {}, []), remotePeers: [peer('PI', { r: 'brain' }, [])] }
  assert.equal(nearestBrain(buildMesh(lonely)), undefined)
})
