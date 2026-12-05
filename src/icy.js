/**
 * ICY metadata is interleaved with the audio: `metaint` bytes of audio, then one
 * length byte (in 16-byte units), then that many bytes of `StreamTitle='...'`.
 *
 * The parser is deliberately a pure state machine so it can be tested against
 * arbitrary chunk boundaries without a socket.
 */
export function createIcyParser(metaint) {
  const size = Number(metaint);
  if (!Number.isFinite(size) || size <= 0) {
    return {
      push() {
        return [];
      }
    };
  }

  let remaining = size;
  let blockSize = -1;
  let block = Buffer.alloc(0);

  return {
    push(chunk) {
      const titles = [];
      let index = 0;

      while (index < chunk.length) {
        if (remaining > 0) {
          const step = Math.min(remaining, chunk.length - index);
          remaining -= step;
          index += step;
          continue;
        }

        if (blockSize < 0) {
          blockSize = chunk[index] * 16;
          index += 1;
          block = Buffer.alloc(0);
          if (blockSize === 0) {
            blockSize = -1;
            remaining = size;
          }
          continue;
        }

        const need = blockSize - block.length;
        const step = Math.min(need, chunk.length - index);
        block = Buffer.concat([block, chunk.subarray(index, index + step)]);
        index += step;

        if (block.length === blockSize) {
          const text = block.toString('utf8');
          const match = /StreamTitle='([^']*)'/.exec(text);
          if (match && match[1]) titles.push(match[1]);
          blockSize = -1;
          block = Buffer.alloc(0);
          remaining = size;
        }
      }

      return titles;
    }
  };
}
