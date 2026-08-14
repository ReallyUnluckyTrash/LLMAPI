import fs from 'fs/promises';

async function main() {
  const casesRaw = await fs.readFile(new URL('../evals/cases.json', import.meta.url), 'utf8');
  const cases = JSON.parse(casesRaw);

  const results = [];
  let matchChangelog = 0;
  let matchAll = 0;

  for (const c of cases) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 35000);
    const payload = { commit: c.input };

    let actual = null;
    let status = null;
    try {
      const resp = await fetch('http://localhost:3000/changelog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      status = resp.status;
      const body = await resp.json();
      actual = body;
    } catch (err) {
      actual = { error: err.message };
    } finally {
      clearTimeout(timeout);
    }

    const expected = c.expected;
    const okChangelog = actual && typeof actual.changelog === 'string' && actual.changelog.trim() === expected.changelog.trim();
    const okAll = okChangelog && actual.type === expected.type && (actual.scope ?? '') === (expected.scope ?? '');

    if (okChangelog) matchChangelog += 1;
    if (okAll) matchAll += 1;

    results.push({ input: c.input, status, expected, actual, okChangelog, okAll });
    console.log(`${c.input} -> status=${status} okChangelog=${okChangelog} okAll=${okAll}`);
  }

  const total = cases.length;
  const pct = ((matchChangelog / total) * 100).toFixed(1);
  console.log('\nSummary:');
  console.log(`Changelog matches: ${matchChangelog} / ${total} (${pct}%)`);
  console.log(`Exact matches: ${matchAll} / ${total}`);

  await fs.writeFile(new URL('../evals/results.json', import.meta.url), JSON.stringify({ total, matchChangelog, matchAll, results }, null, 2));

  // exit with success
  process.exit(0);
}

main().catch((err) => {
  console.error('Eval runner failed:', err);
  process.exit(2);
});
