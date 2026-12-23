import {test} from "node:test";
import assert from "node:assert/strict";
import {chunkSize, receiver, sender, maxSize} from "../shared/transfer.ts";

test("4 MiB+ roundtrip with ordered ACKs, including the final short block", () => {
  const bytes = new Uint8Array(10 * chunkSize + 7).map((_,i) => i % 251);
  const next = sender(bytes, 12), stream = receiver(bytes.length);
  let index = 0;
  while (true) {
    const m = next(index);
    assert.equal(m.id,12);
    assert.ok(JSON.stringify(m).length < 4194304);
    if (m.type === "end") break;
    assert.equal(next(index), undefined);
    index = stream.append(m.index, m.data);
  }
  assert.deepEqual(stream.finish(), bytes);
});

test("reject invalid length, early end, reordering, duplicate and short blocks", () => {
  for (const n of [-1, 0, 0.1, NaN, maxSize+1]) assert.throws(() => receiver(n));
  const stream = receiver(2);
  assert.throws(() => stream.finish());
  assert.throws(() => stream.append(1,"AAE="));
  assert.throws(() => stream.append(0,"AA=="));
  assert.equal(stream.append(0,"AAE="),1);
  assert.throws(() => stream.append(0,"AAE="));
  assert.deepEqual(stream.finish(), Uint8Array.of(0,1));
});
