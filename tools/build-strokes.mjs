// 下载 hanzi-writer-data 笔顺数据并打包为 js/strokes.js
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHARS = '天地人你我他一二三四五上下口耳目手足站坐日月水火山石田禾对云雨风花鸟虫'.split('');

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

const out = {};
const fail = [];
for (const c of CHARS) {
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
