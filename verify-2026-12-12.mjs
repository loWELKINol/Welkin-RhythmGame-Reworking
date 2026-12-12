// 2026-12-12 改动验收：
// 1) Cyber / Lady / La 三张铺面换新（音符数 2280 / 1500 / 765），Lamentation 难度 16→15
// 2) 承章风暴关（Tempestissimo）开场风特效删除 → 0-14s 暴雨（淡入淡出、3 条路径画完）
// 3) EX 第一关（Mr.Werewolf）全程细雨
// 4) EX 新增第七关 CrossOver（LV.17 / cs.qua / cs.mp3 / cs.jpg / 铺师 ？？？），Still 顺延 TRACK 07
// 5) EX 切换键一次只显示 5 格，左右箭头翻页
// 6) 选章页缓冲：第一次点卡片只预览，第二次点同一张才进章（点 1 再点 2 不许直接进 2）
// 截图落在 os-screens/2026-12-12-changes/
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'os-screens', '2026-12-12-changes');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.ogg': 'audio/ogg' };
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!f.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  fs.readFile(f, (err, buf) => {
    if (err) { res.writeHead(404).end('nf'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream' });
    res.end(buf);
  });
});
const SRV = 8172;
await new Promise(r => server.listen(SRV, '127.0.0.1', r));

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile = path.join(os.tmpdir(), 'welkin-os-' + Date.now());
const PORT = 9272;
const child = spawn(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
  '--autoplay-policy=no-user-gesture-required', '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + profile, '--window-size=1440,900', '--no-first-run', '--no-default-browser-check',
  'about:blank'], { detached: true, stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pg = null;
for (let i = 0; i < 100 && !pg; i++) {
  try { pg = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(t => t.type === 'page'); } catch { }
  if (!pg) await sleep(250);
}
if (!pg) throw new Error('CDP did not start');
const ws = new WebSocket(pg.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws')); });
const pending = new Map(); const handlers = new Map(); let id = 0;
const exceptions = []; const consoleErrors = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
  const h = handlers.get(m.method); if (h) h(m.params);
};
const send = (method, params = {}) => { const i = ++id; return new Promise((res, rej) => { pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); }); };
const once = (method, timeout = 25000) => new Promise((res, rej) => { const t = setTimeout(() => { handlers.delete(method); rej(new Error('timeout ' + method)); }, timeout); handlers.set(method, p => { clearTimeout(t); handlers.delete(method); res(p); }); });
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const ev = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result.value;
};
const shot = async name => {
  const s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, name), Buffer.from(s.data, 'base64'));
};
const view = async (w, h, mobile) => {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  await sleep(420);
};
let fails = 0;
const check = (ok, name, got) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (got !== undefined ? ' -> ' + got : '')); };
const waitFor = async (expr, ms = 8000) => {
  for (let i = 0; i < Math.ceil(ms / 120); i++) {
    const v = await ev(expr).catch(() => false);
    if (v) return true;
    await sleep(120);
  }
  return false;
};

async function reload(waitPhone = true) {
  const nav = once('Page.loadEventFired');
  await send('Page.reload', { ignoreCache: true });
  await nav.catch(() => { });
  await sleep(1500);
  if (waitPhone) {
    for (let i = 0; i < 90; i++) {
      const st = await ev(`typeof state==='string'?state:''`).catch(() => '');
      if (st === 'PHONE') break;
      await sleep(150);
    }
    await sleep(300);
  }
}

// ---------- 0. 启动 ----------
await send('Page.navigate', { url: `http://127.0.0.1:${SRV}/index.html` });
await once('Page.loadEventFired').catch(() => { });
await sleep(2200);
await ev(`(()=>{localStorage.setItem('welkin_os_last_name','TEST12');return 1;})()`);
await reload();
await ev(`(()=>{devUnlockAll=true;applyUnlocks();return 1;})()`);

// ---------- 1. 曲目数据 ----------
const data = JSON.parse(await ev(`JSON.stringify({
  ex:EX_SONGS.map(s=>({id:s.id,no:s.no,title:s.title,level:s.level,bpm:s.bpm,length:s.length,notes:s.notes,cover:s.cover,chart:s.chart,audio:s.audio,charter:s.charter})),
  ch2:CHAPTERS.find(c=>c.id==='ch2').songs.map(s=>({id:s.id,no:s.no,title:s.title,level:s.level,notes:s.notes})).sort((a,b)=>a.no.localeCompare(b.no)),
  tracks:CHAPTERS.reduce((a,c)=>a+c.songs.length,0),
  chapters:CHAPTERS.length
})`));
console.log('\nEX 曲目表');
for (const s of data.ex) console.log('  ' + s.no + '  ' + s.title.padEnd(22) + ' LV.' + s.level + '  ' + s.bpm + 'BPM ' + s.length + '  notes ' + s.notes + '  ' + s.chart + ' / ' + s.cover);
check(data.ex.length === 7, 'EX 扩到 7 首', data.ex.length);
check(data.ex.map(s => s.title).join(' | ') === 'Mr.Werewolf | Arrogation | Princess of winter | Oshama Scramble! | XeroaBanner | CrossOver | Still (piano version)',
  'EX 曲序 …xbg→cross→still', data.ex.map(s => s.title).join(' | '));
check(data.ex.map(s => s.no).join(',') === 'TRACK 01,TRACK 02,TRACK 03,TRACK 04,TRACK 05,TRACK 06,TRACK 07', 'TRACK 01→07 连续', data.ex.map(s => s.no).join(','));
const cross = data.ex[5];
check(cross.title === 'CrossOver' && cross.level === 17 && cross.bpm === '200' && cross.notes === 1360,
  'CrossOver LV.17 / 200BPM / 1360 键', JSON.stringify({ no: cross.no, lv: cross.level, bpm: cross.bpm, notes: cross.notes }));
check(cross.chart === 'cs' && cross.audio === 'cs.mp3?v=192k' && cross.cover === 'cs.jpg' && cross.charter === '？？？',
  'CrossOver 资源 cs.qua / cs.mp3 / cs.jpg / 铺师 ？？？', JSON.stringify({ chart: cross.chart, audio: cross.audio, cover: cross.cover, charter: cross.charter }));
check(data.ex[6].id === 'ex-1' && data.ex[6].no === 'TRACK 07', 'Still 顺延 TRACK 07、id 不动', data.ex[6].id + ' ' + data.ex[6].no);
console.log('\n承章曲目（按 TRACK 排）');
for (const s of data.ch2) console.log('  ' + s.no + '  ' + s.title.padEnd(22) + ' LV.' + s.level + '  notes ' + s.notes);
check(data.ch2[2].id === 'ch2-7' && data.ch2[2].title === 'Lamentation' && data.ch2[2].level === 15,
  'Lamentation 难度降回 15', data.ch2[2].title + ' LV.' + data.ch2[2].level);
check(data.ch2.map(s => s.level).join(',') === '9,13,15,17,18,19,20', '承章难度阶梯 9/13/15/17/18/19/20', data.ch2.map(s => s.level).join(','));
check(data.ch2.find(s => s.id === 'ch2-boss').notes === 2280, 'Cyber 音符数 2285→2280', data.ch2.find(s => s.id === 'ch2-boss').notes);
check(data.ch2.find(s => s.id === 'ch2-4').notes === 1500 && data.ch2.find(s => s.id === 'ch2-7').notes === 765,
  'Lady / La 音符数 1500 / 765', data.ch2.find(s => s.id === 'ch2-4').notes + ' / ' + data.ch2.find(s => s.id === 'ch2-7').notes);
check(data.tracks === 29 && data.chapters === 5, '全站 5 章 / 29 TRACKS', data.chapters + ' / ' + data.tracks);

// ---------- 2. 谱面构建 ----------
const charts = JSON.parse(await ev(`JSON.stringify((()=>{
  const pick=['cyber','lady','la','cs'].map(k=>{
    const s=CHAPTERS.flatMap(c=>c.songs).find(x=>x.chart===k);
    const r=validateSongChart(s);
    return {chart:k,id:s.id,ok:r.ok,count:r.count};
  });
  return {pick,hasWind:typeof drawFbWind!=='undefined',hasStorm:typeof drawFbStormRain==='function',hasWolf:typeof drawWolfRain==='function'};
})())`));
for (const r of charts.pick) console.log('谱面 ' + r.chart + ': ' + (r.ok ? 'OK' : 'BAD') + ' / ' + r.count + ' notes');
check(charts.pick.find(r => r.chart === 'cyber').count === 2280, '新 Cyber 谱面 2280 音符', charts.pick.find(r => r.chart === 'cyber').count);
check(charts.pick.find(r => r.chart === 'lady').count === 1500, '新 Lady 谱面 1500 音符', charts.pick.find(r => r.chart === 'lady').count);
check(charts.pick.find(r => r.chart === 'la').count === 765, '新 La 谱面 765 音符', charts.pick.find(r => r.chart === 'la').count);
check(charts.pick.find(r => r.chart === 'cs').count === 1360, '新 CrossOver 谱面 1360 音符', charts.pick.find(r => r.chart === 'cs').count);
check(!charts.hasWind && charts.hasStorm && charts.hasWolf, '风特效代码已删 / 暴雨和细雨函数就位', JSON.stringify({ wind: charts.hasWind, storm: charts.hasStorm, wolf: charts.hasWolf }));

// ---------- 3. 雨幕包络 + 绘制开销 ----------
const rain = JSON.parse(await ev(`JSON.stringify((()=>{
  const f={};for(const t of [-.5,0,.4,1.2,5,7,12.2,13.1,14,14.5])f[t]=+fbStormRainLevel(t).toFixed(3);
  const w={};for(const t of [-.5,0,1,4,40,SONG_DURATION-3,SONG_DURATION-1,SONG_DURATION])w[t]=+wolfRainLevel(t).toFixed(3);
  // 画一次，数 stroke 调用（一帧 3 条路径）
  const orig=sctx.stroke.bind(sctx);let strokes=0;
  sctx.stroke=function(){strokes++;return orig();};
  const wKeep=V.w,hKeep=V.h;V.w=1200;V.h=800;
  drawFbStormRain(5);const fbStrokes=strokes;
  strokes=0;drawWolfRain(20);const wolfStrokes=strokes;
  strokes=0;drawFbStormRain(0);const offStrokes=strokes;
  // 粗测绘制耗时：headless 软件渲染下跑 200 帧
  const t0=performance.now();for(let i=0;i<200;i++)drawFbStormRain(5);const ms200=+(performance.now()-t0).toFixed(1);
  V.w=wKeep;V.h=hKeep;
  sctx.stroke=orig;
  return {f,w,fbStrokes,wolfStrokes,offStrokes,msPerFrame:+(ms200/200).toFixed(3),count:fbStormRainCount()};
})())`));
console.log('\nfb 暴雨包络:', JSON.stringify(rain.f));
console.log('wolf 细雨包络:', JSON.stringify(rain.w));
check(rain.f['0'] === 0 && rain.f['1.2'] === 1 && rain.f['5'] === 1 && rain.f['7'] === 1, 'fb 雨：0s 起淡入、1.2s 后满、14s 前持续', JSON.stringify(rain.f));
check(rain.f['13.1'] > 0 && rain.f['13.1'] < 1 && rain.f['14.5'] === 0, 'fb 雨：结尾淡出、14s 后停', rain.f['13.1'] + ' / 14.5=' + rain.f['14.5']);
check(rain.fbStrokes === 3 && rain.wolfStrokes === 3, '暴雨 / 细雨一帧都只有 3 次 stroke', rain.fbStrokes + ' / ' + rain.wolfStrokes);
check(rain.offStrokes === 0, 'fb 雨在 14s 外不画', rain.offStrokes);
check(rain.count >= 400, 'fb 雨滴数量按画布面积放大', rain.count + ' 滴 @1200×800');
check(rain.msPerFrame < 3, '暴雨绘制 < 3ms/帧（headless 软件渲染）', rain.msPerFrame + ' ms');
check(rain.w['0'] === 0 && rain.w['4'] === 1 && rain.w['40'] === 1, 'wolf 雨：4s 淡入后全程', JSON.stringify(rain.w));

// ---------- 4. EX 页 + 5 格切换键 ----------
await ev(`(()=>{exUnlocked=true;applyUnlocks();openExChapter();return 1;})()`);
await waitFor(`document.querySelector('#exScreen').classList.contains('active')`);
await sleep(800);
const busState = async () => JSON.parse(await ev(`JSON.stringify({
  total:document.querySelectorAll('#exTabs .ex-tab').length,
  visible:[...document.querySelectorAll('#exTabs .ex-tab:not(.out)')].map(e=>e.querySelector('b').textContent+':'+e.querySelector('i').textContent),
  hidden:[...document.querySelectorAll('#exTabs .ex-tab.out')].length,
  displayHidden:document.querySelector('#exTabs .ex-tab.out')?getComputedStyle(document.querySelector('#exTabs .ex-tab.out')).display:null,
  title:document.querySelector('#exTitle').textContent,
  meta:document.querySelector('#exMetaCount').textContent,
  level:document.querySelector('#exLevel').textContent
})`));
let bus = await busState();
console.log('\nEX 初始切换键:', bus.visible.join(' | '), '隐藏', bus.hidden, bus.meta);
check(bus.total === 7 && bus.visible.length === 5 && bus.hidden === 2, '切换键 7 首里只显示 5 首', bus.visible.length + ' / ' + bus.total);
check(bus.displayHidden === 'none', '窗口外的按键 display:none', bus.displayHidden);
check(bus.visible.map(v => v.split(':')[0]).join(',') === '01,02,03,04,05', '初始窗口 01→05', bus.visible.map(v => v.split(':')[0]).join(','));
await shot('ex-bus-window-01.png');

await ev(`(()=>{selectExTrack(5);return 1;})()`);
await sleep(1000);
bus = await busState();
console.log('切到 06:', bus.visible.join(' | '), '|', bus.title, bus.level, bus.meta);
check(bus.visible.map(v => v.split(':')[0]).join(',') === '02,03,04,05,06', '选第 6 首时窗口滑到 02→06', bus.visible.map(v => v.split(':')[0]).join(','));
check(bus.title.includes('CROSSOVER') && bus.level === 'LV.17', 'CrossOver 页显示 LV.17', bus.title + ' ' + bus.level);
check(await ev(`document.querySelector('#exCharter').textContent==='？？？' && document.querySelector('#exNotes').textContent==='1360'`), 'CrossOver 页铺师 ？？？ / 1360 NOTES');
await shot('ex-crossover.png');

await ev(`(()=>{selectExTrack(6);return 1;})()`);
await sleep(1000);
bus = await busState();
console.log('切到 07:', bus.visible.join(' | '), '|', bus.title, bus.level);
check(bus.visible.map(v => v.split(':')[0]).join(',') === '03,04,05,06,07', '选第 7 首时窗口滑到 03→07', bus.visible.map(v => v.split(':')[0]).join(','));
check(bus.title.includes('STILL'), 'Still 仍是最后一关', bus.title);

// 点箭头：7 → 0（回绕），窗口回 01→05
await ev(`(()=>{document.querySelector('#exNext').click();return 1;})()`);
await sleep(1000);
bus = await busState();
check(bus.visible.map(v => v.split(':')[0]).join(',') === '01,02,03,04,05' && bus.title.includes('WEREWOLF'), '右箭头从 07 回绕到 01，窗口复位', bus.visible.map(v => v.split(':')[0]).join(',') + ' / ' + bus.title);

// 点可见的第 4 格 = Oshama
await ev(`(()=>{document.querySelectorAll('#exTabs .ex-tab:not(.out)')[3].click();return 1;})()`);
await sleep(1000);
bus = await busState();
check(bus.title.includes('OSHAMA') && bus.level === 'LV.16', '点窗口里的第 4 格选中 Oshama', bus.title + ' ' + bus.level);

await ev(`(()=>{closeSolo();return 1;})()`);
await sleep(600);

// ---------- 5. 选章缓冲 ----------
const cardInfo = async () => JSON.parse(await ev(`JSON.stringify({
  chapterActive:document.querySelector('#chapterScreen').classList.contains('active'),
  songActive:document.querySelector('#songSelectScreen').classList.contains('active'),
  focus:chapterFocus,armed:chapterArmed,
  armedCard:[...document.querySelectorAll('#chapterCards .ch-card')].findIndex(e=>e.classList.contains('armed')),
  pvArmed:document.querySelector('#chapterPreview').classList.contains('armed'),
  pvText:(document.querySelector('#chapterPreview .ch-info b')||{}).textContent||'',
  current:currentChapter.id
})`));

await ev(`(()=>{closeChapterSelect();return 1;})()`);
await sleep(500);
await ev(`(()=>{openSong();return 1;})()`);
await waitFor(`document.querySelector('#chapterScreen').classList.contains('active')`);
await sleep(700);
let ci = await cardInfo();
check(ci.focus === 0 && ci.armed === -1, '打开选章页：停在序章、没有武装', JSON.stringify(ci));
check(ci.pvText.includes('ENTER CHAPTER'), '初始按钮文案是 ENTER CHAPTER →', ci.pvText);

// 第一次点 1 号卡（初章）
await ev(`(()=>{document.querySelectorAll('#chapterCards .ch-card')[1].click();return 1;})()`);
await sleep(500);
ci = await cardInfo();
console.log('\n点第一次 1 号卡:', JSON.stringify(ci));
check(ci.chapterActive && !ci.songActive, '第一次点章节不会直接进去', 'chapter=' + ci.chapterActive + ' song=' + ci.songActive);
check(ci.focus === 1 && ci.armed === 1 && ci.armedCard === 1, '1 号卡进入武装态（停在预览图）', 'focus=' + ci.focus + ' armed=' + ci.armed + ' card=' + ci.armedCard);
check(ci.pvArmed && ci.pvText.includes('ENTER CHAPTER'), '武装态仍用同一句 ENTER CHAPTER →（不再切 CLICK AGAIN）', ci.pvText);
await shot('chapter-armed-ch1.png');

// 关键：点过 1 号卡后点 2 号卡，不许直接进 2
await ev(`(()=>{document.querySelectorAll('#chapterCards .ch-card')[2].click();return 1;})()`);
await sleep(500);
ci = await cardInfo();
console.log('再点 2 号卡:', JSON.stringify(ci));
check(ci.chapterActive && !ci.songActive, '点 1 再点 2 不会进入第二章（用户点名的判定 bug）', 'chapter=' + ci.chapterActive + ' song=' + ci.songActive);
check(ci.focus === 2 && ci.armed === 2 && ci.armedCard === 2, '2 号卡只是被选中 / 武装', 'focus=' + ci.focus + ' armed=' + ci.armed);
await shot('chapter-armed-ch2.png');

// 第二次点 2 号卡 → 进承章
await ev(`(()=>{document.querySelectorAll('#chapterCards .ch-card')[2].click();return 1;})()`);
await waitFor(`document.querySelector('#songSelectScreen').classList.contains('active')`);
await sleep(500);
ci = await cardInfo();
check(ci.songActive && ci.current === 'ch2', '第二次点 2 号卡进入承章', 'song=' + ci.songActive + ' current=' + ci.current);
await shot('chapter-enter-ch2.png');

// 退回选章页：武装状态必须清掉
await ev(`(()=>{closeSongSelect();return 1;})()`);
await waitFor(`document.querySelector('#chapterScreen').classList.contains('active')`);
await sleep(700);
ci = await cardInfo();
check(ci.armed === -1 && !ci.pvArmed, '从选歌页退回：缓冲清零', JSON.stringify({ armed: ci.armed, pvArmed: ci.pvArmed }));

// 预览框本身也要两次：一次武装、二次进
await ev(`(()=>{document.querySelector('#chapterPreview').click();return 1;})()`);
await sleep(500);
ci = await cardInfo();
check(ci.chapterActive && !ci.songActive && ci.armed === ci.focus, '点预览框第一次只武装', 'armed=' + ci.armed + ' focus=' + ci.focus);
await ev(`(()=>{document.querySelector('#chapterPreview').click();return 1;})()`);
await sleep(900);
ci = await cardInfo();
check(ci.songActive, '第二次点预览框真的进章', 'song=' + ci.songActive + ' current=' + ci.current);

// 回到选章页，1 号卡连点两次 → 进初章
await ev(`(()=>{closeSongSelect();return 1;})()`);
await waitFor(`document.querySelector('#chapterScreen').classList.contains('active')`);
await sleep(700);
await ev(`(()=>{document.querySelectorAll('#chapterCards .ch-card')[1].click();return 1;})()`);
await sleep(420);
await ev(`(()=>{document.querySelectorAll('#chapterCards .ch-card')[1].click();return 1;})()`);
await waitFor(`document.querySelector('#songSelectScreen').classList.contains('active')`);
await sleep(400);
ci = await cardInfo();
check(ci.songActive && ci.current === 'ch1', '同一张卡连点两次进初章', 'song=' + ci.songActive + ' current=' + ci.current);

// 永封的终章：连点两次也只停在选章页（缓冲不能把 locked 判断吃掉）
await ev(`(()=>{closeSongSelect();return 1;})()`);
await waitFor(`document.querySelector('#chapterScreen').classList.contains('active')`);
await sleep(700);
await ev(`(()=>{document.querySelectorAll('#chapterCards .ch-card')[3].click();return 1;})()`);
await sleep(380);
await ev(`(()=>{document.querySelectorAll('#chapterCards .ch-card')[3].click();return 1;})()`);
await sleep(100);
ci = await cardInfo();
const ch3Denied = await ev(`document.querySelector('#chapterPreview').classList.contains('denied')||document.querySelectorAll('#chapterCards .ch-card')[3].classList.contains('denied')`);
check(ci.chapterActive && !ci.songActive && ch3Denied, '终章连点两次仍被拒绝（locked 判断没被缓冲绕过）', 'chapter=' + ci.chapterActive + ' song=' + ci.songActive + ' denied=' + ch3Denied);
check(await ev(`CHAPTERS.find(c=>c.id==='ch3').locked===true`), '终章仍然 locked=true');
await sleep(500);

// 手机视口：5 格切换键还放得下
await ev(`(()=>{closeSongSelect();closeChapterSelect();return 1;})()`);
await sleep(400);
await ev(`(()=>{exUnlocked=true;applyUnlocks();openExChapter();return 1;})()`);
await waitFor(`document.querySelector('#exScreen').classList.contains('active')`);
await sleep(600);
await view(390, 844, true);
await sleep(700);
const phoneBus = JSON.parse(await ev(`JSON.stringify((()=>{
  const vis=[...document.querySelectorAll('#exTabs .ex-tab:not(.out)')];
  const box=document.querySelector('#exBus').getBoundingClientRect();
  return {n:vis.length,overflow:vis.some(e=>e.getBoundingClientRect().right>box.right+2||e.getBoundingClientRect().left<box.left-2),w:+box.width.toFixed(1)};
})())`));
console.log('\n手机 EX bus:', JSON.stringify(phoneBus));
check(phoneBus.n === 5 && !phoneBus.overflow, '手机端 5 格不顶出屏幕', JSON.stringify(phoneBus));
await shot('phone-ex-bus.png');
await view(1440, 900, false);

// ---------- 6. 雨幕渲染快照（直接画到 stage 画布上拍照） ----------
const rainShots = JSON.parse(await ev(`JSON.stringify((()=>{
  const w=V.w,h=V.h;
  sctx.setTransform(1,0,0,1,0,0);sctx.globalCompositeOperation='source-over';sctx.globalAlpha=1;
  sctx.fillStyle='#05080d';sctx.fillRect(0,0,w,h);
  drawFbStormRain(5);
  const fb=stage.toDataURL('image/png');
  sctx.fillStyle='#05080d';sctx.fillRect(0,0,w,h);
  drawWolfRain(20);
  const wolf=stage.toDataURL('image/png');
  return {fb,wolf};
})())`));
fs.writeFileSync(path.join(OUT, 'rain-fb.png'), Buffer.from(rainShots.fb.split(',')[1], 'base64'));
fs.writeFileSync(path.join(OUT, 'rain-wolf.png'), Buffer.from(rainShots.wolf.split(',')[1], 'base64'));

// ---------- 6.5 实机帧（直接驱动 drawGame，确认雨画在铺面/音符后面且不报错） ----------
let gameShots = {};
try {
  gameShots = JSON.parse(await ev(`JSON.stringify((()=>{
    const out={};
    const prev=selectedSong;
    selectedSong=CH2_FB;resetGameData();game.clock=MUSIC_DELAY+2;
    try{drawGame(.016);out.fb=stage.toDataURL('image/png');}catch(e){out.fbErr=String(e&&e.stack||e);}
    selectedSong=EX_WOLF;resetGameData();game.clock=MUSIC_DELAY+20;
    try{drawGame(.016);out.wolf=stage.toDataURL('image/png');}catch(e){out.wolfErr=String(e&&e.stack||e);}
    selectedSong=prev;resetGameData();
    return out;
  })())`));
} catch (e) { console.log('game frame probe failed: ' + e.message); }
check(!gameShots.fbErr && !!gameShots.fb, 'fb 实机帧渲染成功（雨 + 铺面）', gameShots.fbErr || 'ok');
check(!gameShots.wolfErr && !!gameShots.wolf, 'wolf 实机帧渲染成功（细雨 + 铺面）', gameShots.wolfErr || 'ok');
if (gameShots.fb) fs.writeFileSync(path.join(OUT, 'game-fb-2s.png'), Buffer.from(gameShots.fb.split(',')[1], 'base64'));
if (gameShots.wolf) fs.writeFileSync(path.join(OUT, 'game-wolf-20s.png'), Buffer.from(gameShots.wolf.split(',')[1], 'base64'));

// ---------- 7. 运行时异常 ----------
check(exceptions.length === 0, '没有运行时异常', exceptions.slice(0, 3).join(' | '));
check(consoleErrors.length === 0, '没有 console.error', consoleErrors.slice(0, 3).join(' | '));

console.log('\nVERDICT: ' + (fails === 0 ? 'PASS' : 'FAIL (' + fails + ')'));
console.log('screens -> ' + OUT);
try { await send('Browser.close'); } catch { }
try { process.kill(-child.pid); } catch { }
server.close();
process.exit(fails === 0 ? 0 : 1);
