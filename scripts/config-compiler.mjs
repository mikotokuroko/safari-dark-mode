/**
 * Indexes host patterns by block ID. The content script only decodes blocks it uses.
 */
function pushUnique(record, key, id) {
  const list = (record[key] ??= []);
  if (!list.includes(id)) {
    list.push(id);
  }
}

export function compileConfigText(text) {
  const exact = Object.create(null);
  const domains = Object.create(null);
  const paths = Object.create(null);
  const wildcards = [];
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
      const lower = rawPattern.toLowerCase();
      if (lower === '*') {
        global.push(blockId);
        continue;
      }
      const isAnchored = lower.startsWith('^');
      const withoutCaret = isAnchored ? lower.slice(1) : lower;
      const trimmed = withoutCaret.replace(/\/$/, '');
      if (trimmed === '') {
        continue;
      }
      const slashIndex = trimmed.indexOf('/');
      if (slashIndex === -1) {
        if (!trimmed.includes('*')) {
          pushUnique(isAnchored ? exact : domains, trimmed, blockId);
        } else if (!isAnchored && trimmed.startsWith('*.') && !trimmed.slice(2).includes('*')) {
          pushUnique(domains, trimmed.slice(2), blockId);
        } else {
          wildcards.push([lower, blockId]);
        }
      } else {
        const hostPart = trimmed.slice(0, slashIndex);
        const pathPart = trimmed.slice(slashIndex);
        const normalizedHost = hostPart.startsWith('*.') ? hostPart.slice(2) : hostPart;
        if (!isAnchored && normalizedHost !== '' && !normalizedHost.includes('*')) {
          (paths[normalizedHost] ??= []).push([pathPart, blockId]);
        } else {
          wildcards.push([lower, blockId]);
        }
      }
    }
  }

  return {exact, domains, paths, wildcards, global, blocks};
}
