// 傳聲筒：來源端用 getDisplayMedia 擷取系統聲音，透過 PeerJS（WebRTC）傳給輸入代碼的裝置。
// 代碼就是來源端在 PeerJS 公用伺服器上的 ID（加前綴），聲音本身走裝置之間的直連。
(() => {
  'use strict';

  const PREFIX = 'chuanshengtong-v1-';
  const $ = id => document.getElementById(id);
  const views = { home: $('v-home'), host: $('v-host'), join: $('v-join') };

  // ---------- 小工具 ----------
  function show(name) {
    for (const [k, el] of Object.entries(views)) {
      if (k === name) el.setAttribute('data-active', ''); else el.removeAttribute('data-active');
    }
    $('back').hidden = name === 'home';
    window.scrollTo(0, 0);
  }

  function setStatus(el, kind, text) {
    el.className = 'status ' + kind;
    el.lastElementChild.textContent = text;
  }

  // 高音質：立體聲 Opus、256 kbps
  const hiFi = sdp => sdp.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1)/g, '$1;stereo=1;sprop-stereo=1;maxaveragebitrate=256000');

  let wakeLock = null;
  async function keepAwake(on) {
    try {
      if (on && 'wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch (e) { /* 不支援就算了 */ }
  }

  // 音量表：跟著真實音訊跳
  function makeMeter(el, bars) {
    el.innerHTML = '<i></i>'.repeat(bars);
    const items = [...el.children];
    let raf = 0;
    return {
      run(analyser) {
        cancelAnimationFrame(raf);
        const data = new Uint8Array(analyser.frequencyBinCount);
        // 用對數分布，讓低頻到高頻都看得到
        const edges = items.map((_, i) => Math.floor(Math.pow(data.length * 0.7, (i + 1) / bars)));
        const tick = () => {
          analyser.getByteFrequencyData(data);
          let from = 0;
          items.forEach((it, i) => {
            const to = Math.max(edges[i], from + 1);
            let peak = 0;
            for (let j = from; j < to && j < data.length; j++) peak = Math.max(peak, data[j]);
            from = to;
            it.style.transform = `scaleY(${Math.max(0.04, peak / 255).toFixed(3)})`;
          });
          raf = requestAnimationFrame(tick);
        };
        tick();
      },
      stop() { cancelAnimationFrame(raf); items.forEach(it => { it.style.transform = ''; }); }
    };
  }

  // ---------- 來源端 ----------
  const host = { peer: null, stream: null, calls: new Map(), ctx: null, meter: makeMeter($('host-meter'), 24) };

  function newCode() {
    const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
    return String(n).padStart(6, '0');
  }

  function renderCode(code) {
    const el = $('code');
    el.setAttribute('aria-label', code.split('').join(' '));
    el.innerHTML = code.split('').map((d, i) =>
      (i === 3 ? '<span class="gap"></span>' : '') + `<span class="d" style="animation-delay:${i * 45}ms">${d}</span>`
    ).join('');
  }

  function renderQR(url) {
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    $('qr').innerHTML = `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
  }

  function updateHostStatus() {
    const n = host.calls.size;
    if (n) setStatus($('host-status'), 'live', `正在播放到 ${n} 台裝置`);
    else setStatus($('host-status'), 'wait', '等待另一台連線');
  }

  async function startHost() {
    const err = $('host-error');
    err.textContent = '';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      err.textContent = '這個瀏覽器不能分享系統聲音。請在電腦上用 Chrome 或 Edge 開這個網頁。';
      return;
    }
    const btn = $('host-start');
    btn.setAttribute('aria-busy', 'true');
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
        systemAudio: 'include',
        selfBrowserSurface: 'exclude'
      });
    } catch (e) {
      btn.removeAttribute('aria-busy');
      err.textContent = e.name === 'NotAllowedError' ? '已取消分享。再按一次就能重新選擇。' : '無法分享：' + e.message;
      return;
    }
    stream.getVideoTracks().forEach(t => t.stop());
    const audio = stream.getAudioTracks();
    if (!audio.length) {
      btn.removeAttribute('aria-busy');
      err.textContent = '沒有抓到聲音。重新按一次，選「整個螢幕」，並打開「同時分享系統音訊」。';
      return;
    }
    host.stream = new MediaStream(audio);
    audio[0].addEventListener('ended', stopHost); // 從瀏覽器的「停止分享」關掉時

    host.ctx = new AudioContext();
    const an = host.ctx.createAnalyser();
    an.fftSize = 512; an.smoothingTimeConstant = 0.7;
    host.ctx.createMediaStreamSource(host.stream).connect(an);
    host.meter.run(an);

    openPeer();
    keepAwake(true);
  }

  function openPeer(tries = 0) {
    const code = newCode();
    const peer = new Peer(PREFIX + code, { debug: 0 });
    host.peer = peer;
    peer.on('open', () => {
      $('host-start').removeAttribute('aria-busy');
      renderCode(code);
      renderQR(location.origin + location.pathname + '?code=' + code);
      $('host-intro').hidden = true;
      $('host-live').hidden = false;
      updateHostStatus();
    });
    peer.on('connection', conn => {
      conn.on('open', () => {
        const call = peer.call(conn.peer, host.stream, { sdpTransform: hiFi });
        host.calls.set(conn.peer, call);
        updateHostStatus();
        const drop = () => { if (host.calls.get(conn.peer) === call) { host.calls.delete(conn.peer); updateHostStatus(); } };
        call.on('close', drop);
        call.on('error', drop);
        conn.on('close', () => { call.close(); drop(); });
      });
    });
    peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
    peer.on('error', e => {
      if (e.type === 'unavailable-id' && tries < 5) { peer.destroy(); openPeer(tries + 1); return; }
      if (e.type === 'peer-unavailable') return;
      $('host-start').removeAttribute('aria-busy');
      $('host-error').textContent = '連不上配對伺服器，請檢查網路後再試一次。（' + e.type + '）';
    });
  }

  function stopHost() {
    host.calls.forEach(c => c.close());
    host.calls.clear();
    if (host.peer) { host.peer.destroy(); host.peer = null; }
    if (host.stream) { host.stream.getTracks().forEach(t => t.stop()); host.stream = null; }
    if (host.ctx) { host.ctx.close(); host.ctx = null; }
    host.meter.stop();
    keepAwake(false);
    $('host-live').hidden = true;
    $('host-intro').hidden = false;
    $('host-start').removeAttribute('aria-busy');
  }

  // ---------- 喇叭端 ----------
  const join = { peer: null, conn: null, call: null, ctx: null, gain: null, src: null, timer: 0, meter: makeMeter($('join-meter'), 40) };
  const input = $('code-input'), cells = [...document.querySelectorAll('.cell')], cellsBox = input.parentElement;

  function paintCells() {
    const v = input.value;
    cells.forEach((c, i) => {
      c.textContent = v[i] || '';
      c.classList.toggle('filled', !!v[i]);
      c.classList.toggle('cur', i === Math.min(v.length, 5));
    });
    $('join-btn').disabled = v.length !== 6;
  }
  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '').slice(0, 6);
    $('join-error').textContent = '';
    paintCells();
  });
  input.addEventListener('focus', () => cellsBox.classList.add('focus'));
  input.addEventListener('blur', () => cellsBox.classList.remove('focus'));

  // Web Audio：增益 → 限幅器 → 音量表 → 喇叭
  function setupAudio() {
    if (join.ctx) { join.ctx.resume(); return; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const gain = ctx.createGain();
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.003; lim.release.value = 0.25;
    const an = ctx.createAnalyser();
    an.fftSize = 512; an.smoothingTimeConstant = 0.7;
    gain.connect(lim).connect(an).connect(ctx.destination);
    join.ctx = ctx; join.gain = gain;
    applyGain();
    join.meter.run(an);
    ctx.onstatechange = () => { $('tap-play').hidden = ctx.state === 'running' || !join.call; };
  }

  const gainEl = $('gain');
  gainEl.value = localStorage.getItem('gain') || 100;
  function applyGain() {
    const v = +gainEl.value;
    $('gain-value').textContent = v + '%';
    gainEl.style.setProperty('--p', (v / 600 * 100) + '%');
    localStorage.setItem('gain', v);
    if (join.gain) join.gain.gain.setTargetAtTime(v / 100, join.ctx.currentTime, 0.02);
  }
  gainEl.addEventListener('input', applyGain);
  applyGain();

  function failJoin(msg) {
    leaveJoin(false);
    $('join-error').textContent = msg;
    cellsBox.classList.remove('shake'); void cellsBox.offsetWidth; cellsBox.classList.add('shake');
  }

  function startJoin(code) {
    setupAudio(); // 在使用者點擊時建立，iOS 才會讓它出聲
    $('join-error').textContent = '';
    $('join-btn').setAttribute('aria-busy', 'true');

    const peer = new Peer({ debug: 0 });
    join.peer = peer;
    join.timer = setTimeout(() => failJoin('連線逾時。確認兩台都連得上網路，再試一次。'), 15000);

    peer.on('open', () => {
      join.conn = peer.connect(PREFIX + code, { reliable: true });
      join.conn.on('close', () => { if (join.peer) endedByHost(); });
    });
    peer.on('call', call => {
      join.call = call;
      call.answer(undefined, { sdpTransform: hiFi });
      call.on('stream', stream => {
        clearTimeout(join.timer);
        const sink = $('sink');
        sink.srcObject = stream; sink.muted = true; // 掛在 audio 元素上串流才會流動，實際聲音走 Web Audio
        sink.play().catch(() => {});
        if (join.src) join.src.disconnect();
        join.src = join.ctx.createMediaStreamSource(stream);
        join.src.connect(join.gain);
        $('join-btn').removeAttribute('aria-busy');
        $('join-form').hidden = true;
        $('join-live').hidden = false;
        setStatus($('join-status'), 'live', `正在播放 ${code.slice(0, 3)} ${code.slice(3)} 的聲音`);
        $('tap-play').hidden = join.ctx.state === 'running';
        keepAwake(true);
      });
      call.on('close', () => { if (join.peer) endedByHost(); });
      const pc = call.peerConnection;
      if (pc) pc.addEventListener('connectionstatechange', () => {
        if (pc.connectionState === 'failed') failJoin('兩台裝置無法直接連線。請讓兩台連到同一個 Wi-Fi 再試。');
        if (pc.connectionState === 'disconnected') setStatus($('join-status'), 'wait', '訊號不穩，重新連線中');
        if (pc.connectionState === 'connected') setStatus($('join-status'), 'live', `正在播放 ${code.slice(0, 3)} ${code.slice(3)} 的聲音`);
      });
    });
    peer.on('error', e => {
      if (e.type === 'peer-unavailable') failJoin('找不到這組代碼。確認另一台還停在顯示代碼的畫面。');
      else failJoin('連不上配對伺服器，請檢查網路後再試一次。（' + e.type + '）');
    });
  }

  function endedByHost() {
    leaveJoin(false);
    $('join-error').textContent = '另一台已停止分享。';
  }

  function leaveJoin(clearCode = true) {
    clearTimeout(join.timer);
    const peer = join.peer;
    join.peer = null;
    if (join.call) { join.call.close(); join.call = null; }
    if (peer) peer.destroy();
    if (join.src) { join.src.disconnect(); join.src = null; }
    $('sink').srcObject = null;
    keepAwake(false);
    $('join-btn').removeAttribute('aria-busy');
    $('join-live').hidden = true;
    $('join-form').hidden = false;
    $('tap-play').hidden = true;
    if (clearCode) { input.value = ''; paintCells(); }
  }

  // ---------- 事件 ----------
  $('go-host').addEventListener('click', () => { history.pushState({ v: 'host', pushed: true }, '', '#host'); show('host'); });
  $('go-join').addEventListener('click', () => {
    history.pushState({ v: 'join', pushed: true }, '', '#join'); show('join');
    setTimeout(() => input.focus(), 60);
  });
  $('back').addEventListener('click', () => {
    if (history.state && history.state.pushed) { history.back(); return; }
    stopHost(); leaveJoin();
    history.replaceState({}, '', location.pathname);
    show('home');
  });
  window.addEventListener('popstate', () => {
    const v = location.hash.slice(1);
    if (v !== 'host') stopHost();
    if (v !== 'join') leaveJoin();
    show(views[v] ? v : 'home');
  });

  $('host-start').addEventListener('click', startHost);
  $('host-stop').addEventListener('click', stopHost);
  $('copy').addEventListener('click', async () => {
    const code = $('code').textContent.replace(/\D/g, '');
    try { await navigator.clipboard.writeText(code); } catch (e) { return; }
    const b = $('copy');
    b.classList.add('done'); b.querySelector('use').setAttribute('href', '#i-check');
    setTimeout(() => { b.classList.remove('done'); b.querySelector('use').setAttribute('href', '#i-copy'); }, 1600);
  });

  $('join-form').addEventListener('submit', e => {
    e.preventDefault();
    if (input.value.length === 6 && !join.peer) startJoin(input.value);
  });
  $('join-stop').addEventListener('click', () => leaveJoin(true));
  $('tap-play').addEventListener('click', () => { join.ctx && join.ctx.resume(); $('sink').play().catch(() => {}); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (join.call) { keepAwake(true); if (join.ctx && join.ctx.state !== 'running') $('tap-play').hidden = false; }
    if (host.stream) keepAwake(true);
  });

  // ---------- 開頭 ----------
  const params = new URLSearchParams(location.search);
  const preset = (params.get('code') || '').replace(/\D/g, '').slice(0, 6);
  if (preset) {
    history.replaceState({ v: 'join' }, '', location.pathname + '#join');
    input.value = preset;
    show('join');
  } else if (location.hash === '#join' || location.hash === '#host') {
    history.replaceState({}, '', location.pathname);
    show('home');
  } else {
    show('home');
  }
  paintCells();
})();
