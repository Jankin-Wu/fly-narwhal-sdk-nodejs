import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AnalysisWatcher,
  AuthCodeError,
  ClientVersionTooLowError,
  FlyNarwhalError,
  ServerUnreachableError,
} from '../dist/src/index.js';

class FakeAnalysisSource {
  constructor({ statuses, segments = null }) {
    this.statuses = statuses;
    this.segmentsValue = segments;
    this.statusCalls = 0;
    this.segmentCalls = 0;
    this.requestedTypes = [];
    this.requestedGuids = [];
  }

  async status(options) {
    this.statusCalls++;
    this.requestedTypes.push(options.type);
    this.requestedGuids.push(options.guid);
    const index = Math.min(this.statusCalls - 1, this.statuses.length - 1);
    const value = this.statuses[index];
    if (value instanceof Error) throw value;
    return value;
  }

  async segments() {
    this.segmentCalls++;
    return (
      this.segmentsValue ?? {
        intro: null,
        credits: null,
        recap: null,
        preview: null,
        commercials: [],
        raw: {},
      }
    );
  }
}

async function collect(generator) {
  const out = [];
  for await (const snapshot of generator) out.push(snapshot);
  return out;
}

const fast = { pollIntervalMs: 1 };

test('polls PENDING -> IN_PROGRESS -> COMPLETED and loads segments', async () => {
  const source = new FakeAnalysisSource({
    statuses: ['PENDING', 'IN_PROGRESS', 'COMPLETED'],
    segments: {
      intro: { start: 5, end: 30, valid: true, raw: {} },
      credits: null,
      recap: null,
      preview: null,
      commercials: [],
      raw: {},
    },
  });
  const watcher = new AnalysisWatcher(source);

  const snapshots = await collect(
    watcher.watch({ type: 'episode', guid: 'episode-guid', ...fast }),
  );

  assert.deepEqual(
    snapshots.map((snapshot) => snapshot.status),
    ['PENDING', 'IN_PROGRESS', 'COMPLETED'],
  );
  assert.deepEqual(
    snapshots.map((snapshot) => snapshot.isTerminal),
    [false, false, true],
  );
  assert.equal(snapshots.at(-1).segments.intro.start, 5);
  assert.equal(snapshots.at(-1).error, null);
  assert.equal(source.statusCalls, 3);
  assert.equal(source.segmentCalls, 1);
  assert.deepEqual([...new Set(source.requestedTypes)], ['EPISODE']);
});

test('a season terminal snapshot does not request episode segments', async () => {
  const source = new FakeAnalysisSource({ statuses: ['COMPLETED'] });
  const watcher = new AnalysisWatcher(source);

  const snapshot = await watcher.waitForCompletion({
    type: 'season',
    guid: 'season-guid',
    ...fast,
  });

  assert.equal(snapshot.isTerminal, true);
  assert.equal(snapshot.segments, null);
  assert.equal(source.segmentCalls, 0);
  assert.equal(source.requestedTypes[0], 'SEASON');
});

test('FAILED is terminal and carries an error without loading segments', async () => {
  const source = new FakeAnalysisSource({
    statuses: ['IN_PROGRESS', 'FAILED'],
  });
  const watcher = new AnalysisWatcher(source);

  const snapshot = await watcher.waitForCompletion({
    type: 'episode',
    guid: 'episode-guid',
    ...fast,
  });

  assert.equal(snapshot.status, 'FAILED');
  assert.equal(snapshot.isTerminal, true);
  assert.ok(snapshot.error instanceof FlyNarwhalError);
  assert.equal(snapshot.segments, null);
  assert.equal(source.segmentCalls, 0);
});

test('PARTIAL_SUCCESS is terminal and still loads segments', async () => {
  const source = new FakeAnalysisSource({ statuses: ['PARTIAL_SUCCESS'] });
  const watcher = new AnalysisWatcher(source);

  const snapshot = await watcher.waitForCompletion({
    type: 'episode',
    guid: 'episode-guid',
    ...fast,
  });

  assert.equal(snapshot.status, 'PARTIAL_SUCCESS');
  assert.equal(snapshot.isTerminal, true);
  assert.equal(snapshot.error, null);
  assert.equal(source.segmentCalls, 1);
});

test('startupGracePolls keeps polling through early non-running states', async () => {
  const source = new FakeAnalysisSource({
    statuses: ['COMPLETED', 'COMPLETED', 'COMPLETED'],
  });
  const watcher = new AnalysisWatcher(source);

  const snapshots = await collect(
    watcher.watch({
      type: 'season',
      guid: 'season-guid',
      pollIntervalMs: 1,
      startupGracePolls: 2,
    }),
  );

  assert.equal(snapshots.length, 3);
  assert.deepEqual(
    snapshots.map((snapshot) => snapshot.isTerminal),
    [false, false, true],
  );
  assert.equal(source.statusCalls, 3);
});

test('startup grace ends once a running state is observed', async () => {
  const source = new FakeAnalysisSource({
    statuses: ['IN_PROGRESS', 'COMPLETED'],
  });
  const watcher = new AnalysisWatcher(source);

  const snapshots = await collect(
    watcher.watch({
      type: 'season',
      guid: 'season-guid',
      pollIntervalMs: 1,
      startupGracePolls: 5,
    }),
  );

  assert.equal(snapshots.length, 2);
  assert.equal(snapshots.at(-1).isTerminal, true);
  assert.equal(source.statusCalls, 2);
});

test('retries retryable network errors and then completes', async () => {
  const source = new FakeAnalysisSource({
    statuses: [
      new ServerUnreachableError('down'),
      'IN_PROGRESS',
      'COMPLETED',
    ],
  });
  const watcher = new AnalysisWatcher(source);

  const snapshots = await collect(
    watcher.watch({ type: 'episode', guid: 'episode-guid', ...fast }),
  );

  assert.deepEqual(
    snapshots.map((snapshot) => snapshot.status),
    ['IN_PROGRESS', 'COMPLETED'],
  );
  assert.equal(source.statusCalls, 3);
  assert.equal(source.segmentCalls, 1);
});

test('a non-retryable error ends the stream with the error', async () => {
  const source = new FakeAnalysisSource({
    statuses: [new AuthCodeError(4103, 'code disabled')],
  });
  const watcher = new AnalysisWatcher(source);

  const snapshots = await collect(
    watcher.watch({ type: 'episode', guid: 'episode-guid', ...fast }),
  );

  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].isTerminal, true);
  assert.ok(snapshots[0].error instanceof AuthCodeError);
  assert.equal(source.statusCalls, 1);
});

test('returning from the generator stops further status requests', async () => {
  const source = new FakeAnalysisSource({ statuses: ['PENDING'] });
  const watcher = new AnalysisWatcher(source);
  const generator = watcher.watch({
    type: 'episode',
    guid: 'episode-guid',
    pollIntervalMs: 20,
  });

  const first = await generator.next();
  assert.equal(first.done, false);
  await generator.return();

  const callsAfterCancel = source.statusCalls;
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(source.statusCalls, callsAfterCancel);
});

test('AbortSignal stops the watch immediately', async () => {
  const source = new FakeAnalysisSource({ statuses: ['PENDING'] });
  const watcher = new AnalysisWatcher(source);
  const controller = new AbortController();
  const snapshots = [];

  for await (const snapshot of watcher.watch({
    type: 'episode',
    guid: 'episode-guid',
    pollIntervalMs: 5,
    signal: controller.signal,
  })) {
    snapshots.push(snapshot);
    controller.abort();
  }

  assert.equal(snapshots.length, 1);
  assert.equal(source.statusCalls, 1);
});

test('waitForCompletion returns the terminal snapshot', async () => {
  const source = new FakeAnalysisSource({
    statuses: ['PENDING', 'COMPLETED'],
  });
  const watcher = new AnalysisWatcher(source);

  const snapshot = await watcher.waitForCompletion({
    type: 'episode',
    guid: 'episode-guid',
    ...fast,
  });

  assert.equal(snapshot.status, 'COMPLETED');
  assert.equal(snapshot.isTerminal, true);
  assert.notEqual(snapshot.segments, null);
});

test('the overall timeout ends the watch with a timeout error', async () => {
  const source = new FakeAnalysisSource({ statuses: ['PENDING'] });
  const watcher = new AnalysisWatcher(source);

  const snapshots = await collect(
    watcher.watch({
      type: 'episode',
      guid: 'episode-guid',
      pollIntervalMs: 2,
      timeoutMs: 15,
      loadSegmentsOnSuccess: false,
    }),
  );

  assert.equal(snapshots.at(-1).isTerminal, true);
  assert.equal(snapshots.at(-1).status, 'PENDING');
  assert.ok(snapshots.at(-1).error instanceof Error);
});

test('checkClientVersion reports 4001 and tolerates other probe failures', async () => {
  const tooLow = new AnalysisWatcher(
    new FakeAnalysisSource({
      statuses: [new ClientVersionTooLowError('please upgrade')],
    }),
  );
  const rejected = await tooLow.checkClientVersion();
  assert.equal(rejected.ok, false);
  assert.equal(rejected.message, 'please upgrade');

  const source = new FakeAnalysisSource({
    statuses: [new FlyNarwhalError('guid required', { code: 500 })],
  });
  const watcher = new AnalysisWatcher(source);
  const allowed = await watcher.checkClientVersion();
  assert.equal(allowed.ok, true);
  assert.equal(source.requestedTypes[0], 'SEASON');
  assert.equal(source.requestedGuids[0], '');
});
