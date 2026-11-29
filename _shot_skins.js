/* 临时截图脚本：打开游戏设置页，分别切到「黄金奢华」(index 20) 与「暗红钻石水晶」(index 21)，
   截设置面板与皮肤预览特写，用来核对编号与外观。用完可删。 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = 'C:/Users/13692/Desktop/WelkinGame-Reworking';
const OUT = path.join(ROOT, 'shots');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9400 + Math.floor(Math.random() * 300);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function jget(url, opts) {
  const r = await fetch(url, opts);
  const t = await r.text();
  try { return JSON.parse(t); } catch { return t; }
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const ud = path.join(os.tmpdir(), 'dsh-skin-shot-' + Date.now());
  const proc = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--mute-audio',
    '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files',
    '--disable-extensions', '--disable-background-networking',
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${ud}`
  ], { stdio: 'ignore' });

  let ver = null;
  for (let i = 0; i < 80; i++) {
    try { ver = await jget(`http://127.0.0.1:${PORT}/json/version`); break; }
    catch { await sleep(200); }
  }
  if (!ver) { console.error('chrome failed to start'); proc.kill(); process.exit(1); }

  const url = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/');
  const page = await jget(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' });
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id;
    pend.set(i, m => m.error ? rej(new Error(m.error.message)) : res(m.result));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval error: ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text));
    return r.result.value;
  };
  const shot = async (name, clip) => {
    const params = { format: 'png', captureBeyondViewport: false };
    if (clip) params.clip = clip;
    const s = await send('Page.captureScreenshot', params);
    fs.writeFileSync(path.join(OUT, name), Buffer.from(s.data, 'base64'));
    console.log('SHOT ' + name + '  ' + Math.round(fs.statSync(path.join(OUT, name)).size / 1024) + 'KB');
  };

  try {
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
      screenWidth: 390, screenHeight: 844
    });
    await send('Page.navigate', { url });
    for (let i = 0; i < 100; i++) {
      const rs = await ev('document.readyState');
      if (rs === 'complete') break;
      await sleep(100);
    }
    await sleep(2500);

    const probe = await ev(`JSON.stringify({account:typeof account,settings:typeof settings,setTrackSkin:typeof setTrackSkin,openSettings:typeof openSettings,syncTrackSkinUI:typeof syncTrackSkinUI,renderSkinPreview:typeof renderSkinPreview,TRACK_SKINS:typeof TRACK_SKINS,loading:!!document.querySelector('#loading')&&document.querySelector('#loading').classList.contains('active')})`);
    console.log('PROBE ' + probe);

    const setup = await ev(`(()=>{try{
      account.unlockedTrack=[0,20,21];
      try{saveAccount();}catch(e){}
      document.querySelector('#settingsApp').classList.add('active');
      return 'panel-open';
    }catch(e){return 'ERR:'+e.message}})()`);
    console.log('SETUP ' + setup);
    await sleep(700);

    const jobs = [
      { idx: 20, tag: 'golden' },
      { idx: 21, tag: 'blood' }
    ];
    for (const j of jobs) {
      const r = await ev(`(()=>{try{
        setTrackSkin(${j.idx});
        syncTrackSkinUI();
        renderSkinPreview();
        const row=document.querySelector('#vTrackSkin').closest('.set-row');
        row.scrollIntoView({block:'center'});
        const t=document.querySelector('#vTrackSkin').textContent;
        return t;
      }catch(e){return 'ERR:'+e.message}})()`);
      console.log('SKIN ' + j.tag + ' -> ' + r);
      await sleep(450);
      await shot(j.tag + '-full.png');
      const rect = await ev(`(()=>{const c=document.querySelector('#skinPreview');const r=c.getBoundingClientRect();return JSON.stringify({x:Math.round(r.x),y:Math.round(r.y),width:Math.round(r.width),height:Math.round(r.height)});})()`);
      const c = JSON.parse(rect);
      if (c.width > 0 && c.height > 0) {
        await shot(j.tag + '-preview.png', { x: c.x, y: c.y, width: c.width, height: c.height, scale: 2 });
      }
    }
  } catch (e) {
    console.error('FAIL ' + e.message);
  } finally {
    try { ws.close(); } catch {}
    try { await jget(`http://127.0.0.1:${PORT}/json/close/${page.id}`); } catch {}
    try { spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
    await sleep(400);
    try { fs.rmSync(ud, { recursive: true, force: true }); } catch {}
    process.exit(0);
  }
})();
