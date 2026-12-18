(() => {
  'use strict';
  const root = document.querySelector('.edits');
  const narrow = matchMedia('(max-width: 610px)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const links = [...root.querySelectorAll('.choice')];
  const pad = n => String(n).padStart(2, '0');
  const label = (button, text) => {
    button.setAttribute('aria-label', text);
    button.title = text;
  };
  const pressed = (button, on) => button.setAttribute('aria-pressed', String(on));
  const bringIntoView = element => {
    const bounds = element.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > innerHeight) {
      element.scrollIntoView({block: 'center', behavior: reduced.matches ? 'instant' : 'smooth'});
    }
  };

  function createPlayer(article) {
    const find = s => article.querySelector(s);
    const all = s => [...article.querySelectorAll(s)];
    const stage = find('.viewer');
    const status = find('.player-status');
    const stream = find('.raw');
    const edit = find('.cut');
    const videos = {stream, edit};
    const clock = find('.clock span');
    const timecode = find('.time-display');
    const bars = all('.scrub');
    const beats = all('[data-start]');
    const transports = all('.transport, .cover');
    const fps = 30;
    const frames = Number(article.dataset.frames);
    const duration = frames / fps;
    const rates = [1, 0.75, 0.5, 1.25, 1.5, 2];
    let rate = 1;
    let t = 0;
    let playing = false;
    let muted = false;
    let selected = 'edit';
    let raf = 0;
    let run = 0;
    let lastFrame = -1;
    let beat = null;
    let copyTimer;
    let previousSync = 0;
    const master = () => videos[selected];
    const other = () => selected === 'edit' ? stream : edit;
    const pair = () => !narrow.matches && document.fullscreenElement !== stage && !stream.error && !edit.error;
    const visible = () => pair() ? [master(), other()] : [master()];
    find('.ruler-edit').style.setProperty('--tick', (100 / (duration * 4)) + '%');

    // Reuse the decoded edit for the timeline monitor. No third video download.
    const monitor = find('.mini canvas');
    const ctx = monitor.getContext('2d');
    const captionNow = find('.caption-now');
    const captions = all('.track.cap span').map(el => ({
      el, start: parseFloat(el.style.left), end: parseFloat(el.style.left) + parseFloat(el.style.width)
    }));
    let line;
    let inView = false;
    function drawMonitor() {
      if (ctx && inView && edit.readyState >= 2 && !edit.seeking) {
        ctx.drawImage(edit, 0, 0, monitor.width, monitor.height);
      }
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(entries => {
        inView = entries[0].isIntersecting;
        if (inView) drawMonitor();
      }).observe(monitor);
    } else inView = true;
    edit.addEventListener('seeked',drawMonitor);
    edit.addEventListener('loadeddata',drawMonitor);
    edit.addEventListener('canplay',drawMonitor);
    if ('requestVideoFrameCallback' in edit) {
      const paintFrame = () => {
        drawMonitor();
        edit.requestVideoFrameCallback(paintFrame);
      };
      edit.requestVideoFrameCallback(paintFrame);
    }
    function fitCaptions() {
      if (article.hidden) return;
      for (const {el} of captions) el.classList.toggle('clipped',el.scrollWidth > el.clientWidth);
    }
    if ('ResizeObserver' in window) new ResizeObserver(fitCaptions).observe(find('.track.cap'));
    document.fonts.ready.then(fitCaptions);

    function message(text = '') {
      status.hidden = !text;
      status.textContent = text;
    }

    function paint(time) {
      t = Math.min(duration, Math.max(0, time));
      const frame = Math.min(frames - 1, Math.floor(t * fps + 0.0001));
      if (frame === lastFrame && t !== duration) return;
      lastFrame = frame;
      article.style.setProperty('--played', (frame / (frames - 1) * 100) + '%');
      const seconds = Math.floor(frame / fps);
      timecode.textContent = '00:' + pad(seconds) + ':' + pad(frame % fps);
      clock.textContent = '0:' + pad(t === duration ? Math.round(duration) : seconds);
      for (const slider of bars) {
        slider.value = frame;
        slider.setAttribute('aria-valuetext', seconds + ' seconds, frame ' + frame % fps);
      }
      const progress = (frame + .01) * 100 / frames;
      const caption = captions.find(c => progress >= c.start && progress < c.end)?.el;
      if (caption !== line) {
        line?.classList.remove('at-time');
        caption?.classList.add('at-time');
        captionNow.textContent = caption?.textContent || '';
        line = caption;
      }
      if (!('requestVideoFrameCallback' in edit)) drawMonitor();
      const current = beats.filter(a => Number(a.dataset.start) <= t + .0001).pop();
      if (current !== beat) {
        beat?.removeAttribute('aria-current');
        current?.setAttribute('aria-current', 'true');
        beat = current;
      }
    }

    function updateAudio() {
      stage.dataset.viewing = selected;
      for (const [key, v] of Object.entries(videos)) v.muted = muted || selected !== key;
      for (const b of all('[data-sound], [data-view]')) {
        const key = b.dataset.view || b.dataset.sound;
        pressed(b, key === selected);
        b.disabled = !!videos[key].error;
      }
      stage.classList.toggle('is-muted', muted);
      label(find('.mute-toggle'), muted ? 'Unmute' : 'Mute');
    }
    function updateState(on) {
      playing = on;
      article.classList.toggle('is-playing', on);
      transports.forEach(b => {
        const context = b.closest('.board') ? ' timeline' : b.closest('.stream') && pair() ? ' comparison' : '';
        label(b, (on ? 'Pause' : 'Play') + context);
      });
    }
    function position(v, time) {
      if (v.error) return;
      if (v.readyState === 0) {
        if (v.networkState === 0 || v.networkState === 1) v.load();
        return;
      }
      if (Math.abs(v.currentTime - time) > .002) v.currentTime = time;
    }
    function jump(time) {
      paint(Math.max(0, Math.min(time, (frames - 1) / fps)));
      visible().forEach(v => position(v, t));
    }
    function pause() {
      run++;
      stage.removeAttribute('aria-busy');
      cancelAnimationFrame(raf);
      updateState(false);
      for (const v of [edit,stream]) v.pause();
    }
    function tick(now) {
      if (!playing) return;
      const main = master();
      if (main.readyState >= 2 && !main.seeking) {
        paint(main.currentTime);
        // The stream keeps running at normal speed even during the baked-in replay.
        const slave = other();
        if (pair() && !slave.seeking && slave.readyState >= 2 && now - previousSync > 240) {
          previousSync = now;
          if (Math.abs(t - slave.currentTime) > .07) position(slave, t);
        }
      }
      raf = requestAnimationFrame(tick);
    }
    function play() {
      if (article.hidden) return;
      if (t >= duration - 1/fps || master().ended) jump(0);
      const serial = ++run;
      updateState(true);
      updateAudio();
      message();
      cancelAnimationFrame(raf);
      for (const v of visible()) {
        position(v, t);
        v.playbackRate = rate;
        v.play().catch(error => {
          if (serial !== run || !playing || error.name === 'AbortError') return;
          if (v === master()) {
            pause();
            message('Playback stopped. Press play again or use the MP4 download.');
          } else {
            message('Comparison unavailable. The selected video is still playing.');
          }
        });
      }
      raf = requestAnimationFrame(tick);
    }
    function toggle() { playing ? pause() : play(); }
    function select(key) {
      if (videos[key].error) return;
      const resume = playing;
      if (resume) pause();
      selected = key;
      updateAudio();
      if (resume) play();
      else if (t > 0 || edit.readyState || stream.readyState) jump(t);
    }

    for (const v of [stream,edit]) {
      v.controls = false;
      v.addEventListener('loadedmetadata', () => {
        if (t > 0 && t < duration) position(v, t);
      });
      v.addEventListener('ended', () => {
        if (v !== master() || !playing) return;
        pause();
        paint(duration);
      });
      v.addEventListener('pause', () => {
        if (playing && v === master() && v.paused && !v.ended && !v.seeking) pause();
      });
      v.addEventListener('error', () => {
        if (v === master()) {
          pause();
          if (!other().error) select(selected === 'edit' ? 'stream' : 'edit');
        }
        updateAudio();
        message(v === stream ? 'Stream unavailable. Watch the final cut here.' :
          'Edit unavailable. Try the MP4 link below.');
      });
      v.addEventListener('waiting', () => {
        if (v === master() && playing) stage.setAttribute('aria-busy','true');
      });
      v.addEventListener('playing', () => {
        if (v === master()) {
          stage.removeAttribute('aria-busy');
          if (pair() && Math.abs(v.currentTime - other().currentTime) > .06) {
            position(other(), v.currentTime);
          }
        }
      });
    }
    function useEdit() {
      if (selected !== 'edit') select('edit');
    }
    transports.forEach(b => b.addEventListener('click', () => {
      if (b.closest('.board') && !playing) useEdit();
      toggle();
    }));
    all('[data-sound],[data-view]').forEach(b => b.addEventListener('click', () => {
      select(b.dataset.view || b.dataset.sound);
    }));
    find('.mute-toggle').addEventListener('click', () => { muted = !muted; updateAudio(); });
    find('.speed').addEventListener('click', e => {
      rate = rates[(rates.indexOf(rate) + 1) % rates.length];
      for (const v of [stream,edit]) v.playbackRate = rate;
      e.currentTarget.textContent = rate + '×';
      label(e.currentTarget, 'Playback speed, ' + rate + '×');
    });
    const fs = find('.fullscreen');
    if (!document.fullscreenEnabled && !edit.webkitEnterFullscreen) fs.hidden = true;
    fs.addEventListener('click', async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else if (document.fullscreenEnabled) await stage.requestFullscreen();
        else master().webkitEnterFullscreen();
      } catch { message('Full screen unavailable in this browser.'); }
    });
    document.addEventListener('fullscreenchange', () => {
      if (!article.hidden) select(selected);
      label(fs, document.fullscreenElement === stage ? 'Exit full screen' : 'Full screen');
    });
    beats.forEach(a => a.addEventListener('click', e => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      pause();
      select('edit');
      jump(Number(a.dataset.start));
      bringIntoView(stage);
      play();
    }));
    for (const slider of bars) {
      let resume = false;
      slider.addEventListener('pointerdown', () => {
        resume = playing;
        if (playing) pause();
      });
      slider.addEventListener('input', () => {
        if (playing) pause();
        const frame = slider.valueAsNumber;
        if (slider.classList.contains('frames')) useEdit();
        jump(frame / fps);
      });
      const finish = () => {
        if (resume && !article.hidden) play();
        resume = false;
      };
      slider.addEventListener('pointerup',finish);
      slider.addEventListener('pointercancel',finish);
      slider.addEventListener('blur',finish);
    }
    function step(delta, timeline = true) {
      pause();
      if (timeline) useEdit();
      jump((lastFrame + delta) / fps);
    }
    find('.back').addEventListener('click', () => step(-1));
    find('.next').addEventListener('click', () => step(1));
    stage.addEventListener('keydown', event => {
      if (event.target.matches('input') || event.altKey || event.metaKey || event.ctrlKey) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        step(event.key === 'ArrowLeft' ? -1 : 1, false);
      }
    });
    find('.share').addEventListener('click', async e => {
      const span = e.currentTarget.querySelector('span');
      const url = new URL(location.href);
      url.hash = article.id + '?t=' + (lastFrame / fps).toFixed(3);
      try {
        await navigator.clipboard.writeText(url.href);
        span.textContent = 'Link copied';
      } catch {
        window.prompt('Copy this link', url.href);
      }
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { span.textContent = 'Copy link to this moment'; }, 2200);
    });
    narrow.addEventListener('change', () => { if (!article.hidden) select(selected); });
    paint(0);
    updateAudio();
    updateState(false);
    article.classList.add('enhanced');
    return {article,pause,jump,select};
  }
  const players = [...root.querySelectorAll('.case')].map(createPlayer);
  function show() {
    const [slug, params] = location.hash.slice(1).split('?');
    const active = players.find(p => p.article.id === slug) || players[0];
    for (const p of players) {
      p.pause();
      p.article.hidden = p !== active;
    }
    for (const link of links) {
      if (link.hash === '#' + active.article.id) link.setAttribute('aria-current','true');
      else link.removeAttribute('aria-current');
    }
    const seconds = Number(new URLSearchParams(params).get('t'));
    active.select('edit');
    if (seconds > 0 && Number.isFinite(seconds)) active.jump(Math.round(seconds*30)/30);
    else if (active.article.querySelector('video.cut').readyState) active.jump(0);
  }
  links.forEach(link => link.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    if (location.hash !== link.hash) history.pushState(null,'',link.hash);
    show();
  }));
  window.addEventListener('hashchange',show);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) players.forEach(p => p.pause());
  });
  show();
})();
