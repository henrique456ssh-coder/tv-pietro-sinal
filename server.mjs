// TV Pietro - sinal ao vivo HLS 24h
// Loop de desenhos de dominio publico (Internet Archive), transcodificado
// para 480p e segmentado em HLS (live.m3u8 + segmentos .ts), com CORS aberto.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8080;
const HLS_DIR = path.join(__dirname, 'hls');
fs.mkdirSync(HLS_DIR, { recursive: true });

// Desenhos de dominio publico (arquivos MP4 do Internet Archive)
let VIDEOS = [
  'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4',
  'https://archive.org/download/POPEYEMeetsSindbadTheSailor1936/POPEYE%20meets%20Sindbad%20The%20Sailor%20(1936).mp4',
  'https://archive.org/download/bb_snow_white/bb_snow_white_512kb.mp4',
  'https://archive.org/download/superman_1941/superman_1941_512kb.mp4',
  'https://archive.org/download/Popeye_forPresident/Popeye_forPresident_512kb.mp4',
  'https://archive.org/download/bb_and_grampy/bb_and_grampy_512kb.mp4',
  'https://archive.org/download/superman_the_mechanical_monsters/superman_the_mechanical_monsters_512kb.mp4',
  'https://archive.org/download/Popeye_Nearlyweds/Popeye_Nearlyweds_512kb.mp4',
  'https://archive.org/download/bb_minnie_the_moocher/bb_minnie_the_moocher_512kb.mp4',
  'https://archive.org/download/superman_electric_earthquake/superman_electric_earthquake_512kb.mp4',
  'https://archive.org/download/booby_traps/booby_traps_512kb.mp4',
];

// Lista concat do ffmpeg (loop infinito com -stream_loop -1)
const listFile = path.join(__dirname, 'playlist.txt');
function writeList() {
  fs.writeFileSync(listFile, VIDEOS.map(u => `file '${u.replace(/'/g, '')}'`).join('\n') + '\n');
}
writeList();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

let ffmpeg = null;
let restartTimer = null;

function startFfmpeg() {
  const args = [
    '-hide_banner', '-loglevel', 'warning',
    '-re',                       // le na velocidade real (tempo real)
    '-rw_timeout', '15000000',   // nao fica preso num video remoto parado (15s)
    '-stream_loop', '-1',        // loop infinito da lista
    '-f', 'concat', '-safe', '0',
    '-protocol_whitelist', 'file,http,https,tcp,tls,crypto,httpproxy',
    '-i', listFile,
    '-vf', 'scale=854:480:force_original_aspect_ratio=decrease,pad=854:480:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-profile:v', 'main',
    '-b:v', '700k', '-maxrate', '800k', '-bufsize', '1600k',
    '-g', '144', '-keyint_min', '144', '-sc_threshold', '0',
    '-c:a', 'aac', '-b:a', '64k', '-ar', '44100', '-ac', '2',
    '-f', 'hls',
    '-hls_time', '6',
    '-hls_list_size', '10',
    '-hls_flags', 'delete_segments+append_list+omit_endlist',
    '-hls_segment_filename', path.join(HLS_DIR, 'seg_%05d.ts'),
    path.join(HLS_DIR, 'live.m3u8'),
  ];
  console.log('[tv-pietro] iniciando ffmpeg...');
  ffmpeg = spawn('ffmpeg', args, { stdio: ['ignore', 'inherit', 'inherit'] });
  ffmpeg.on('exit', (code) => {
    console.log(`[tv-pietro] ffmpeg saiu (codigo ${code}); reiniciando em 3s`);
    restartTimer = setTimeout(startFfmpeg, 3000);
  });
}
startFfmpeg();

function restartStream() {
  writeList();
  if (ffmpeg) ffmpeg.kill('SIGKILL'); // exit handler reinicia em 3s
}

// Vigia: se a playlist parar de avancar (ffmpeg travado), reinicia a transmissao
let lastPlaylistMtime = 0;
let staleChecks = 0;
setInterval(() => {
  try {
    const st = fs.statSync(path.join(HLS_DIR, 'live.m3u8'));
    if (st.mtimeMs === lastPlaylistMtime) {
      staleChecks++;
      if (staleChecks >= 5 && ffmpeg) { // ~30s sem segmento novo
        console.log('[tv-pietro] playlist parada; reiniciando ffmpeg');
        staleChecks = 0;
        ffmpeg.kill('SIGKILL'); // o handler de exit agenda a reinicializacao
      }
    } else {
      lastPlaylistMtime = st.mtimeMs;
      staleChecks = 0;
    }
  } catch { /* playlist ainda nao existe */ }
}, 6000);

const MIME = {
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t',
  '.html': 'text/html; charset=utf-8',
};

const PAGE = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>TV Pietro - ao vivo</title>
<style>body{background:#000;color:#fff;font-family:system-ui;margin:0;display:grid;place-items:center;min-height:100vh}
main{width:min(960px,100vw)}h1{font-size:20px;margin:12px}video{width:100%;background:#111;aspect-ratio:16/9}
.badge{background:#c00;padding:2px 8px;border-radius:4px;font-size:12px;vertical-align:middle}</style></head>
<body><main><h1>TV Pietro <span class="badge">AO VIVO</span></h1>
<video id="v" controls autoplay muted playsinline></video>
<p style="margin:12px">Sinal HLS: <code>/live.m3u8</code></p></main>
<script src="https://cdn.jsdelivr.net/npm/hls.js@1"></script>
<script>const v=document.getElementById('v'),src='/live.m3u8';
if(v.canPlayType('application/vnd.apple.mpegurl')){v.src=src;}
else if(window.Hls&&Hls.isSupported()){const h=new Hls();h.loadSource(src);h.attachMedia(v);}</script>
</body></html>`;

const ADMIN_PAGE = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>TV Pietro - Admin</title>
<style>body{background:#000;color:#fff;font-family:system-ui;margin:0;padding:16px}main{max-width:720px;margin:auto}
input,button{font-size:16px;padding:10px;border-radius:8px;border:1px solid #444;background:#111;color:#fff;width:100%;box-sizing:border-box;margin:6px 0}
button{background:#16a34a;border:0;font-weight:700}.del{background:#b91c1c;width:auto;padding:6px 10px}
li{margin:8px 0;word-break:break-all}.badge{background:#c00;padding:2px 8px;border-radius:4px;font-size:12px}</style></head>
<body><main><h1>TV Pietro <span class="badge">ADMIN</span></h1>
<div id="login"><p>Senha do admin:</p><input id="pw" type="password" autocomplete="current-password">
<button onclick="entrar()">Entrar</button></div>
<div id="painel" style="display:none">
<p id="status"></p>
<h2>Programação do sinal</h2><ol id="lista"></ol>
<h2>Adicionar vídeo (MP4 livre ou seu)</h2>
<input id="nova" placeholder="https://.../video.mp4">
<button onclick="adicionar()">Adicionar e reiniciar sinal</button>
<button onclick="reiniciar()">Reiniciar transmissão</button>
<p>Sinal: <code>/live.m3u8</code></p></div>
<script>
let pw=sessionStorage.getItem('pw')||'';
async function api(metodo,rota,corpo){const r=await fetch(rota,{method:metodo,headers:{'Content-Type':'application/json','x-admin-password':pw},body:corpo?JSON.stringify(corpo):undefined});if(!r.ok)throw new Error(await r.text());return r.json();}
async function carregar(){const s=await api('GET','/api/admin/state');
document.getElementById('status').textContent='Status: '+(s.live?'AO VIVO':'parado')+' · '+s.videos.length+' vídeos na grade';
document.getElementById('lista').innerHTML=s.videos.map((v,i)=>'<li>'+v+' <button class="del" onclick="remover('+i+')">Remover</button></li>').join('');
document.getElementById('login').style.display='none';document.getElementById('painel').style.display='block';}
async function entrar(){pw=document.getElementById('pw').value;sessionStorage.setItem('pw',pw);try{await carregar();}catch(e){alert('Senha errada');}}
async function adicionar(){const url=document.getElementById('nova').value.trim();if(!url)return;await api('POST','/api/admin/add',{url});document.getElementById('nova').value='';await carregar();}
async function remover(i){await api('POST','/api/admin/remove',{index:i});await carregar();}
async function reiniciar(){await api('POST','/api/admin/restart',{});alert('Transmissão reiniciando');}
if(pw)carregar().catch(()=>{});
</script></main></body></html>`;

function isAdmin(req) {
  return ADMIN_PASSWORD && req.headers['x-admin-password'] === ADMIN_PASSWORD;
}
function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 100000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch { resolve({}); } });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    return res.end(PAGE);
  }
  if (url.pathname === '/admin') {
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    return res.end(ADMIN_PAGE);
  }
  if (url.pathname.startsWith('/api/admin/')) {
    if (!isAdmin(req)) { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error: 'senha errada' })); }
    const live = fs.existsSync(path.join(HLS_DIR, 'live.m3u8'));
    if (url.pathname === '/api/admin/state') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, live, videos: VIDEOS }));
    }
    const body = await readBody(req);
    if (url.pathname === '/api/admin/add' && /^https?:\/\//.test(body.url || '')) {
      VIDEOS.push(body.url); restartStream();
    } else if (url.pathname === '/api/admin/remove' && Number.isInteger(body.index) && VIDEOS.length > 1) {
      VIDEOS.splice(body.index, 1); restartStream();
    } else if (url.pathname === '/api/admin/restart') {
      restartStream();
    } else {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'pedido invalido' }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, videos: VIDEOS }));
  }
  if (url.pathname === '/health') {
    const live = fs.existsSync(path.join(HLS_DIR, 'live.m3u8'));
    res.writeHead(live ? 200 : 503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: live, service: 'tv-pietro-sinal' }));
  }

  // Arquivos HLS (live.m3u8 e seg_*.ts), sem path traversal
  const name = path.basename(url.pathname);
  if (/^(live\.m3u8|seg_\d+\.ts)$/.test(name)) {
    const file = path.join(HLS_DIR, name);
    fs.stat(file, (err, st) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(name)] || 'application/octet-stream',
        'Content-Length': st.size,
        'Cache-Control': name.endsWith('.m3u8') ? 'no-cache' : 'public, max-age=60',
      });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[tv-pietro] servindo em http://0.0.0.0:${PORT}  (sinal: /live.m3u8)`);
});

process.on('SIGTERM', () => {
  if (restartTimer) clearTimeout(restartTimer);
  if (ffmpeg) ffmpeg.kill('SIGTERM');
  server.close(() => process.exit(0));
});
