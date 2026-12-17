// 后台顶栏使用固定时区，与浏览器所在时区无关。
(() => {
  'use strict';
  const crumbs = document.querySelector('.topbar > #crumbs');
  if (!crumbs) return;

  const style = document.createElement('style');
  style.textContent = `
    .topbar .top-context{display:flex;align-items:center;gap:24px;min-width:0;margin-left:auto}
    .top-context .admin-clock{display:inline-flex;align-items:center;gap:9px;flex:none;white-space:nowrap;color:#334155;font-variant-numeric:tabular-nums}
    .admin-clock svg{color:#4276b9}
    .admin-clock .clock-zone{font-size:13px;font-weight:600;color:#3569a8}
    .admin-clock time{font-weight:500}
    .top-context .crumbs{margin-left:0;padding-left:24px;border-left:1px solid #e2e8f0}
    .top-context .crumbs span{max-width:100%;overflow:hidden;text-overflow:ellipsis}
    @media(min-width:1101px) and (max-width:1260px){
      .topbar{gap:14px;padding-inline:18px}
      .topbar .menu-search{width:175px}
      .topbar .top-context{gap:16px}
      .top-context .crumbs{padding-left:16px}
    }
    @media(max-width:1100px){
      .topbar .top-context{order:4;width:100%;flex-wrap:wrap;gap:8px 16px}
      .top-context .admin-clock{font-size:13px}
      .topbar .top-context .crumbs{width:auto;max-width:100%;margin-left:auto;padding-left:0;border:0}
    }
  `;
  document.head.append(style);

  const offsetHours = 5.5;
  const context = document.createElement('div');
  context.className = 'top-context';
  context.innerHTML = `<div class="admin-clock">
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="12" cy="12" r="9.25"/><path d="M12 6.5V12l3.75 2.25"/>
    </svg>
    <span class="clock-zone">UTC+${offsetHours}</span>
    <time aria-live="off"></time>
  </div>`;
  crumbs.before(context);
  context.append(crumbs);

  const time = context.querySelector('time');
  let timer;
  function tick() {
    const now = Date.now();
    time.dateTime = new Date(now).toISOString();
    time.textContent = new Date(now + offsetHours * 3600000).toISOString().slice(0, 19).replace('T', ' ');
    timer = setTimeout(tick, 1000 - now % 1000);
  }
  tick();
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (!document.hidden) tick();
  });
})();

