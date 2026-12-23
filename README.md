# TV Pietro - sinal ao vivo HLS

Servico leve (Node sem dependencias + ffmpeg) que transmite 24h um loop de
desenhos de dominio publico do Internet Archive como sinal HLS publico.

- Sinal: `GET /live.m3u8` (playlist) + segmentos `seg_*.ts`, CORS aberto (`*`)
- Pagina de teste com hls.js: `GET /`
- Saude: `GET /health`
- Qualidade: 854x480, H.264 ~700 kbps + AAC 64 kbps, segmentos de 6s,
  janela de 10 segmentos (1 min de atraso tipico)

## Deploy no Railway

1. Subir esta pasta para um repositorio GitHub (ex.: `henrique456ssh-coder/tv-pietro-sinal`).
2. Railway: New Project -> Deploy from GitHub repo -> escolher o repo.
   O `Dockerfile` instala o ffmpeg; o `railway.json` define start e healthcheck.
3. Settings -> Networking -> Generate Domain (porta detectada via `PORT`).
4. Sinal publico fica em `https://<dominio>.up.railway.app/live.m3u8`.
5. Verificar: `/health` ok, `/live.m3u8` 200 com segmentos, CORS `*`.

Sem variaveis de ambiente, sem segredos. Nao adicionar cartao nem plano pago:
o Trial cobre o teste; ffmpeg continuo consome CPU/memoria o tempo todo,
entao os creditos acabam em dias/semanas conforme o uso (ver relatorio).
