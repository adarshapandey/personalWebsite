export const USER_LIMIT = 1000;
export const HISTORY_LIMIT = 2500;
export const MESSAGE_OVERHEAD = 32;
export const TURNSTILE_ACTION = 'portfolio_chat';

const encoder = new TextEncoder();

export function historyBytes(messages) {
  return messages.reduce((total, { content }) =>
    total + encoder.encode(content).byteLength + MESSAGE_OVERHEAD, 0);
}

export function shortHistory(turns, question) {
  const messages = [...turns.slice(-11).flat(), { role: 'user', content: question }];
  while (messages.length > 1 && historyBytes(messages) > HISTORY_LIMIT) {
    messages.splice(0, 2);
  }
  return messages;
}

// Both the Worker and browser decode the protocol incrementally. Only answer
// text and recognized terminal events leave this reader.
export async function* chatEvents(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '';
  let data = [];
  let dataLength = 0;
  let finish;

  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });

      let start = 0;
      let newline;
      while ((newline = buffer.indexOf('\n', start)) !== -1) {
        const line = buffer.slice(start, newline).replace(/\r$/, '');
        start = newline + 1;
        if (line.startsWith('data:') || line === 'data') {
          const part = line.slice(5).replace(/^ /, '');
          dataLength += part.length + 1;
          if (dataLength > 65536) throw new Error('Oversized chat event');
          data.push(part);
        } else if (line === '' && data.length) {
          const event = data.join('\n');
          data = [];
          dataLength = 0;
          if (event === '[DONE]') {
            yield { finish: finish ?? 'stop' };
            return;
          }
          const frame = JSON.parse(event);
          if (!frame || frame.error) throw new Error('Invalid chat event');
          const choice = frame.choices?.[0];
          if (!choice) continue;
          if (typeof choice.delta?.content === 'string' && choice.delta.content) {
            yield { text: choice.delta.content };
          }
          if (choice.finish_reason != null) {
            if (!['stop', 'length'].includes(choice.finish_reason)) {
              throw new Error('Unrecognized chat completion');
            }
            finish = choice.finish_reason;
          }
        }
      }

      buffer = buffer.slice(start);
      if (buffer.length > 65536) throw new Error('Oversized chat line');
      if (done) {
        if (!finish || buffer || data.length) throw new Error('Interrupted chat stream');
        yield { finish };
        return;
      }
    }
  } finally {
    // Cancellation propagates to the upstream HTTP body when a consumer stops.
    try {
      await reader.cancel();
    } catch {
      // An errored body has already terminated.
    } finally {
      reader.releaseLock();
    }
  }
}
