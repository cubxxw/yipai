import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cycle, receiptJournal } from '../lib/runner.mjs';

const report = { key: '6.1', contest: 'walk', text: '虚构战报' };
const snapshot = { me: 'alice', jobs: [], outcomes: [], deliveries: [report] };
test('confirmed private delivery survives an ack outage and process restart without resending', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'receipt-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'receipt');
  const sent = [];
  let offline = true;
  const run = () =>
    cycle(
      async (op, b) => {
        if (op === 'sync') {
          assert.deepEqual(b.ids, ['walk']);
          return snapshot;
        }
        assert.equal(op, 'ack');
        assert.deepEqual(b.keys, [report.key]);
        if (offline) throw Error('offline');
        return { accepted: b.keys };
      },
      {
        deliver: async (item) => sent.push(item.key),
        journal: receiptJournal(file),
        contest: 'walk',
        player: 'alice',
      },
    );
  await assert.rejects(run, /offline/);
  assert.deepEqual(await receiptJournal(file).load(), {
    me: 'alice',
    contest: 'walk',
    key: report.key,
  });
  offline = false;
  assert.equal((await run()).sent, 1);
  assert.deepEqual(sent, [report.key]);
  assert.equal(await receiptJournal(file).load(), null);
});
test('failed sinks never ack, changed player stops before reading or delivery', async () => {
  const call = async (op) => {
    assert.equal(op, 'sync');
    return snapshot;
  };
  let attempts = 0;
  const deliver = async () => {
    attempts++;
    throw Error('sink failed');
  };
  assert.deepEqual((await cycle(call, { deliver })).faults, ['delivery']);
  await assert.rejects(cycle(call, { deliver, player: 'different' }), {
    status: 403,
  });
  assert.equal(attempts, 1);
});
test('a superseding revision is delivered even when an older receipt is still cached', async () => {
  let cleared = 0;
  const journal = {
    load: async () => ({ me: 'alice', key: '6.0', contest: 'walk' }),
    clear: async () => cleared++,
    remember: async () => {},
  };
  const delivered = [];
  await cycle(
    async (op) => (op === 'sync' ? snapshot : { accepted: ['6.1'] }),
    { journal, deliver: async (item) => delivered.push(item.key) },
  );
  assert.deepEqual(delivered, ['6.1']);
  assert.equal(cleared, 2);
});
