/**
 * Indexes host patterns by block ID. The content script only decodes blocks it uses.
 */
export function compileConfigText(text) {
  const exact = Object.create(null);
  const wildcards = Object.create(null);
  const global = [];
  const blocks = [];

  for (const section of text.replace(/\r\n/g, '\n').split(/\n={16,}\n/g)) {
    const lines = section.trim().split('\n');
    const patterns = [];
    let index = 0;
    while (index < lines.length && (lines[index]?.trim() ?? '') !== '') {
      patterns.push(lines[index]?.trim() ?? '');
      index += 1;
    }
    const commands = {};
    while (index < lines.length) {
      while (index < lines.length && (lines[index]?.trim() ?? '') === '') {
        index += 1;
      }
      const command = lines[index]?.trim();
      if (command === undefined) {
        break;
      }
      index += 1;
      const values = [];
      while (index < lines.length) {
        const line = lines[index] ?? '';
        if (line.trim() === '' && /^[A-Z][A-Z ]+$/.test((lines[index + 1] ?? '').trim())) {
          break;
        }
        values.push(line);
        index += 1;
      }
      commands[command] = values.join('\n').trim();
    }
    if (patterns.length === 0) {
      continue;
    }
    const blockId = blocks.length;
    blocks.push(JSON.stringify(commands));
    for (const rawPattern of patterns) {
      const clean = rawPattern.replace(/^\^/, '').replace(/\/$/, '').toLowerCase();
      if (clean === '*') {
        global.push(blockId);
      } else if (clean.startsWith('*.')) {
        (wildcards[clean.slice(2)] ??= []).push(blockId);
      } else if (clean !== '') {
        (exact[clean] ??= []).push(blockId);
      }
    }
  }

  return {exact, wildcards, global, blocks};
}
