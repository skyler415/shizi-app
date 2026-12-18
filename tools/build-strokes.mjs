// 下载 hanzi-writer-data 笔顺数据并打包为 js/strokes.js
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 从字库文件读取全部字符，增量下载缺失部分
const store = { window: {} };
for (const f of ['data.js', 'data2.js', 'data4.js']) {
  const src = fs.readFileSync(path.join(__dirname, '../js', f), 'utf8');
  new Function('window', src)(store.window);
}
const CHARS = [...new Set(store.window.SHIZI_DATA.map((c) => c.ch))];
const existing = JSON.parse(fs.readFileSync(path.join(__dirname, '../js/strokes.js'), 'utf8').replace(/^window\.HANZI_DATA=/, '').replace(/;$/, '') || '{}');
const todo = CHARS.filter((c) => !existing[c]);
console.log('字库总字数:', CHARS.length, '| 已有笔顺:', Object.keys(existing).length, '| 待下载:', todo.length);

function get(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        get(res.headers.location).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) { reject(new Error(url + ' -> HTTP ' + res.statusCode)); return; }
      let b = '';
      res.on('data', (d) => { b += d; });
      res.on('end', () => resolve(b));
    }).on('error', reject);
  });
}

const out = { ...existing };
const fail = [];
for (const c of todo) {
  try {
    const j = await get('https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0/' + encodeURIComponent(c) + '.json');
    out[c] = JSON.parse(j);
    console.log('ok  ', c);
  } catch (e) {
    fail.push(c);
    console.log('fail', c, e.message);
  }
}
fs.mkdirSync(path.join(__dirname, '../js'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '../js/strokes.js'), 'window.HANZI_DATA=' + JSON.stringify(out) + ';');
console.log('done. total=' + Object.keys(out).length, 'fail=' + fail.join(','));
