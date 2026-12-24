// 가짜 응답으로 화면을 만든다. 배포용 dist와 섞이지 않게 임시 폴더에만 쓴다.
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadWeek } from '../genrank.mjs';
import { build } from '../build.mjs';
import { ANIMALS } from '../src/animals.js';
import { KEY, fakeFetch } from './fixture.mjs';
export async function preview() {
  const dir = await mkdtemp(join(tmpdir(), 'week-pet-preview-'));
  const got = await loadWeek({ key: KEY, file: join(dir, 'week.json'), cacheDir: join(dir, 'cache'), fetch: fakeFetch().fetch, log() {} });
  await build({ out: join(dir, 'dist'), ...got, checked: got.data, site: 'http://localhost' });
  for (const id of ['', ...Object.keys(ANIMALS)]) {
    const file = join(dir, 'dist', id, 'index.html');
    await writeFile(file, (await readFile(file, 'utf8')).replace(/<body[^>]*>/, '$&<p style="margin:0;padding:6px;background:#1d1d18;color:#fff;text-align:center;font-weight:700">시험용 가짜 AI 숫자입니다</p>'));
  }
  return join(dir, 'dist');
}
if (process.argv[1] === import.meta.filename) console.log(await preview());
