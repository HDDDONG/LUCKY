'use strict';

// Local UI simulation only. No real payment accounts or network calls.
function createPaymentAuth({root, page, overlay, seed, isOnDuty, escapeHtml: esc, showToast, onData, enter, renderLogsAgain, leave, current}) {
  const ADMIN = '支付中台管理员', OPS = '运营人员';
  const INVALID = '填写信息有误，请重新填写';
  const LOCKED = '账号已锁定，请联系管理员解锁。';
  const DISABLED = '账号已停用，请联系管理员。';
  const banMinutes = new Map([
    ['15 分钟',15], ['30 分钟',30], ['1 小时',60], ['24 小时',1440], ['永久',null]
  ]);
  const entries = [
    {key:'login_account_failure_limit',name:'账号连续验证失败锁定次数',initial:5,unit:'次',legacy:'account'},
    {key:'login_ip_failure_limit',name:'IP 连续登录失败封禁次数',initial:5,unit:'次',legacy:'ip'},
    {key:'login_ip_ban_duration',name:'IP 封禁时长',initial:'永久',unit:'',options:[...banMinutes.keys()]},
    {key:'login_ip_whitelist',name:'封禁 IP 白名单',initial:'',unit:'',addresses:true}
  ];
  const [accountLimit,ipLimit,ipDuration,ipWhitelist] = entries;
  function dictionaryValue(data,item) {
    const value = data.dictionary?.[item.key] ?? data.loginLimits?.[item.legacy] ?? item.initial;
    return item.options && !item.options.includes(value) ? item.initial : value;
  }
  // Carry over both settings from earlier versions of the local prototype.
  function migrateLimits(data) {
    if (!data.loginLimits) return;
    data.dictionary ??= {};
    for (const item of entries) {
      if (item.legacy) data.dictionary[item.key] = dictionaryValue(data,item);
    }
    delete data.loginLimits;
  }
  const OFFLINE = '验证服务暂时不可用，请稍后重试。';
  const EXPIRED = '二维码已过期，请点击刷新';
  const DB = 'payment-prototype-auth-v1', DEMO_PASSWORD = 'Pay-Demo-2026';
  const shell = root.querySelector('.rp-shell'), gate = root.querySelector('#pay-gate');
  const panel = gate.querySelector('.pay-panel'), profile = root.querySelector('#pay-profile');
  const admin = user => user.role === ADMIN;
  const enabled = user => user.status === '启用';
  // A manual suspension and an OTP lock both make the account inactive.
  const activeAccount = user => enabled(user) && !user.locked;
  const two = value => String(value).padStart(2,'0');
  const nowStep = () => Math.floor(Date.now()/30000);
  const find = (data, uid) => data.users.find(u => u.id === uid);
  const bytes = count => crypto.getRandomValues(new Uint8Array(count));
  const encode = value => new TextEncoder().encode(value);
  let db, bus, state, session, pending, selected, busy = false, view = 0;
  const storageKey = DB + ':session';
  // Local-only network fixtures. Tabs share IP counters but can represent different networks.
  const demoIps = ['192.0.2.10','192.0.2.11','192.0.2.12'];
  const ipKey = DB + ':demo-ip';
  let sourceIp = demoIps[0];
  function normalizeIp(value) {
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
      return value.split('.').every(s=>Number(s)<=255 && String(Number(s))===s) ? value : null;
    }
    if (!value.includes(':') || !/^[a-f\d:.]+$/i.test(value)) return null;
    // The URL parser validates IPv6 locally and normalizes equivalent spellings.
    try { return new URL('http://['+value+']/').hostname.slice(1,-1); }
    catch { return null; }
  }
  const whitelisted = data => dictionaryValue(data,ipWhitelist).split('\n').includes(sourceIp);
  // Existing bans without an expiry remain permanent. A settings edit never moves the deadline.
  const expiredBan = entry => entry?.expiresAt != null && Date.now() >= entry.expiresAt;
  function banned(data) {
    const entry = data.ipLimits?.[sourceIp];
    return Boolean(entry?.bannedAt) && !expiredBan(entry) && !whitelisted(data);
  }
  function banMessage(data) {
    const until = data.ipLimits[sourceIp].expiresAt;
    return until == null ? '当前 IP 已被永久封禁，无法登录。'
      : `当前 IP 已被封禁。\n将于 ${timestamp(until)} 自动解封。`;
  }

  async function digest(password, salt) {
    const base = await crypto.subtle.importKey('raw',encode(password),'PBKDF2',false,['deriveBits']);
    const bits = await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:120000,hash:'SHA-256'},base,256);
    return Array.from(new Uint8Array(bits)).join('.');
  }
  async function setPassword(user, password) {
    user.salt = bytes(16);
    user.hash = await digest(password,user.salt);
    user.preset = false;
  }
  function importKey(raw) {
    return crypto.subtle.importKey('raw',raw,{name:'HMAC',hash:'SHA-1'},false,['sign']);
  }
  function base32(raw) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let buf = 0, left = 0, text = '';
    for (const b of raw) {
      buf = (buf << 8) | b;
      left += 8;
      while (left >= 5) {
        left -= 5;
        text += alphabet[(buf >>> left) & 31];
      }
    }
    return text;
  }
  async function totp(key, step) {
    const counter = new DataView(new ArrayBuffer(8));
    counter.setBigUint64(0, BigInt(step));
    const value = new DataView(await crypto.subtle.sign('HMAC',key,counter));
    return String((value.getUint32(value.getUint8(19) & 15) & 0x7fffffff)%1000000).padStart(6,'0');
  }
  async function initialData() {
    const samples = [...seed,
      {id:4, name:'Ella',username:'ella_ops',tgname:'ella_ops',role:OPS,status:'启用'},
      {id:5, name:'Noah',username:'noah',tgname:'',role:OPS,status:'启用'},
      {id:6, name:'Ivy',username:'ivy_ops',tgname:'ivy_ops',role:OPS,status:'停用'}];
    for (let i=7;i<=35;i++) samples.push({id:i,name:'运营'+two(i),username:'ops_'+i,role:OPS,tgname:'',status:'启用'});
    const users = await Promise.all(samples.map(async (s,i) => {
      const user = {...s,phone:`138000000${two(i+1)}`,role:i<2 ? ADMIN : OPS,sample:i<6,
        full:['沈安','米雅','李欧','艾琳','诺亚','艾薇'][i]||s.name,
        created:`2026-09-${two(22-Math.floor(i/2))} 16:51:26`,
        key:[1,2,3].includes(i) ? await importKey(bytes(20)) : null,
        errors:i===2 ? 5 : 0, locked:i===2, rev:1, version:1};
      if (user.sample) await setPassword(user,DEMO_PASSWORD);
      user.preset = user.sample;
      return user;
    }));
    return {users,logs:[],nextId:users.length+1};
  }
  function openDatabase() {
    return new Promise((resolve,reject) => {
      const req = indexedDB.open(DB,1);
      req.onupgradeneeded = () => req.result.createObjectStore('demo');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  function dataStore(value) {
    return new Promise((resolve,reject) => {
      const tx = db.transaction('demo',value ? 'readwrite':'readonly');
      const store = tx.objectStore('demo');
      const req = value ? store.put(value,'accounts') : store.get('accounts');
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  // Serialize read/check/write in all local tabs, including OTP consumption.
  async function update(action) {
    return navigator.locks.request(DB, async () => {
      const saved = await dataStore();
      const fresh = saved || await initialData();
      const result = await action(fresh);
      if (!saved || result?.write) {
        await dataStore(fresh);
        bus.postMessage('changed');
      }
      state = fresh;
      return result;
    });
  }
  function timestamp(ms=Date.now()) {
    const d = new Date(ms);
    const time = `${d.getFullYear()}-${two(d.getMonth()+1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
    return time;
  }
  function log(data,actor,target,type,reason = '',extra = '') {
    const time = timestamp();
    data.logs.unshift({time,operator:actor?.name || '系统',type,business:'账号安全',merchant:'-',
      detail:`${target.name} · ${type}${extra ? ' · '+extra : ''}${reason ? ' · 原因 '+reason : ''}`});
  }
  // Called within the same serialized update as the account check.
  function trackIp(data,result) {
    if (expiredBan(data.ipLimits?.[sourceIp])) delete data.ipLimits[sourceIp];
    // Issuing a QR is only a partial sign-in. Only a completed login resets this IP.
    if (result.bind) return result;
    if (result.signin) {
      if (data.ipLimits && !data.ipLimits[sourceIp]?.bannedAt) delete data.ipLimits[sourceIp];
      return result;
    }
    if (whitelisted(data)) return result;
    // Each rejected login/enrollment submission counts once, including missing,
    // expired or replayed codes. Account lockout has its own, narrower rules.
    data.ipLimits ??= {};
    const entry = data.ipLimits[sourceIp] ??= {failures:0};
    entry.failures++;
    if (entry.failures < dictionaryValue(data,ipLimit)) return {...result,write:true};
    const duration = dictionaryValue(data,ipDuration);
    const minutes = banMinutes.get(duration);
    const start = Date.now();
    entry.bannedAt = timestamp(start);
    entry.expiresAt = minutes == null ? null : start + minutes * 60000;
    const type = minutes == null ? 'IP 永久封禁' : 'IP 限时封禁';
    const detail = minutes == null ? '' : `${duration} · 解封时间 ${timestamp(entry.expiresAt)}`;
    log(data,null,{name:sourceIp},type,'',detail);
    return {kick:banMessage(data),write:true};
  }
  const validSession = (data,token) => {
    if (banned(data)) return null;
    const u = token && find(data,token.id);
    return u && u.rev === token.rev && activeAccount(u) && u.key ? u : null;
  };
  const me = () => validSession(state,session);
  const error = (message,field,write=false) => ({message,field,write});
  const invalidSession = user => !user ? '请重新登录' : !enabled(user) ? DISABLED : user.locked ? LOCKED : '账号信息已更新，请重新登录。';
  function revoke(user) {
    user.rev++;
    delete user.challenge;
  }
  async function verify(data,user,key,code) {
    if (!/^\d{6}$/.test(code)) return error('请输入6位动态验证码','otp');
    const step = nowStep();
    if (code === await totp(key,step)) {
      if (user.lastStep >= step) return error('动态验证码已使用，请等待新的验证码','otp');
      user.lastStep = step;
      user.errors = 0;
      return null;
    }
    // Recognize recently expired codes, never accept an old code.
    const recent = await Promise.all(Array.from({length:20},(_,i)=>totp(key,step-1-i)));
    if (recent.includes(code)) return error('动态验证码已过期，请重新输入','otp');
    user.errors++;
    if (user.errors < dictionaryValue(data,accountLimit)) return error('动态验证码错误','otp',true);
    user.locked = true;
    user.version++;
    revoke(user);
    log(data,null,user,'账号锁定');
    return {write:true,kick:LOCKED,phone:user.phone};
  }
  async function issue(user) {
    const raw = bytes(20);
    const key = await importKey(raw);
    const issuer = encodeURIComponent('支付中台');
    const canvas = document.createElement('canvas');
    drawPaymentQR(canvas,`otpauth://totp/${issuer}:${encodeURIComponent(user.name)}?secret=${base32(raw)}&issuer=${issuer}`);
    raw.fill(0);
    user.challenge = crypto.randomUUID();
    return {write:true,bind:{id:user.id,rev:user.rev,challenge:user.challenge,key,until:Date.now()+600000},canvas};
  }
  async function login(data,f) {
    const user = data.users.find(u=>u.phone === f.phone.trim());
    if (!user?.hash || !f.password || await digest(f.password,user.salt) !== user.hash) return error(INVALID);
    if (!enabled(user)) return error(DISABLED);
    if (user.locked) return error(LOCKED);
    if (!user.key) return issue(user);
    const result = await verify(data,user,user.key,f.otp);
    if (result) return error(result.kick || INVALID,null,result.write);
    return {write:true,signin:user.id};
  }
  async function bind(data,f,step) {
    const user = find(data,step.id);
    if (!user || user.rev!==step.rev || !activeAccount(user) || user.key) return {kick:invalidSession(user),phone:user?.phone};
    if (f.refresh) return issue(user);
    if (step.until<=Date.now() || user.challenge !== step.challenge) return {expired:true};
    const result = await verify(data,user,step.key,f.otp);
    if (result) return result;
    if (step.until<=Date.now()) return {expired:true};
    user.key = step.key;
    user.version++;
    delete user.challenge;
    log(data,user,user,'绑定身份验证器');
    return {write:true,signin:user.id};
  }

  const actions = {create:'新增用户',edit:'编辑用户',unlock:'解锁',reset:'重置身份验证器',password:'重置密码',self:'修改密码',remove:'删除用户'};
  function editImpact(user,f) {
    if (!user) return '';
    if (f.status!==user.status && f.status==='停用') return impacts.disable;
    if (f.role!==user.role) return impacts.role;
    if (f.phone.trim()!==user.phone) return impacts.phone;
    if (f.status!==user.status) return impacts.enable;
    return '';
  }
  function needsCode(op,user,f) {
    if (op==='create') return f.role===ADMIN;
    if (op==='edit') return user.role!==f.role || (admin(user) && (user.status!==f.status || user.phone!==f.phone.trim()));
    return op!=='remove' || admin(user);
  }
  const impacts = {
    unlock:'清空错误次数，保留原绑定。用户需重新登录，尚未绑定的用户需扫码绑定。已停用的账号仍需单独启用。',
    reset:'原绑定立即失效，所有设备退出。系统同时解锁并清空错误次数。用户需重新登录并扫码绑定。已停用的账号仍需单独启用。',
    enable:'启用后保留原绑定。已锁定的账号仍需解锁。',
    disable:'用户将在所有设备上退出，重新启用前无法登录。',
    remove:'删除后所有设备将退出，账号无法恢复。历史日志保留。',
    password:'所有设备将退出，用户需使用新密码登录。',
    self:'修改后所有设备将退出，请使用新密码重新登录。',
    role:'原权限立即失效，用户需重新登录。',
    phone:'所有设备将退出，用户需使用新手机号登录。'
  };
  function permitted(actor, user, op) {
    if (!actor) return false;
    if (op==='create') return admin(actor);
    if (!user) return false;
    if (user.id===actor.id) return op==='self';
    if (!admin(actor)) return false;
    if (op==='unlock') return user.locked;
    if (op==='reset') return Boolean(user.key);
    return ['edit','password','remove'].includes(op);
  }
  async function manage(data,f) {
    const actor = validSession(data,session);
    if (!actor) return {kick:invalidSession(find(data,session?.id))};
    const op = f.op, creating = op==='create';
    const user = creating ? {id:data.nextId,version:0,rev:1,status:'启用',key:null,locked:false,errors:0} : find(data,+f.uid);
    if (!permitted(actor,user,op) || (!creating && user.version!==+f.version)) return error('账号状态已变更，请关闭后重新操作。');
    const patch = {};
    const others = data.users.filter(u=>u.id!==user.id);
    if (enabled(user) && admin(user) && (op==='remove' || (op==='edit' && (f.role!==ADMIN || f.status!=='启用'))) && !others.some(u=>admin(u)&&enabled(u))) {
      return error('请至少保留一名启用状态的管理员。');
    }
    if (creating || op==='edit') {
      const name = f.name.trim();
      if (!name || name.includes(':')) return error('请输入有效的用户名','name');
      if (others.some(u=>u.name.toLowerCase()===name.toLowerCase())) return error('该用户名已被使用','name');
      patch.name = name;

      const phone = f.phone.trim();
      if (!/^\+?\d{7,15}$/.test(phone)) return error('请输入正确的手机号','phone');
      if (others.some(u=>u.phone===phone)) return error('该手机号已被使用','phone');
      patch.phone = phone;

      if (![ADMIN,OPS].includes(f.role)) return error('请选择角色','role');
      if (!['启用','停用'].includes(f.status)) return error('请选择状态');
      patch.role = f.role;
      patch.full = f.full.trim();
      patch.status = f.status;

      const tgname = f.tgname.trim().replace(/^@/,'');
      if (tgname && !/^[a-z0-9_]+$/i.test(tgname)) return error('TG 号仅支持字母、数字和下划线','tgname');
      if (tgname && others.some(u=>u.tgname.toLowerCase()===tgname.toLowerCase())) return error('该 TG 号已绑定其他后台用户','tgname');
      patch.tgname = tgname;
    }
    if (creating || ['password','self'].includes(op)) {
      if (op==='self' && await digest(f.old,user.salt)!==user.hash) return error('原密码有误','old');
      if (!f.password.trim()) return error('请输入密码','password');
      if (!creating && f.password!==f.confirm) return error('两次输入的密码不一致','confirm');
      if (!creating && user.hash && await digest(f.password,user.salt)===user.hash) return error('新密码不能与原密码相同','password');
      await setPassword(patch,f.password);
    }
    if (Object.keys(patch).length && Object.keys(patch).every(k=>patch[k]===user[k])) return error('请修改后再提交');
    if (needsCode(op,user,f)) {
      const result = await verify(data,actor,actor.key,f.otp);
      if (result) return result;
    }
    if (creating) {
      user.username = `user_${data.nextId++}`;
      user.created = timestamp();
      data.users.unshift(user);
    }
    if (op==='remove') data.users = others;
    if (op==='reset' || op==='unlock') {
      const reason = f.reason.trim();
      if (user.locked) log(data,actor,user,'账号解锁',reason);
      if (op==='reset') {
        log(data,actor,user,'重置身份验证器',reason);
        user.key = null;
        delete user.lastStep;
      }
      user.locked = false;
      user.errors = 0;
    }
    if (!creating && (op!=='edit' || editImpact(user,f))) revoke(user);
    Object.assign(user,patch);
    user.version++;
    if (op==='self') return {write:true,kick:'密码已修改，请重新登录。',phone:user.phone};
    return {write:true,success:`${actions[op]}成功`};
  }

  const icon = (paths,size=16) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  const eye = icon('<path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="pay-slash" d="M4 4l16 16"/>',19);
  const arrow = icon('<path d="m6 9 6 6 6-6"/>',14);
  const avatar = u=>`<span class="pay-avatar tint-${u.id%5}">${esc(Array.from(u.name)[0].toUpperCase())}</span>`;
  const failure = '<div class="pay-error" role="alert"></div>';
  const input = (name,placeholder,attrs='',value='')=>`<input class="rp-input" id="pay-${name}" name="${name}" placeholder="${placeholder}" value="${esc(value)}" ${attrs}>`;
  const field = (name,title,control,required=true)=>`<div class="rp-field"><label for="pay-${name}" class="${required?'rp-required':''}">${title}</label>${control}</div>`;
  const password = (name,title,place,login=false)=>field(name,title,`<div class="pay-control">${input(name,place,`type="password" autocomplete="${login||name==='old'?'current-password':'new-password'}"`)}<button type="button" data-pay="eye" aria-label="显示密码">${eye}</button></div>`,!login);
  const otp = (manage=false)=>`<div data-code>${field('otp',manage?'操作人身份验证码':'动态验证码',`<div class="pay-control">${input('otp','请输入6位动态验证码','inputmode="numeric" maxlength="6" autocomplete="one-time-code"')}<button type="button" class="pay-fill" data-pay="fill" hidden>填入演示码</button></div>`,manage)}</div>`;
  const status = u=>!enabled(u)?'已停用':u.locked?'已锁定':u.key?'已绑定':'未绑定';
  const blank = '<span class="pay-muted">—</span>';

  let filter = {phone:'',name:''}, pageNum = 1, pageSize = 10;
  function renderDictionary() {
    const actor = me();
    if (!actor) return;
    const canEdit = admin(actor);
    const columns = ['分组','字典名称','字典编码','当前值','默认值'];
    if (canEdit) columns.push('操作');
    const row = item => {
      const value = dictionaryValue(state,item);
      const control = `<button type="button" class="rp-link" data-dict-edit="${item.key}">编辑</button>`;
      return `<tr data-dict-key="${item.key}">
        <td><span class="pay-tag blue">登录安全</span></td>
        <td>${item.name}</td><td><code>${item.key}</code></td>
        <td><strong class="${item.addresses?'pay-ip-values':''}">${esc(value || '未配置')}</strong>${item.unit?' '+item.unit:''}</td>
        <td>${item.initial || '空'} ${item.unit}</td>${canEdit?`<td>${control}</td>`:''}
      </tr>`;
    };
    page.innerHTML = `<div class="rp-heading"><h1>字典配置</h1></div>
      <div class="rp-table-wrap pay-dictionary"><table class="rp-table">
        <thead><tr>${columns.map(label=>`<th>${label}</th>`).join('')}</tr></thead>
        <tbody>${entries.map(row).join('')}</tbody>
      </table></div><div class="rp-footer"><span>共 ${entries.length} 条</span></div>`;
    page.querySelectorAll('[data-dict-edit]').forEach(button=>{
      button.onclick=()=>editDictionary(entries.find(item=>item.key===button.dataset.dictEdit));
    });
  }
  function editDictionary(item) {
    if (!item || busy || !me() || !admin(me())) return;
    const previous = dictionaryValue(state,item);
    let editor;
    if (item.options) {
      const choices = item.options.map(option=>`<option${option===previous?' selected':''}>${esc(option)}</option>`).join('');
      editor = field('dict-value','封禁时长',`<select class="rp-select" id="pay-dict-value" name="dict-value" required>${choices}</select>`);
    } else if (item.addresses) {
      editor = field('dict-value','IP 地址',`<textarea class="rp-input pay-ip-editor" id="pay-dict-value" name="dict-value" spellcheck="false" autocapitalize="off" placeholder="每行一个 IPv4 或 IPv6 地址，也可用英文分号分隔">${esc(previous)}</textarea>`,false);
    } else {
      editor = field('dict-value','字典值',`<div class="pay-dict-control">${input('dict-value','请输入正整数','inputmode="numeric" required',previous)}<span>${item.unit}</span></div>`);
    }
    overlay.innerHTML = `<dialog class="rp-modal pay-dialog" aria-labelledby="pay-dict-title">
      <header class="rp-modal-head"><h2 id="pay-dict-title">编辑字典项</h2><button type="button" class="rp-close" data-pay="close" aria-label="关闭">×</button></header>
      <form class="pay-dict-form" novalidate>
        <div class="rp-modal-body">
          <div class="pay-info"><div>字典名称<strong>${item.name}</strong></div><div>默认值<strong>${item.initial || '空'} ${item.unit}</strong></div></div>
          ${editor}
          ${failure}
        </div>
        <footer class="rp-modal-foot"><button type="button" class="rp-btn secondary" data-pay="close">取消</button><button type="submit" class="rp-btn">保存</button></footer>
      </form></dialog>`;
    const modal=overlay.querySelector('dialog');
    const form=modal.querySelector('form');
    const el=form.elements.namedItem('dict-value');
    const alert=form.querySelector('.pay-error');
    modal.oncancel=e=>{if (busy) e.preventDefault();};
    modal.onclose=()=>modal.remove();
    el.oninput=()=>{alert.textContent='';};
    form.onsubmit=async e=>{
      e.preventDefault();
      if (busy) return;
      const value=el.value.trim();
      let next;
      if (item.options) {
        if (!item.options.includes(value)) {
          alert.textContent='请选择封禁时长';
          el.focus();
          return;
        }
        next=value;
      } else if (item.addresses) {
        const addresses=new Set();
        for (const part of value.split(/[\r\n;,，；]+/)) {
          const address=part.trim();
          if (!address) continue;
          const ip=normalizeIp(address);
          if (!ip) {
            alert.textContent='请输入有效的单个 IP 地址，多个地址请换行或用英文分号分隔';
            const start=el.value.indexOf(address);
            el.focus();
            el.setSelectionRange(start,start+address.length);
            return;
          }
          addresses.add(ip);
        }
        if (value && !addresses.size) {
          alert.textContent='请输入有效的 IP 地址，留空可清除白名单';
          el.focus();
          return;
        }
        next=[...addresses].join('\n');
      } else if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
        alert.textContent='次数须为正整数';
        el.select();
        return;
      } else next=Number(value);
      busy=true;
      form.querySelectorAll('button').forEach(btn=>btn.disabled=true);
      try {
        const result=await update(data=>{
          const user=validSession(data,session);
          if (!user || !admin(user)) return {kick:invalidSession(user)};
          if (dictionaryValue(data,item)!==previous) return {stale:true};
          data.dictionary ??= {};
          data.dictionary[item.key]=next;
          return {write:true};
        });
        if (result.kick) return loginView(result.kick);
        modal.close();
        if (banned(state)) return loginView();
        if (current()==='dictionary') renderDictionary();
        showToast(result.stale?'字典值已变更，请重新编辑':'字典值已保存');
      } catch {
        alert.textContent='保存失败，请重试';
        form.querySelectorAll('button').forEach(btn=>btn.disabled=false);
      } finally {
        busy=false;
        if (needsSync) {needsSync=false;sync();}
      }
    };
    modal.showModal();
    if (item.addresses || item.options) el.focus();
    else el.select();
  }
  function renderUsers() {
    const actor = me();
    if (!actor) return;
    const columns = ['用户名','姓名','手机号','TG号','值班状态','角色','创建时间','状态','身份验证器','操作'];
    const rows = state.users.filter(u=>u.name.toLowerCase().includes(filter.name.toLowerCase()) && u.phone.includes(filter.phone));
    const pages = Math.max(1, Math.ceil(rows.length/pageSize));
    pageNum = Math.max(1,Math.min(pageNum,pages));
    const start = (pageNum-1)*pageSize;
    const tag = (text,tone)=>`<span class="pay-tag ${tone}">${text}</span>`;
    function row(u) {
      const buttons = ['self','edit','password','unlock','reset'].filter(op=>permitted(actor,u,op)).map(op=>
        `<button type="button" class="pay-op" data-account="${op}">${op==='edit'?'编辑':actions[op]}</button>`).join('');
      const duty = isOnDuty(u);
      return `<tr data-uid="${u.id}">
        <td>${esc(u.name)}</td><td>${esc(u.full)}</td><td>${esc(u.phone)}</td><td>${esc(u.tgname)}</td>
        <td>${tag(duty?'在线':'离线',duty?'green':'gray')}</td>
        <td>${tag(admin(u)?'管理员':u.role,'blue')}</td><td>${u.created}</td>
        <td>${activeAccount(u)?tag('有效','green'):tag('无效','red')}</td>
        <td>${u.key?tag('已绑定','blue'):tag('未绑定','gray')}</td>
        <td>${buttons||blank}</td></tr>`;
    }
    page.innerHTML = `<div class="pay-users">
      <div class="pay-tabs"><button data-page="home">首页</button><span aria-current="page">用户管理<button type="button" aria-label="关闭用户管理" data-page="home">×</button></span></div>
      <form class="pay-search"><label>手机号<input type="tel" class="rp-input" name="phone" value="${esc(filter.phone)}"></label>
      <label>用户名<input class="rp-input" name="name" value="${esc(filter.name)}"></label>
      <button class="rp-btn" type="submit">查询</button>${admin(actor)?'<button type="button" class="rp-btn" data-account="create">新增</button>':''}</form>
      <div class="rp-table-wrap"><table class="rp-table"><thead><tr>${columns.map(t=>`<th>${t}</th>`).join('')}</tr></thead>
      <tbody>${rows.length ? rows.slice(start,start+pageSize).map(row).join(''):`<tr><td colspan="${columns.length}">暂无符合条件的用户</td></tr>`}</tbody></table></div>
      <div class="pay-pager">共 ${rows.length} 条<select class="rp-select" aria-label="每页条数">${[10,20,50,100].map(n=>`<option value="${n}" ${n===pageSize?'selected':''}>${n}条/页</option>`).join('')}</select>
      <button data-pg="${pageNum-1}" aria-label="上一页" ${pageNum===1?'disabled':''}>‹</button>
      ${Array.from({length:pages},(_,i)=>`<button data-pg="${i+1}" ${i+1===pageNum?'aria-current="page"':''}>${i+1}</button>`).join('')}
      <button data-pg="${pageNum+1}" aria-label="下一页" ${pageNum===pages?'disabled':''}>›</button>
      <label>前往<input class="rp-input" value="${pageNum}" inputmode="numeric" aria-label="跳转页码">页</label></div></div>`;
    page.querySelector('.pay-search').onsubmit = event => {
      event.preventDefault();
      const data = new FormData(event.target);
      filter = {name:data.get('name').trim(),phone:data.get('phone').trim()};
      pageNum = 1;
      renderUsers();
    };
    page.querySelectorAll('tr[data-uid] td').forEach(td=>{td.dataset.label=columns[td.cellIndex];});
    const pager = page.querySelector('.pay-pager');
    pager.querySelector('select').onchange = e=>{ pageSize=+e.target.value; pageNum=1; renderUsers(); };
    pager.querySelector('input').onchange = e=>{ pageNum=Math.floor(+e.target.value)||1; renderUsers(); };
    pager.querySelector('input').onkeydown = e=>{if(e.key==='Enter') e.target.blur();};
    pager.onclick = e=>{if(e.target.dataset.pg){pageNum=+e.target.dataset.pg; renderUsers();}};
  }

  function dialog(op,uid) {
    const user = find(state,uid);
    if (!permitted(me(),user,op)) return;
    const editing = op==='edit'||op==='create';
    const info = user && !editing ? `<div class="pay-info"><div>用户名<strong>${esc(user.name)}</strong></div><div>手机号<strong>${esc(user.phone)}</strong></div></div>`:'';
    let body = '';
    if (editing) {
      const u = user || {name:'',full:'',phone:'',tgname:'',role:OPS,status:'启用'};
      body = `<div class="pay-grid">
        ${field('name','用户名',input('name','请输入用户名','maxlength="32"',u.name))}
        ${field('full','姓名',input('full','请输入姓名','maxlength="32"',u.full),false)}
        ${field('phone','手机号',input('phone','请输入手机号','type="tel" maxlength="16"',u.phone))}
        ${field('tgname','TG号',input('tgname','不包含 @','maxlength="40"',u.tgname),false)}
        ${field('role','角色',`<select name="role" id="pay-role" class="rp-select"><option>${OPS}</option><option ${admin(u)?'selected':''}>${ADMIN}</option></select>`)}
        ${field('status',u.locked?'启用账号':'状态',`<div class="pay-state"><button type="button" id="pay-status" role="switch" class="rp-switch ${enabled(u)?'on':''}" aria-checked="${enabled(u)}" data-pay="status"></button><input type="hidden" name="status" value="${u.status}"><span></span></div>`)}
        </div>${user?'':password('password','登录密码','请输入登录密码')}`;
    } else if (op==='unlock'|| op==='reset') {
      body = field('reason','操作原因',input('reason','选填','maxlength="180"'),false);
    } else if (op==='password'||op==='self') {
      body = (op==='self'?password('old','原密码','请输入原密码'):'')+password('password','新密码','请输入新密码')+password('confirm','确认密码','请再次输入新密码');
    }
    overlay.innerHTML = `<dialog class="rp-modal pay-dialog" aria-labelledby="pay-title">
      <header class="rp-modal-head"><h2 id="pay-title">${actions[op]}</h2><button class="rp-close" type="button" data-pay="close" aria-label="关闭">×</button></header>
      <form data-task="manage" autocomplete="off" novalidate>
      <input type="hidden" name="op" value="${op}"><input type="hidden" name="uid" value="${uid}"><input type="hidden" name="version" value="${user?.version||0}">
      <div class="rp-modal-body"><div class="pay-impact" hidden></div>${info}${body}${otp(true)}${failure}</div>
      <footer class="rp-modal-foot">${op==='edit'?'<button type="button" class="rp-link pay-delete" data-pay="remove">删除用户</button>':''}
      <button type="button" class="rp-btn secondary" data-pay="close">取消</button><button class="rp-btn ${op==='remove'?'pay-red':''}" type="submit">确定</button></footer>
      </form></dialog>`;
    const modal = overlay.querySelector('dialog'), form = modal.querySelector('form');
    const flags = () => {
      const values = Object.fromEntries(new FormData(form));
      if (editing) {
        const on = values.status === '启用';
        form.querySelector('.pay-state span').textContent = user?.locked
          ? (on ? '解锁后生效' : '已停用') : (on ? '有效' : '无效');
      }
      const note = op==='edit'?editImpact(user,values):impacts[op];
      const impact = form.querySelector('.pay-impact');
      impact.hidden = !note;
      impact.textContent = note || '';
      const required = needsCode(op,user,values);
      const code = form.querySelector('[data-code]');
      code.hidden = !required;
      if (!required) form.elements.otp.value = '';
      form.elements.otp.disabled = !required;
      tick();
    };
    form.addEventListener('input',flags);
    flags();
    modal.oncancel = e=>{if(busy) e.preventDefault();};
    modal.onclose = ()=>modal.remove();
    modal.showModal();
    form.querySelector('input:not([type=hidden]):not(:disabled)')?.focus();
  }
  function demoPicker(blocked) {
    const demos = blocked ? [] : state.users.filter(u=>u.sample);
    return `<details class="pay-picker"><summary>${blocked?'演示环境':'演示账号'}${arrow}</summary>
      <div class="pay-list">${demos.map(u=>`<button type="button" data-sample="${u.id}">${avatar(u)}<b>${esc(u.name)}</b><span>${admin(u)?'管理员':'运营'} · ${status(u)}</span></button>`).join('')}
      <label class="pay-network">模拟 IP<select class="rp-select" data-demo-ip>${demoIps.map(ip=>`<option ${ip===sourceIp?'selected':''}>${ip}</option>`).join('')}</select></label>
      </div></details>`;
  }
  function loginView(message='',phone='',preset=false) {
    view++;
    sessionStorage.removeItem(storageKey);
    session = pending = null;
    overlay.replaceChildren();
    page.replaceChildren();
    profile.replaceChildren();
    shell.hidden = true;
    gate.hidden = false;
    leave();
    document.title = '支付中台 · 登录';
    if (banned(state)) {
      selected = null;
      panel.innerHTML = `<section class="pay-denied">
        <div class="pay-title"><h1>登录受限</h1>${demoPicker(true)}</div>
        <div class="pay-ban" role="alert"><strong>${banMessage(state)}</strong><span>IP　${sourceIp}</span></div>
      </section>`;
      return;
    }
    const demos = state.users.filter(u=>u.sample);
    const user = demos.find(u=>u.phone===phone) || (preset && demos.find(activeAccount));
    selected = user?.id;
    panel.innerHTML = `<form data-task="login" novalidate>
      <div class="pay-title"><h1>账号登录</h1>
      ${demoPicker(false)}</div>
      ${field('phone','手机号',input('phone','请输入手机号','type="tel" autocomplete="username"',phone||user?.phone||''),false)}
      ${password('password','密码','请输入密码',true)}${otp()}
      <p class="pay-help">首次绑定或重置身份验证器后，请留空并点击登录。</p>
      ${failure}<button type="submit" class="rp-btn pay-primary">登录</button>
      <p class="pay-demo-note">仅供原型演示，请勿填写真实账号或密码。</p>
    </form>`;
    if (preset && user?.preset) panel.querySelector('[name=password]').value=DEMO_PASSWORD;
    if (message) panel.querySelector('.pay-error').textContent=message;
    tick();
  }
  function binding(result) {
    view++;
    pending = result.bind;
    const u = find(state,pending.id);
    document.title = '支付中台 · 绑定身份验证器';
    panel.innerHTML = `<form data-task="bind" novalidate>
      <div class="pay-title"><h1>绑定身份验证器</h1></div>
      <div class="pay-identity">${esc(u.name)}<span>${esc(u.phone.replace(/^(.{3}).+(.{4})$/,'$1 **** $2'))}</span></div>
      <div class="pay-scan">使用身份验证器扫码<div class="pay-qr" role="img" aria-label="绑定二维码"></div>
      <div class="pay-time">二维码有效期 <time>10:00</time></div></div>
      ${otp()}${failure}<button type="submit" class="rp-btn pay-primary">确认绑定</button>
      <button class="rp-link pay-back" type="button" data-pay="exit">退出登录</button></form>`;
    panel.querySelector('.pay-qr').append(result.canvas);
    panel.querySelector('input').focus();
    tick();
  }
  function expire() {
    if (!pending || !pending.key) return;
    pending.key = null;
    const form = panel.querySelector('form');
    form.querySelector('.pay-qr').innerHTML=`<div>${EXPIRED}<button type="button" class="rp-btn secondary" data-pay="refresh">刷新二维码</button></div>`;
    form.querySelector('.pay-time').hidden=true;
    form.querySelector('.pay-error').textContent='';
    form.elements.otp.value='';
    form.elements.otp.disabled=true;
    form.querySelector('[type=submit]').disabled=true;
  }
  function sampleKey(form) {
    if (!form) return;
    const task = form.dataset.task;
    const user = task==='manage'?me():find(state,selected);
    if (!user?.sample || !activeAccount(user)) return;
    if (task==='login' && form.elements.phone.value!==user.phone) return;
    const key = task==='bind'?pending?.key:user.key;
    if (key) return {user,key};
  }
  function tick() {
    if (panel.querySelector('.pay-denied') && !banned(state)) {
      loginView('','',true);
      return;
    }
    if (pending && pending.key) {
      const seconds = Math.ceil((pending.until-Date.now())/1000);
      if (seconds<=0) expire();
      else panel.querySelector('time').textContent=`${two(Math.floor(seconds/60))}:${two(seconds%60)}`;
    }
    const form = root.querySelector('form[data-task]');
    if (!form) return;
    const fill = form.querySelector('[data-pay=fill]');
    const demo = sampleKey(form);
    fill.hidden = !demo;
    if (demo) {
      const wait = demo.user.lastStep>=nowStep();
      fill.disabled = wait;
      fill.textContent = wait ? `新码 ${30-Math.floor(Date.now()/1000)%30}s` : '填入演示码';
    }
  }
  function updateApp() {
    const u=me();
    if (!u) return;
    const visible = ({id,name,username,tgname,role,status})=>({id,name,username,tgname,role,status});
    onData(visible(u),state.users.map(visible));
    if (!profile.children.length || profile.dataset.name!==u.name) {
      profile.dataset.name=u.name;
      profile.innerHTML = `<details><summary>${avatar(u)}<span><b>${esc(u.name)}</b><small>${u.role}</small></span>${arrow}</summary>
        <div class="pay-list"><button data-account="self" type="button">修改密码</button><button data-pay="exit" type="button">退出登录</button></div></details>`;
    }
  }
  function openApp(uid) {
    view++;
    pending=null;
    const user=find(state,uid);
    session = {id:uid,rev:user.rev};
    sessionStorage.setItem(storageKey,JSON.stringify(session));
    panel.replaceChildren();
    gate.hidden=true;
    shell.hidden=false;
    filter={phone:'',name:''};
    pageNum=1;
    updateApp();
    enter();
    window.scrollTo(0,0);
  }
  async function sync() {
    if (busy || !db) return;
    const stamp=view;
    const data=await dataStore();
    if (!data || busy || stamp!==view) return;
    const old=state;
    state=data;
    if (banned(state)) {
      if (!panel.querySelector('.pay-denied')) loginView();
      return;
    }
    if (panel.querySelector('.pay-denied')) return loginView('','',true);
    if (session) {
      if (!me()) return loginView(invalidSession(find(state,session.id)),find(old,session.id)?.phone);
      updateApp();
      if (current()==='users' && (old.nextId!==state.nextId || old.users.some(u=>find(state,u.id)?.version!==u.version))) renderUsers();
      if (current()==='logs' && old.logs.length!==state.logs.length) renderLogsAgain();
      if (current()==='dictionary' && entries.some(item=>dictionaryValue(old,item)!==dictionaryValue(state,item))) renderDictionary();
    }
    if (pending) {
      const u=find(state,pending.id);
      if (!u || u.key || u.rev!==pending.rev) return loginView(invalidSession(u),u?.phone);
      if (u.challenge!==pending.challenge) expire();
    }
    tick();
  }
  function failed(form,result) {
    const {elements,dataset} = form;
    if (dataset.task==='login') {
      // Keep the submitted fields in this form only. Never persist a failed login.
      elements.password.type='password';
      form.querySelector('[data-pay=eye]').setAttribute('aria-label','显示密码');
    } else if (result.field) {
      if (result.field==='otp') elements.otp.value='';
      elements.namedItem(result.field)?.focus();
    }
    form.querySelector('.pay-error').textContent=result.message;
  }
  async function submit(form,refresh=false) {
    if (busy) return;
    busy=true;
    const btn = form.querySelector('[type=submit]');
    const values = Object.fromEntries(new FormData(form));
    const task = form.dataset.task;
    btn.disabled=true;
    try {
      const result = await update(async data=>{
        if (banned(data)) return {kick:banMessage(data)};
        if (task==='manage') return manage(data,values);
        const checked = task==='login' ? await login(data,values) : await bind(data,{...values,refresh},pending);
        return refresh ? checked : trackIp(data,checked);
      });
      if (result.kick) loginView(result.kick,result.phone);
      else if (result.message) failed(form,result);
      else if (result.expired) expire();
      else if (result.bind) binding(result);
      else if (result.signin) openApp(result.signin);
      else if (result.success) {
        form.closest('dialog').close();
        updateApp();
        if (values.op==='create') { filter={name:'',phone:''}; pageNum=1; }
        if (current()==='users') renderUsers();
        showToast(result.success);
      }
    } catch (err) {
      failed(form,error(OFFLINE,'otp'));
    } finally {
      busy=false;
      btn.disabled=task==='bind' && !pending?.key;
      tick();
      if (needsSync) { needsSync=false; sync(); }
    }
  }
  let needsSync=false;
  panel.addEventListener('change',e=>{
    if (!e.target.matches('[data-demo-ip]')) return;
    if (busy || !demoIps.includes(e.target.value)) {
      e.target.value=sourceIp;
      return;
    }
    sourceIp=e.target.value;
    sessionStorage.setItem(ipKey,sourceIp);
    loginView('','',true);
  });
  root.addEventListener('submit',e=>{
    if (e.target.dataset.task) {e.preventDefault(); submit(e.target);}
  });
  root.addEventListener('input',e=>{
    const form = e.target.closest('form[data-task]');
    if (!form) return;
    if (e.target.name==='otp') e.target.value=e.target.value.replace(/\D/g,'').slice(0,6);
    if (form.dataset.task==='login' && e.target.name==='phone') {
      selected=state.users.find(u=>u.sample && u.phone===e.target.value)?.id;
      tick();
    }
    form.querySelector('.pay-error').textContent='';
  });
  document.addEventListener('click',e=>{
    root.querySelectorAll('.pay-picker[open],#pay-profile details[open]').forEach(el=>{
      if (!el.contains(e.target)||e.target.closest('button')) el.open=false;
    });
  });
  root.addEventListener('click',async e=>{
    const button=e.target.closest('[data-account],[data-pay],[data-sample]');
    if (!button || busy) return;
    const {pay,account,sample}=button.dataset;
    const form=button.form;
    if (sample) return loginView('',find(state,+sample).phone,true);
    if (account) return dialog(account,account==='self'?session.id:Number(button.closest('tr')?.dataset.uid||0));
    if (pay==='eye') {
      const el = button.previousElementSibling;
      el.type=el.type==='text'?'password':'text';
      button.setAttribute('aria-label',el.type==='text'?'隐藏密码':'显示密码');
    }
    if (pay==='status') {
      const on = button.classList.toggle('on');
      button.setAttribute('aria-checked',String(on));
      form.elements.status.value=on?'启用':'停用';
      form.elements.status.dispatchEvent(new Event('input',{bubbles:true}));
    }
    if (pay==='remove') {const uid=+form.elements.uid.value;form.closest('dialog').close();dialog('remove',uid);}
    if (pay==='close') button.closest('dialog').close();
    if (pay==='refresh') return submit(form,true);
    if (pay==='fill') {
      const demo=sampleKey(form);
      if (!demo) return;
      const input=form.elements.otp;
      input.value=await totp(demo.key,nowStep());
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.focus();
    }
    if (pay==='exit') {
      const step=pending;
      const phone=find(state,step?.id||session?.id)?.phone;
      loginView('',phone);
      if (step) await update(data=>{
        const user=find(data,step.id);
        if (user?.challenge===step.challenge) {delete user.challenge; return {write:true};}
      });
    }
  });
  async function start() {
    try {
      const savedIp=sessionStorage.getItem(ipKey);
      if (demoIps.includes(savedIp)) sourceIp=savedIp;
      db=await openDatabase();
      bus=new BroadcastChannel(DB);
      await update(data=>{
        if (!data.loginLimits) return;
        migrateLimits(data);
        return {write:true};
      });
      const token=JSON.parse(sessionStorage.getItem(storageKey)||'null');
      if (validSession(state,token)) openApp(token.id);
      else loginView('','',true);
      bus.onmessage=()=>{if (busy) needsSync=true;else sync();};
      window.addEventListener('focus',sync);
      window.addEventListener('pageshow',sync);
      setInterval(tick,500);
    } catch (err) {
      panel.innerHTML='<h1>支付中台</h1><p>无法访问本地数据，请使用支持本地存储的浏览器打开。</p><button class="rp-btn" type="button">重新加载</button>';
      panel.querySelector('button').onclick=()=>location.reload();
      console.error(err);
    }
  }
  return {start,renderUsers,renderDictionary,logs:()=>state?.logs||[]};
}
