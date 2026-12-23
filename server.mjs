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
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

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
<style>
*{box-sizing:border-box}body{background:#0a0a0a;color:#fff;font-family:system-ui;margin:0;padding:16px}
main{max-width:760px;margin:auto}h1{font-size:24px}h2{font-size:18px;margin-top:28px}
.card{background:#151515;border:1px solid #2a2a2a;border-radius:16px;padding:16px;margin:14px 0}
input,textarea,button{font-size:16px;padding:12px;border-radius:10px;border:1px solid #333;background:#0f0f0f;color:#fff;width:100%;margin:6px 0}
button{background:#16a34a;border:0;font-weight:700;cursor:pointer}button.sec{background:#262626}
.badge{background:#dc2626;padding:3px 9px;border-radius:99px;font-size:12px;vertical-align:middle}
.item{display:flex;gap:8px;align-items:center;background:#1c1c1c;border-radius:12px;padding:10px;margin:8px 0}
.item span{flex:1;word-break:break-all;font-size:14px}.item button{width:auto;padding:8px 10px;margin:0;font-size:14px}
.del{background:#b91c1c}.play{background:#2563eb}video{width:100%;aspect-ratio:16/9;background:#000;border-radius:12px}
small{color:#aaa}</style></head>
<body><main><h1>📺 TV Pietro <span class="badge">ADMIN DO SINAL</span></h1>
<div class="card" id="login"><p>Senha do admin:</p>
<input id="pw" type="password" autocomplete="current-password" placeholder="Sua senha">
<button onclick="entrar()">Entrar</button></div>
<div id="painel" style="display:none">
<div class="card"><p id="status"></p><video id="previa" controls autoplay muted playsinline></video>
<small>Prévia do sinal ao vivo · endereço: /live.m3u8</small></div>
<div class="card"><h2>🎬 Programação do sinal</h2><div id="lista"></div></div>
<div class="card"><h2>➕ Adicionar vídeos</h2>
<small>Um link por linha: MP4, M3U8 (sinal HLS seu ou livre) ou M3U (lista — eu pego os vídeos dela). Link do YouTube não entra no sinal — YouTube vai na página do canal, pelo painel de lá.</small>
<textarea id="novas" rows="4" placeholder="https://.../filme.mp4&#10;https://.../sinal.m3u8&#10;https://.../lista.m3u"></textarea>
<button onclick="adicionar()">Adicionar e atualizar sinal</button>
<button class="sec" onclick="reiniciar()">🔄 Reiniciar transmissão</button></div>
<div class="card"><h2>📁 Enviar arquivo de vídeo</h2>
<small>MP4, MOV, WEBM ou MKV do seu celular/computador. Entra na grade e o sinal atualiza. Arquivo fica guardado enquanto o serviço estiver no ar.</small>
<input id="arquivos" type="file" accept="video/*,.mkv" multiple>
<button onclick="enviar()">Enviar e colocar na transmissão</button>
<p id="upstatus"></p></div>
</div>
<script src="https://cdn.jsdelivr.net/npm/hls.js@1"></script>
<script>
let pw=sessionStorage.getItem('pw')||'';
async function api(m,rota,corpo){const r=await fetch(rota,{method:m,headers:{'Content-Type':'application/json','x-admin-password':pw},body:corpo?JSON.stringify(corpo):undefined});if(!r.ok)throw new Error(await r.text());return r.json();}
function nome(u){try{return decodeURIComponent(u.split('/').pop())||u}catch(e){return u}}
async function carregar(){const s=await api('GET','/api/admin/state');
document.getElementById('status').innerHTML=(s.live?'🔴 <b>AO VIVO</b>':'⚫ Parado')+' · '+s.videos.length+' vídeos na grade';
document.getElementById('lista').innerHTML=s.videos.map((v,i)=>'<div class="item"><span><b>'+(i+1)+'.</b> '+nome(v)+'</span>'+
'<button class="play" onclick="agora('+i+')">▶ Agora</button>'+
'<button class="sec" onclick="mover('+i+',-1)">↑</button><button class="sec" onclick="mover('+i+',1)">↓</button>'+
'<button class="del" onclick="remover('+i+')">✕</button></div>').join('');
document.getElementById('login').style.display='none';document.getElementById('painel').style.display='block';
const v=document.getElementById('previa');if(!v.src&&!v.dataset.ok){v.dataset.ok=1;
if(v.canPlayType('application/vnd.apple.mpegurl'))v.src='/live.m3u8';
else if(window.Hls&&Hls.isSupported()){const h=new Hls();h.loadSource('/live.m3u8');h.attachMedia(v);}}}
async function entrar(){pw=document.getElementById('pw').value;sessionStorage.setItem('pw',pw);try{await carregar()}catch(e){alert('Senha errada')}}
async function adicionar(){const urls=document.getElementById('novas').value.split(/\s+/).filter(Boolean);
const yt=urls.filter(u=>/youtube\.com|youtu\.be/.test(u));
if(yt.length)alert('Link do YouTube não entra no sinal. Coloca ele na página do canal, pelo painel de lá.');
const mp4=urls.filter(u=>!/youtube\.com|youtu\.be/.test(u));
if(mp4.length){await api('POST','/api/admin/add',{urls:mp4});document.getElementById('novas').value='';await carregar();}}
async function remover(i){if(confirm('Remover este vídeo da grade?')){await api('POST','/api/admin/remove',{index:i});await carregar();}}
async function mover(i,d){await api('POST','/api/admin/move',{index:i,dir:d});await carregar();}
async function agora(i){await api('POST','/api/admin/playnow',{index:i});await carregar();alert('Colocando no ar agora');}
async function reiniciar(){await api('POST','/api/admin/restart',{});alert('Transmissão reiniciando');}
async function enviar(){const fs2=document.getElementById('arquivos').files;if(!fs2.length){alert('Escolhe um arquivo primeiro');return;}
const st=document.getElementById('upstatus');
for(const f of fs2){st.textContent='Enviando '+f.name+' ('+Math.round(f.size/1048576)+' MB)...';
const r=await fetch('/api/admin/upload?name='+encodeURIComponent(f.name),{method:'POST',headers:{'x-admin-password':pw,'Content-Type':'application/octet-stream'},body:f});
if(!r.ok){st.textContent='Erro ao enviar '+f.name;return;}}
st.textContent='✅ Enviado! Sinal atualizando.';document.getElementById('arquivos').value='';await carregar();}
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
    if (url.pathname === '/api/admin/upload' && req.method === 'POST') {
      const rawName = path.basename(url.searchParams.get('name') || 'video.mp4').replace(/[^a-zA-Z0-9._-]/g, '_');
      if (!/\.(mp4|mov|webm|mkv|avi)$/i.test(rawName)) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error: 'formato nao aceito' })); }
      const dest = path.join(UPLOAD_DIR, Date.now() + '-' + rawName);
      const out = fs.createWriteStream(dest);
      let size = 0; const MAX = 800 * 1024 * 1024;
      req.on('data', (c) => { size += c.length; if (size > MAX) req.destroy(); });
      req.pipe(out);
      out.on('finish', () => { VIDEOS.push(dest); restartStream();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, videos: VIDEOS })); });
      out.on('error', () => { res.writeHead(500); res.end('erro'); });
      return;
    }
    const body = await readBody(req);
    if (url.pathname === '/api/admin/add' && (body.url || Array.isArray(body.urls))) {
      let urls = (Array.isArray(body.urls) ? body.urls : [body.url]).filter(u => /^https?:\/\//.test(u || '') && !/youtube\.com|youtu\.be/.test(u));
      // Lista .m3u: baixa e extrai os links de video dela
      const expanded = [];
      for (const u of urls) {
        if (/\.m3u(\?|$)/i.test(u)) {
          try {
            const txt = await (await fetch(u)).text();
            for (const line of txt.split(/\r?\n/)) {
              const t = line.trim();
              if (/^https?:\/\//.test(t)) expanded.push(t);
            }
          } catch { /* lista inacessivel: ignora */ }
        } else expanded.push(u);
      }
      urls = expanded.slice(0, 100);
      if (!urls.length) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ ok: false, error: 'nenhum link valido' })); }
      VIDEOS.push(...urls); restartStream();
    } else if (url.pathname === '/api/admin/move' && Number.isInteger(body.index)) {
      const j = body.index + (body.dir < 0 ? -1 : 1);
      if (j >= 0 && j < VIDEOS.length) { [VIDEOS[body.index], VIDEOS[j]] = [VIDEOS[j], VIDEOS[body.index]]; restartStream(); }
    } else if (url.pathname === '/api/admin/playnow' && Number.isInteger(body.index) && VIDEOS[body.index]) {
      const [v] = VIDEOS.splice(body.index, 1); VIDEOS.unshift(v); restartStream();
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
