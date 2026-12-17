// IN02 · 游戏管理。仅本地原型，数据由游戏菜单共享，关闭标签页后还原。
(() => {
'use strict';
const routes = {
  '/admin/provider_define': 'providers', '/admin/category_define': 'definitions',
  '/admin/game_maintain': 'maintenance', '/admin/label': 'labels', '/admin/category': 'categories',
  '/admin/game_label_relate': 'labelLinks', '/admin/game_category_relate': 'categoryLinks',
  '/admin/game_entries': 'gameEntries', '/admin/game_routing': 'routing',
  '/admin/game_mappings': 'gameMappings', '/admin/games': 'games', '/admin/game_round_record': 'rounds'
};
const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const unique = items => [...new Set(items.filter(Boolean))];
const lower = s => String(s ?? '').trim().toLowerCase();
const sessionKey = 'in02:game-management:v1:' + location.pathname;
let db;
function loadData() {
  try {
    const cached = JSON.parse(sessionStorage.getItem(sessionKey));
    if (cached?.games?.length) return cached;
  } catch { /* 禁用本地存储时使用当前页内存 */ }
  return makeGameData();
}
function save() {
  try { sessionStorage.setItem(sessionKey, JSON.stringify(db)); }
  catch { /* 在禁用本地存储的浏览器中仍可切换菜单 */ }
}
// 旧版原型把各包标签合并到一组。只在读到旧会话时拆分，不重置用户修改或其他表。
function restorePackageLabels(){
  if(db.labels.every(r=>r.pkg) && db.labelLinks.every(r=>r.pkg!=='all' && packageIds(r.pkg).length===1))return false;
  const oldLabels=db.labels;
  const labels=oldLabels.filter(r=>r.pkg);
  const scoped=new Map();
  const key=(pkg,id)=>pkg+'/'+id;
  let nextLabel=Math.max(32,...oldLabels.map(r=>r.id));
  function resolve(pkg,source,originalId){
    const k=key(pkg,source.id);
    if(scoped.has(k))return scoped.get(k);
    let label=labels.find(r=>r.pkg===pkg && lower(r.name)===lower(source.name));
    if(!label){
      const id=originalId&&!byId(labels,originalId)?originalId:++nextLabel;
      label={...source,pkg,id};
      labels.push(label);
    }
    scoped.set(k,label.id);
    return label.id;
  }
  for(const row of oldLabels){
    if(row.pkg)continue;
    // 全局标签 1–6 由原 101 包保留，其他包沿用合并前的标签主键。
    resolve('101',row,row.id);
    if(row.id>=1 && row.id<=labelNames.length){
      for(const [pkg,start,count] of labelGroups){
        if(row.id<=count)resolve(pkg,row,start+row.id-1);
      }
    }
  }
  const known=packages();
  let nextLink=Math.max(0,...db.labelLinks.map(r=>r.id));
  db.labelLinks=db.labelLinks.flatMap(link=>{
    const source=byId(oldLabels,link.labelId);
    const scope=link.pkg==='all'?known:unique(packageIds(link.pkg));
    // 直连游戏只在游戏所属包可用。入口按旧范围逐包保留展示位置。
    const direct=link.type==='游戏'||(!link.type&&link.gameId!=null&&link.entryId==null);
    const game=direct?byId(db.games,link.typeValue??link.gameId):null;
    // 无法匹配的旧直连仅保留原范围内的一条待修正记录，不向其他包增加展示。
    const targets=direct?[game&&scope.includes(game.pkg)?game.pkg:scope[0]]:scope;
    return targets.map((pkg,i)=>({...link,id:i?++nextLink:link.id,pkg,
      labelId:source?resolve(pkg,source):link.labelId}));
  });
  db.labels=labels.sort((a,b)=>a.id-b.id);
  return true;
}
function stamp() {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset()*60000).toISOString().slice(0,19).replace('T',' ');
}
function notify(root,text) {
  root.querySelector('.gm-toast')?.remove();
  const tip=document.createElement('div');
  tip.className='gm-toast'; tip.setAttribute('role','status'); tip.textContent=text;
  root.append(tip); setTimeout(()=>tip.remove(),2400);
}
const gameName = g => g ? `${g.name} (${g.id}/${g.agent})` : '';
const byId = (rows,id) => rows.find(r=>r.id===Number(id));
function pickedGame(value) {
  const key=lower(value);
  return key && (db.games.find(g=>String(g.id)===key || lower(gameName(g))===key) ||
                 db.games.find(g=>lower(g.name)===key)) || undefined;
}
function gameStatus(g) {
  if (g.status==='维护中' || isGameMaintained(g)) return '维护中';
  return g.status === '内测' ? '内测' : g.enabled === false ? '无效' : '有效';
}
const isPlacement=kind=>kind==='labelLinks'||kind==='categoryLinks';
// 标签关联只存一个包。分类关联还支持多个包和 all。
const packageIds=scope=>String(scope||'').split(',').filter(Boolean);
const matchesPackage=(scope,id)=>scope==='all'||packageIds(scope).includes(String(id));
const showSourcePackage=scope=>!scope||scope==='all'||String(scope).includes(',');
const packageText=scope=>scope==='all'?'全部':packageIds(scope).join('、');
const linkTypes=['游戏','游戏入口'];
const targetRows=type=>type==='游戏入口'?db.gameEntries:db.games;
const valueLabel=type=>type==='游戏入口'?'入口ID':'游戏ID';
const targetTitle=(type,row)=>type==='游戏入口'?`${row.name} (入口ID ${row.id} · ${row.status})`:gameName(row);
function targetFields(row,withPrefix,view){
  const type=row.type||'游戏';
  const target=byId(targetRows(type),row.typeValue);
  const control=view
    ? `<input id="gm-typeValue" readonly value="${esc(target?targetTitle(type,target):row.typeValue)}">`
    : `<input type="hidden" name="typeValue" value="${esc(row.typeValue)}"><div data-target-picker aria-label="类型值"></div>`;
  return selectField('type','关联类型',linkTypes,type,true)+
    (withPrefix&&(!view||type==='游戏')?selectField('prefix','游戏名前缀',prefixes(),row.prefix):'')+
    field('typeValue','类型值',control,true);
}
// 包、标签和游戏选择器。仅确认候选项时更新配置，搜索文字不写入数据。
function mountPicker(host, {options, value, multi=false, exclusive, locked, free=false, clearOnSearch=false, placeholder, emptyText, onChange}) {
  const create=(tag, cls, text)=>{
    const el=document.createElement(tag);
    el.className=cls;
    if(text!=null) el.textContent=text;
    return el;
  };
  const box=create('div','gr-picker'), chips=create('span','gr-picker-chips');
  const input=create('input','gr-picker-input'), list=create('div','gr-picker-list');
  let selected=multi ? [...(value || [])] : (value==null || value==='' ? [] : [value]);
  let active=-1, choices=[], searching=false, frame=0;
  const label=id=>String(options.find(o=>o.value===id)?.label ?? id);
  input.type='text';
  input.autocomplete='off';
  input.placeholder=placeholder || (free?'搜索或输入包ID':'搜索游戏名称 / ID');
  if(free) input.inputMode='numeric';
  input.setAttribute('role','combobox');
  input.setAttribute('aria-autocomplete','list');
  input.setAttribute('aria-label',host.getAttribute('aria-label') || input.placeholder);
  input.setAttribute('aria-expanded','false');
  list.id='gr-opts-'+Math.random().toString(36).slice(2);
  list.setAttribute('role','listbox');
  if(multi) list.setAttribute('aria-multiselectable','true');
  input.setAttribute('aria-controls',list.id);
  list.setAttribute('popover','manual');
  list.hidden=true;
  box.append(chips,input,list);
  host.replaceChildren(box);
  function removeButton(id,cls) {
    const button=create('button',cls,'×');
    button.type='button';
    button.setAttribute('aria-label','移除 '+label(id));
    button.onmousedown=e=>e.preventDefault();
    button.onclick=e=>{e.preventDefault();e.stopPropagation();choose(id,true);};
    return button;
  }
  function drawValue(){
    chips.replaceChildren();
    box.querySelector('.gr-picker-clear')?.remove();
    input.value='';
    searching=false;
    if(multi) {
      for(const id of selected){
        const chip=create('span','gr-picker-chip');
        chip.title=label(id);
        chip.append(create('span','gr-picker-name',chip.title));
        if(id!==locked)chip.append(removeButton(id,'gr-picker-remove'));
        chips.append(chip);
      }
    } else if(selected.length) {
      input.value=label(selected[0]);
      box.insertBefore(removeButton(selected[0],'gr-picker-clear'),list);
    }
  }
  function position(){
    const r=box.getBoundingClientRect(), up=r.bottom+245>innerHeight && r.top>innerHeight-r.bottom;
    const width=Math.min(Math.max(240,r.width),innerWidth-16);
    Object.assign(list.style,{
      width:width+'px',
      maxHeight:Math.max(50,Math.min(245,(up?r.top:innerHeight-r.bottom)-12))+'px',
      left:Math.max(8,Math.min(r.left,innerWidth-width-8))+'px',
      top:up?'auto':r.bottom+4+'px',
      bottom:up?innerHeight-r.top+4+'px':'auto'
    });
  }
  function close(){
    cancelAnimationFrame(frame);
    if(!list.hidden && list.hidePopover && list.isConnected) list.hidePopover();
    list.hidden=true;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
    if(searching) drawValue();
  }
  function highlight(index){
    if(!choices.length) return;
    list.children[active]?.classList.remove('is-active');
    active=(index+choices.length)%choices.length;
    const item=list.children[active];
    item.classList.add('is-active');
    input.setAttribute('aria-activedescendant',item.id);
    if(item.offsetTop<list.scrollTop) list.scrollTop=item.offsetTop;
    else if(item.offsetTop+item.offsetHeight>list.scrollTop+list.clientHeight)
      list.scrollTop=item.offsetTop+item.offsetHeight-list.clientHeight;
  }
  function open(){
    const q=searching ? input.value.trim().toLowerCase() : '';
    const exact=options.find(o=>String(o.value)===q);
    const add=free && /^[1-9]\d*$/.test(q) && !exact;
    choices=exact?[exact]:add?[{value:q,label:(selected.includes(q)?'':'添加包ID ')+q}]:[];
    for(const o of options) {
      if(choices.length>=50)break;
      if(o!==exact && (!q || (o.value+' '+o.label+' '+(o.agent||'')).toLowerCase().includes(q)))choices.push(o);
    }
    active=-1;
    input.removeAttribute('aria-activedescendant');
    list.replaceChildren();
    choices.forEach((o,i)=>{
      const item=create('div','gr-picker-option',o.label);
      item.id=list.id+'-'+i;
      item.dataset.value=o.value;
      item.dataset.index=i;
      item.setAttribute('role','option');
      if(o.value===locked)item.setAttribute('aria-disabled','true');
      item.setAttribute('aria-selected',String(selected.includes(o.value)));
      list.append(item);
    });
    if(!choices.length)list.append(create('div','gr-picker-none',emptyText || (free?'请输入正整数包ID':host.hasAttribute('data-source')?'未找到可配置的入口':'未找到匹配的游戏')));
    if(list.hidden) {
      list.hidden=false;
      if(list.showPopover)list.showPopover();
      input.setAttribute('aria-expanded','true');
      // 跟随滚动容器，控件销毁即终止，无文档级事件。
      function watch(){
        if(!box.isConnected || list.hidden)return;
        if(document.activeElement!==input)return close();
        position();
        frame=requestAnimationFrame(watch);
      }
      frame=requestAnimationFrame(watch);
    }
    position();
    list.scrollTop=0;
    const chosen=(!multi&&!q)?choices.findIndex(o=>o.value===selected[0]):-1;
    highlight(Math.max(0,chosen));
  }
  function choose(id,remove=false){
    if(id===locked)return;
    if(!multi)selected=remove?[]:[id];
    else if(remove||selected.includes(id))selected=selected.filter(v=>v!==id);
    else if(id===exclusive||selected.includes(exclusive))selected=[id];
    else selected.push(id);
    drawValue();
    if(multi) {
      if(document.activeElement===input)open();
    } else close();
    onChange?.(multi?[...selected]:selected[0]??'');
  }
  list.onmousedown=e=>e.preventDefault();
  list.onclick=e=>{
    const item=e.target.closest('[role=option]');
    if(item){e.preventDefault();choose(choices[Number(item.dataset.index)].value);}
  };
  box.onclick=e=>{
    if(list.contains(e.target)||e.target.closest('button'))return;
    if(document.activeElement!==input)input.focus();
    if(list.hidden)open();
    if(!multi&&!searching)input.select();
  };
  input.onfocus=()=>{open();input.select();};
  input.onblur=close;
  input.oninput=()=>{
    // 重新搜索时撤销原选择，不能把搜索文字或上一次的 ID 直接提交。
    if(clearOnSearch&&!multi&&selected.length){
      selected=[];
      box.querySelector('.gr-picker-clear')?.remove();
      onChange?.('');
    }
    searching=true;
    open();
  };
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();
      if(list.hidden)open();else highlight(active+(e.key==='ArrowDown'?1:-1));
    } else if(e.key==='Enter'){
      e.preventDefault();
      if(list.hidden)open();else if(choices[active])choose(choices[active].value);
    } else if(e.key==='Escape'&&!list.hidden){
      e.preventDefault();e.stopPropagation();close();
    }
  };
  drawValue();
  return input;
}

// 分类关联的查询栏和抽屉共用前缀规则，切走后不提交旧条件。
function wireGamePrefix(form){
  const {type,prefix}=form.elements;
  if(!prefix)return;
  const field=prefix.closest('.gm-row,.gm-field');
  function update(){
    const hidden=type.value!=='游戏';
    if(hidden)prefix.value='';
    field.hidden=hidden;
    prefix.disabled=hidden;
  }
  type.addEventListener('change',update);
  update();
}

function wirePlacement(form,kind){
  const {pkg,type,typeValue,prefix}=form.elements;
  const targetHost=form.querySelector('[data-target-picker]');
  const single=kind==='labelLinks';
  function renderPackages(){
    const choices=packages().map(value=>({value,label:value}));
    const placeholder=single?'请选择包ID':'请选择包ID（可多选）';
    const input=mountPicker(form.querySelector('[data-link-packages]'),{
      options:single?choices:[{value:'all',label:'全部'},...choices],
      multi:!single,exclusive:'all',value:single?pkg.value:packageIds(pkg.value),
      placeholder,emptyText:'未找到匹配的包',
      onChange:ids=>{
        pkg.value=single?ids:ids.join(',');
        validate();
        pkg.dispatchEvent(new Event('change'));
      }
    });
    input.id='gm-pkg';
    input.setAttribute('aria-required','true');
    function validate(){
      input.placeholder=pkg.value?'':placeholder;
      input.setCustomValidity(pkg.value?'':'请选择包ID');
    }
    validate();
  }
  // 直连游戏按包筛选，入口跨包共用。搜索框不参与表单提交。
  function renderTargets(){
    const targetType=type.value;
    const isGame=targetType==='游戏';
    const rows=targetType?targetRows(targetType).filter(r=>
      (!isGame||!pkg.value||matchesPackage(pkg.value,r.pkg))&&
      (!isGame||!prefix?.value||lower(r.name).startsWith(lower(prefix.value)))
    ):[];
    const options=rows.map(r=>({
      value:String(r.id),
      label:targetTitle(targetType,r)+(isGame&&showSourcePackage(pkg.value)?' · 包 '+r.pkg:'')
    }));
    if(!options.some(o=>o.value===typeValue.value))typeValue.value='';
    const input=mountPicker(targetHost,{
      options,value:typeValue.value,clearOnSearch:true,
      placeholder:targetType?'搜索'+valueLabel(targetType)+'或名称':'请先选择关联类型',
      emptyText:'未找到匹配的'+targetType,
      onChange:id=>{
        typeValue.value=id;
        validate();
        if(id&&isGame)choosePackage(byId(rows,id));
      }
    });
    input.id='gm-typeValue';
    input.required=true;
    input.disabled=!targetType;
    function validate(){
      input.setCustomValidity(typeValue.value?'':'请从下拉列表中选择'+targetType);
      form.querySelector('.gm-error').textContent='';
    }
    validate();
  }
  function choosePackage(row){
    if(!pkg.value&&row){
      pkg.value=row.pkg;
      renderPackages();
      pkg.dispatchEvent(new Event('change'));
    }
  }
  renderPackages();
  wireGamePrefix(form);
  type.onchange=()=>{
    typeValue.value='';
    renderTargets();
  };
  // 标签按包区分，同名标签仍使用各自的主键。分类继续全局共用。
  const dependent=form.elements.labelId;
  function renderLabels(){
    const selected=byId(db.labels,dependent.value);
    const keep=selected?.pkg===pkg.value?dependent.value:'';
    dependent.innerHTML=optionHtml(labelOptions(pkg.value),keep,'请选择标签ID');
    const input=mountPicker(dependent.nextElementSibling,{
      options:Array.from(dependent.options).filter(o=>o.value).map(o=>({value:o.value,label:o.text})),
      value:dependent.value,placeholder:'请选择标签ID',emptyText:'未找到匹配的标签',clearOnSearch:true,
      onChange:id=>{
        dependent.value=id;
        if(id)choosePackage(byId(db.labels,id));
      }
    });
    input.id='gm-labelId';
    input.required=true;
  }
  if(single){
    const host=document.createElement('div');
    host.setAttribute('aria-label','标签ID');
    dependent.after(host);
    dependent.hidden=true;
    dependent.required=false;
    dependent.removeAttribute('id');
    renderLabels();
  }
  pkg.onchange=()=>{
    if(single)renderLabels();
    if(type.value==='游戏')renderTargets();
  };
  if(prefix)prefix.onchange=renderTargets;
  renderTargets();
}


function gamePicker(name,value,placeholder='游戏名称 / ID') {
  const g=byId(db.games,value);
  return `<input type="search" id="gm-${name}" name="${name}" class="gm-game" list="gm-choices-${name}" autocomplete="off" value="${esc(g ? gameName(g) : value)}" placeholder="${esc(placeholder)}"><datalist id="gm-choices-${name}"></datalist>`;
}
// 只为搜索结果生成选项，避免每次重绘几千个 option。
function wirePickers(root) {
  for(const input of root.querySelectorAll('.gm-game')) {
    const form=input.form, list=root.querySelector('#'+input.getAttribute('list'));
    const options=()=>{
      const prefix=lower(form?.elements.namedItem('prefix')?.value);
      const pkg=form?.elements.namedItem('pkg')?.value;
      const query=lower(input.value);
      const choices=[];
      for(const game of db.games) {
        if(pkg && game.pkg!==pkg || prefix && !lower(game.name).startsWith(prefix)) continue;
        const name=gameName(game);
        if(!query || lower(name).includes(query)) choices.push(`<option value="${esc(name)}"></option>`);
        if(choices.length===60) break;
      }
      list.innerHTML=choices.join('');
    };
    input.addEventListener('focus',options);
    input.addEventListener('input',options);
    for(const key of ['prefix','pkg']) {
      form?.elements.namedItem(key)?.addEventListener('change',()=>{
        const g=pickedGame(input.value);
        const pkg=form.elements.namedItem('pkg')?.value;
        if(g && ((pkg && g.pkg!==pkg) || !lower(g.name).startsWith(lower(form.elements.namedItem('prefix')?.value)))) input.value='';
        options();
      });
    }
    options();
  }
}
function optionHtml(options,value,placeholder='全部') {
  return `<option value="">${esc(placeholder)}</option>`+options.map(entry=>{
    const [key,text]=Array.isArray(entry)?entry:[entry,entry];
    return `<option value="${esc(key)}" ${String(key)===String(value)?'selected':''}>${esc(text)}</option>`;
  }).join('');
}
const packages = () => unique([
  ...[...db.labelLinks,...db.categoryLinks].flatMap(r=>r.pkg==='all'?[]:packageIds(r.pkg)),
  ...db.labels.map(r=>r.pkg),
  ...db.games.map(r=>r.pkg),
  ...(db.providerRouting?.frames||[]).flatMap(f=>f.packages)
]).sort((a,b)=>a-b);
const prefixes = () => unique(db.games.map(g=>g.name.slice(0,1).toUpperCase())).sort();
const formValues = form => Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]));
const coverRoot = new URL('../六个游戏封面_方形20KB/',document.currentScript.src);
const covers = {202605:'03_Chicken_Road_2',202603:'05_Limbo',202598:'02_Squid_Gameblier',201302:'06_Mines'};
const imageLabels = {icon:'图标',cover:'图片',selected:'选中图片',unselected:'未选中图片',lobby:'大厅图片',small:'小图',medium:'中图',large:'大图'};
// 外部路径只作为配置文本保留，演示时仅显示原型自带的本地封面或缩略标识。
function picture(r,key,large=false) {
  const title=esc(r.name+' · '+imageLabels[key]);
  const size=large?' big':'';
  if(!r[key]) return '—';
  if (covers[r.id] && r[key]?.startsWith('demo/')) {
    const path=new URL(covers[r.id]+'_20KB_square.jpg',coverRoot);
    return `<img class="gm-pic${size}" alt="${title}" src="${esc(path.href)}">`;
  }
  const initials=({Hot:'♨',Sports:'⚽',Games:'♣',Slots:'777',Casino:'♠',Fishing:'♓'})[r.name] ||
    (r.name.length<=4 ? r.name : r.name.split(' ').map(w=>w[0]).join('').slice(0,3)).toUpperCase();
  const palette=key==='selected'?'gold':key==='unselected'?'red':r.id%6;
  return `<span class="gm-pic gm-art gm-tone-${palette}${size}" role="img" aria-label="${title}">${esc(initials)}</span>`;
}
function previewImage(root,r,key) {
  const dialog=document.createElement('dialog');
  dialog.className='gm-preview';
  dialog.innerHTML=`<div class="gm-bar"><strong>${esc(r.name)} · ${imageLabels[key]}</strong><button class="gm-btn" aria-label="关闭">×</button></div><div class="gm-preview-body">${picture(r,key,true)}${r[key]?`<div>${esc(r[key])}</div>`:''}</div>`;
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>dialog.remove());
  dialog.onclick=e=>{if(e.target===dialog) dialog.close();};
  root.append(dialog);dialog.showModal();
}

const labelNames = ['Hot', 'Casino', 'Slots', 'Sports', 'Games', 'Fishing'];
// 包 ID、原始标签起始 ID、标签数。
const labelGroups = [['101',1,6],['120',14,1],['9100016',15,6],['9161001',21,6],['401',27,6]];
const labelDates = ['2023-09-27 09:56:45', '2023-09-27 10:14:27', '2023-09-27 10:15:06',
    '2023-09-27 10:16:02', '2023-10-15 13:41:57', '2023-09-27 10:16:02'];

// 旧样例按包复制了六个分类。JOKER 保留已有游戏关联的有效 ID 9。
const categoryCopies=new Map([[7,1],[8,2],[3,9],[10,4],[11,5],[12,6]]);
function demoCategories(){
  const categoryDates = ['2026-10-10 11:57:17', '2026-10-10 11:29:13', '2026-07-01 07:25:25', '2026-10-10 11:57:27',
    '2026-10-10 11:57:43', '2026-10-10 11:57:43', '2025-04-19 08:37:34', '2025-04-19 08:38:01',
    '2024-05-09 15:37:58', '2025-04-19 08:39:02', '2025-04-19 08:39:31', '2024-05-09 15:38:14',
    '2026-10-10 19:28:55', '2026-10-10 19:29:02'];
  const categories = ['JILI', 'PG', 'JOKER', 'JDB', 'MG', 'HB', 'JILI', 'PG', 'JOKER', 'JDB', 'MG', 'HB', 'ICG', 'YGG']
    .map((name, i) => ({
      id: i + 1, name, size: 2, enabled: ![2, 12, 13].includes(i),
      sort: [7, 5, 4, 6, 4, 3, 6, 5, 4, 3, 2, 1, 2, 1][i],
      created: i < 12 ? labelDates[[1, 2, 4, 3, 4, 3][i % 6]] : '2026-10-10 11:52:02', updated: categoryDates[i]
    }));
  for(const row of categories){
    for(const key of ['selected','unselected','lobby','small','medium','large']){
      row[key]=`demo/category/${row.id}/${key}.png`;
    }
  }
  return categories;
}

// 仅合并未改动的演示副本。自定义分类保留各自的 ID 和资源。
function migrateCategories(){
  if(!db.categories.some(row=>'pkg' in row))return false;
  const examples=demoCategories();
  const original=id=>{
    const row=byId(db.categories,id);
    return row && 'pkg' in row && Object.entries(byId(examples,id)).every(([key,value])=>row[key]===value);
  };
  const redirects=new Map([...categoryCopies].filter(([from,to])=>original(from)&&original(to)));
  db.categories=db.categories.filter(row=>!redirects.has(row.id));
  for(const category of db.categories)delete category.pkg;
  for(const link of db.categoryLinks){
    link.categoryId=redirects.get(Number(link.categoryId))??link.categoryId;
  }
  return true;
}

function makeGameData() {
  // 以截图中的首屏为样例，其余页由固定序列生成。每次打开使用相同的 ID 和关联。
  const providers = [];
  function addProviders(agent, names, codes = []) {
    names.forEach((name, i) => providers.push({ id: providers.length + 1, agent, code: codes[i] ?? '', name }));
  }
  addProviders('win568', ['PP', 'PG', 'Rich88', 'WM', 'SexyGaming', 'JOKER', 'MG', 'JiLiGaming', 'PlayTechLiveCasino', 'HB'],
    ['3', '35', '1026', '13', '7', '10', '29', '1020', '1025', '1031']);
  addProviders('JILI', ['JILI', 'EZUGI', 'VIVO', '7MOJO', 'SABA', '9W']);
  addProviders('JDB', ['JDB', 'INJOY', 'SPRIBE']);
  addProviders('TW', ['TW']);
  addProviders('evo', ['EVO']);
  const integrated = ['INOUT', 'EVO', 'JDB', 'HB', 'PP', 'WM', 'JOKER', 'EZUGI', 'VIVO', 'ESPORTS',
    'INJOY', 'TW', '7MOJO', 'Rich88', 'CQ9', 'FC', 'KA', 'BNG', 'AG'];
  addProviders('huidu', integrated, integrated);
  const legacy = ['JILI', 'MG', 'PG', 'PlayTech', 'Sexy', 'SAGAMING', 'WM Live', 'BigGaming',
    '9Wicket', 'SABA', 'BNG-asia', 'Spribe', 'ICG', 'YGG'];
  addProviders('huidu', legacy, legacy.map((name, i) => i < 4 ? '' : i === 4 ? '1' : name));
  addProviders('huidu', ['SP', 'RT'], ['SP', 'RT']);

  const definitions = ['Arcade', 'Card', 'casino', 'Casino Live', 'Crash', 'Fishing', 'Gamble Game',
    'Instant Win', 'Live Grand', 'Lobby', 'Lottery Game', 'marbles', 'Mines', 'Poker', 'POP Jackpot Slots',
    'POP Slots', 'POP Virtual Sports', 'Progressive Slot Machines', 'Roulette', 'Slots',
    'Sports', 'Table Games', 'Virtual Sports', 'Video Poker', 'Other'].map((name, i) => ({ id: i + 1, name }));

  const labels = [];
  const labelTimes = ['15:36:47', '15:36:52', '15:37:00', '15:37:08', '15:37:16', '15:37:18'];
  for (const [pkg, start, count] of labelGroups) {
    labelNames.slice(0, count).forEach((name, i) => {
      let updated = '2024-05-09 ' + labelTimes[i];
      if (pkg === '9100016') updated = '2026-11-30 ' + ['12:39:47', '12:40:00', '12:40:14', '12:40:43', '12:41:36', '12:42:12'][i];
      if (pkg === '9161001') updated = '2026-10-09 ' + ['14:44:35', '14:44:51', '14:45:05', '14:45:25', '14:45:44', '14:46:00'][i];
      labels.push({ id: start + i, pkg, name, sort: 100 - 10 * i, size: 1, enabled: true, created: labelDates[i], updated });
    });
  }
  const categories = demoCategories().filter(row=>!categoryCopies.has(row.id));

  const labelSamples = [
    [202602, 'Chicken Ice', 66, '17:03'], [202601, 'Pengu Sport', 67, '16:57'],
    [202599, 'Dragon Tiger 2', 72, '16:53'], [202598, 'Squid Gamebler', 84, '16:24'],
    [201302, 'Mines', 60, '13:41'], [202603, 'Limbo', 62, '13:40'],
    [202440, 'Mad Hit Gold', 64, '13:39'], [201227, 'Sicbo', 68, '13:32'],
    [202600, 'Auto Lightning Roulette', 69, '13:30'], [200147, 'Money Pot', 70, '13:29'],
    [200004, 'Jackpot Fishing', 73, '13:25'], [200006, 'Mega Fishing', 76, '13:22'],
    [201606, 'Ice Fishing', 77, '13:22'], [200224, 'Fortune Coins 2', 79, '13:20'],
    [200194, 'Fortune Coins', 80, '13:20'], [200205, 'Super Ace II', 82, '13:17'],
    [200230, 'Chicken Dash 10000', 83, '13:15'], [13, 'Crazy Time', 86, '13:13'],
    [200210, 'Crazy777 2', 74, '13:10'], [200244, 'Fortune Garuda 500', 91, '13:08']
  ];
  const categorySamples = [
    [201196, 'Pool Shark', 49, '17:34:54'], [201197, 'Pucker Up Prince', 49, '17:34:36'],
    [201198, 'Queen of Queens II', 49, '17:30:58'], [200655, 'The Twisted Circus', 137, '15:13:53'],
    [202585, 'MX Mania', 127, '13:40:41'], [202586, 'Daruma Impact', 126, '13:40:25'],
    [201291, 'Mystic Shaman', 125, '13:40:00'], [202587, 'Indiana Wolf', 124, '13:39:38'],
    [201290, 'Gladiator Royal', 123, '13:39:18'], [201292, 'Safari Rumble', 122, '13:38:38'],
    [201288, 'Mystic Rings', 121, '13:37:54'], [201289, 'Mummy Hunter', 120, '13:37:24'],
    [201282, 'Love And Riches: Eldorado', 119, '13:37:15'], [201283, 'Super Fruit Blast', 118, '13:36:53'],
    [201131, 'Ways Of Fortune', 117, '13:36:15'], [201157, 'Roman Empire', 116, '13:35:52'],
    [201092, 'Nine Tails', 115, '13:35:06'], [201096, 'Marvelous Furlongs', 114, '13:34:32'],
    [201093, 'Fly!', 113, '13:34:05'], [201098, 'Return To The Feature', 112, '13:33:48']
  ];
  const known = new Map();
  for (const [id, name] of labelSamples) known.set(id, [name, 'JILI', name.includes('Fishing') ? 'Fishing' : 'Slots']);
  for (const [id, name] of categorySamples) known.set(id, [name, id === 200655 ? 'MG' : 'HB']);
  ['Chicken Road 2', 'Chicken Road', 'Limbo', 'Chicken Ice', 'Pengu Sport', 'Auto Lightning Roulette',
    'Dragon Tiger 2', 'Squid Gamebler', 'MegaBlock', 'Dragon Soar', 'Shivering Strings', 'Fortune Dragon Joy',
    'Prosperity Horse', 'Raiden Shogun', 'Steampunk Plinko', 'Nuwa Deluxe', 'Galaxy Babies', 'Happy Hatchlings']
    .forEach((name, i) => known.set(202605 - i, [name,
      ['', '', 'JILI', 'INOUT', 'INOUT', 'EVO', 'INOUT', 'INOUT', 'INOUT', 'JDB'][i] ?? 'HB',
      i < 2 ? 'Crash' : i < 10 ? 'Slots' : '']));
  known.set(13, ['Crazy Time', 'EVO', 'Casino Live']);
  known.set(201227, ['Sicbo', 'EVO', 'Casino Live']);
  known.set(201302, ['Mines', 'INOUT', 'Mines']);
  known.set(200162, ['Money Coming Expand Bets', 'JILI']);
  known.set(200141, ['Fortune Gems 3', 'JILI']);

  const prefixes = 'Royal Jade Golden Lucky Magic Wild Red Emerald Blue Cosmic Diamond Silver Fire Ocean Mystic Star Candy Secret Lunar Happy'.split(' ');
  const themes = 'Palace Dragon Paradise Tiger Temple Jewels Treasure Jungle Quest Kingdom Coins Island Phoenix Empire Garden Ocean River Crown Castle Pyramid'.split(' ');
  const suffixes = ['', ' II', ' Rush', ' Deluxe', ' Gold', ' Max', ' Plus', ' Legend', ' Ultra', ' Reels'];
  const pad = n => String(n).padStart(2, '0');
  function thirdPartyId(id) {
    return [12345, 34567, 56789].map(n => ((Math.imul(id + n, 2654435761) >>> 0).toString(16)).padStart(8, '0')).join('');
  }
  const gameCreationTimes = ['22:35:00', '22:35:00', '17:20:22', '17:02:31', '16:56:26',
    '16:47:58', '16:36:40', '15:27:39', '13:16:28', '16:07:11'];
  const gameUpdateTimes = ['2026-11-26 13:39:26', '2026-11-06 17:49:22', '2026-10-23 17:20:22', '2026-10-23 17:33:47',
    '2026-10-23 17:03:10', '2026-10-23 17:03:18', '2026-10-23 17:03:17', '2026-11-26 15:14:41',
    '2026-10-23 17:03:40', '2026-10-23 17:04:06'];
  const games = Array.from({ length: 3669 }, (_, i) => {
    const id = i === 3668 ? 13 : 202605 - i;
    const [name, provider, genre = 'Slots'] = known.get(id) || [
      prefixes[i % 20] + ' ' + themes[Math.floor(i / 20) % 20] + suffixes[Math.floor(i / 400)],
      ['JILI', 'PG', 'JDB', 'MG', 'HB', 'JOKER', 'PP', 'INOUT', 'EVO'][i % 9],
      definitions[i % definitions.length].name
    ];
    const pkg = known.has(id) ? '101' : i % 37 === 0 ? '120' : ['101', '101', '101', '199', '101', '401', '9100016', '9161001'][i % 8];
    const thirdId = thirdPartyId(id);
    const created = i < 10 ? (i < 2 ? '2025-07-09 ' : i < 9 ? '2026-10-23 ' : '2026-10-12 ') + gameCreationTimes[i]
      : i < 21 ? '2026-10-10 21:17:59' : '2025-06-' + pad(28 - i % 28) + ' 12:00:00';
    return {
      id, pkg, name, enabled: known.has(id) || i % 31 !== 0, sort: 0, agent: id === 13 ? 'evo' : 'huidu',
      provider, genre, params: JSON.stringify({ gameId: thirdId }), thirdId, gameCategory: '',
      valid: id !== 202603 && (known.has(id) || i % 17 !== 0), arb: !known.has(id) && i % 73 === 0,
      maintStart: id === 201227 ? '2026-12-03 00:00:00' : '', maintEnd: id === 201227 ? '2027-11-02 00:00:00' : '',
      created, updated: id === 201227 ? '2026-12-04 13:02:15' : gameUpdateTimes[i] || created
    };
  });

  const labelLinks = labelSamples.map(([gameId, , sort, time], i) => {
    const created = '2026-10-23 ' + time + ':00';
    return {
      id: 1242 - i - Number(i >= 4), pkg: '101', labelId: 1, gameId, size: 1, badge: '无', sort, created,
      updated: ({ 202603: '2026-10-23 17:21:00', 201227: '2026-10-23 16:41:00', 202600: '2026-10-23 16:54:00', 200210: '2026-11-10 11:35:09' })[gameId] || created
    };
  });
  const categoryLinks = categorySamples.map(([gameId, , sort, time], i) => {
    const created = '2026-10-12 ' + time;
    return { id: 2705 - i, pkg: '101', categoryId: gameId === 200655 ? 5 : 6, gameId, badge: 'new', sort, created, updated: created };
  });
  const linkedGames = new Set(categoryLinks.map(r => r.gameId));
  for (const [i, game] of games.entries()) {
    const { id: gameId, pkg, provider, enabled } = game;
    if (!enabled) continue;
    if (labelLinks.length < 63 && !known.has(gameId)) {
      const label = labels.find(r => r.pkg === pkg && (pkg === '120' || r.name === labelNames[i % 6]));
      if (label) {
        const created = '2026-09-' + pad(28 - i % 28) + ' 10:00:00';
        labelLinks.push({ id: 1241 - labelLinks.length, pkg, labelId: label.id, gameId, size: 1, badge: i % 3 ? '无' : 'hot', sort: i, created, updated: created });
      }
    }
    if (categoryLinks.length < 809 && !linkedGames.has(gameId) && (i >= 10 && i < 18 || !known.has(gameId))) {
      // 保留旧演示关联的包和游戏顺序，JOKER 原来只在 199 包展示。
      if(pkg!=='199' && (pkg!=='101'||provider==='JOKER'))continue;
      const category = categories.find(r => r.enabled && r.name === provider);
      if (category) {
        const created = i < 18 ? '2026-10-11 11:00:00' : '2026-09-' + pad(28 - i % 28) + ' 09:00:00';
        categoryLinks.push({ id: 2705 - categoryLinks.length, pkg, categoryId: category.id, gameId,
          badge: i % 2 ? 'new' : 'hot', sort: 1 + i % 100, created, updated: created });
      }
    }
    if (categoryLinks.length === 809 && labelLinks.length === 63) break;
  }
  // 原型图片字段使用演示路径，不请求远程资源。
  for(const [name,rows,keys] of [
    ['label',labels,['selected','unselected']],
    ['game',games,['cover','small','medium','large']]
  ]) for(const row of rows){
    for(const key of keys){
      row[key] = row.id===202596 && key!=='cover' ? '' : 'demo/'+name+'/'+row.id+'/'+key+'.png';
    }
  }
  // 仅初次生成模拟数据时，给未关联的末页样例设置跨厂商版本。保留各自的内部和三方 ID。
  for (const [id, display, agent] of [
    [198941,202605,'JILI'], [198940,202605,'JDB'],
    [198956,202603,'JILI'], [198949,202603,'JDB'], [198948,201302,'JILI']
  ]) {
    const game=byId(games,id), source=byId(games,display);
    Object.assign(game,{name:source.name,genre:source.genre,agent,provider:agent,
      providerId:providers.find(p=>p.agent===agent && p.name===agent).id});
  }
  // 额外的入口示例，与已有的游戏关联并存。
  const demo={type:'游戏入口',typeValue:30001,pkg:'101',sort:1,badge:'new',
    created:'2026-12-16 09:00:00',updated:'2026-12-16 09:00:00'};
  labelLinks.unshift({...demo,id:1244,pkg:'120',labelId:14,size:1,sort:20},{...demo,id:1243,labelId:1,size:1});
  categoryLinks.unshift({...demo,id:2706,categoryId:1});
  return { providers, definitions, labels, categories, games, labelLinks, categoryLinks };
}

// 本地模拟游戏记录。流水号和局号始终使用字符串，避免长整数精度丢失。
const roundColumns = [
  ['id', 'ID'], ['userId', '用户ID'], ['serial', '流水号'], ['roundNo', '局号'],
  ['gameId', '游戏ID'], ['gameName', '游戏名称'], ['gameType', '游戏类型'], ['vendor', '游戏厂商'],
  ['bet', '打码'], ['win', '开奖'], ['validBet', '有效打码'], ['cancelled', '取消投注'],
  ['rollback', '彩金回滚'], ['refund', '投注退还'], ['rtp', 'rtp'], ['status', '状态'],
  ['before', '余额(变动前)'], ['after', '余额(变动后)'], ['gameTime', '游戏时间'],
  ['thirdUserId', '三方用户ID'], ['thirdType', '三方游戏类型'], ['thirdCategory', '三方游戏大类ID'],
  ['thirdId', '三方游戏ID'], ['created', '创建时间'], ['updated', '更新时间']
];

const roundCache = new Map();
function getRounds(db, history = false) {
  if (roundCache.has(history)) return roundCache.get(history);
  const games = db.games;
  const first = games.find(g => g.id === 200162) || games[0];
  const second = games.find(g => g.id === 200141) || games[1] || first;
  const start = Date.UTC(2026, 11, history ? 8 : 15, 15, 30, 21);
  let balance;
  const rows = Array.from({ length: history ? 1320 : 43779 }, (_, i) => {
    const group = Math.floor(i / 16);
    const game = group === 0 ? first : group === 1 ? second : games[group * 37 % games.length];
    const id = (history ? 4400000 : 4521482) - i;
    const userId = String(99000001 + group % 350);
    const time = new Date(start - i * 3000).toISOString().slice(0, 19);
    const created = time.replace('T', ' ');
    const status = i < 32 ? '已结算' : i % 41 === 0 ? '已取消' : i % 19 === 0 ? '未结算' : '已结算';
    const cancelled = status === '已取消';
    const win = status === '已结算' && i >= 32 && i % 6 === 0 ? 1 : 0;
    if (i % 16 === 0) balance = group < 2 ? 0.10 : 10 + (group % 5) * 2;
    const after = balance;
    balance += (cancelled ? 0 : 0.50) - win;
    return {
      id, userId, serial: time.replace(/\D/g, '') + String(id).slice(-5), roundNo: '88700000000' + id,
      gameId: game.id, gameName: i % 47 === 46 ? '' : game.name, gameType: i < 32 ? '' : game.genre,
      vendor: game.agent.toUpperCase(), bet: '0.50', win: win.toFixed(2), validBet: status === '已结算' ? '0.50' : '0.00',
      cancelled: cancelled ? '0.50' : '0.00', rollback: '0.00', refund: '0.00', rtp: '', status,
      before: balance.toFixed(2), after: after.toFixed(2), gameTime: created,
      thirdUserId: 'demo' + userId, thirdType: '', thirdCategory: '', thirdId: game.thirdId,
      created, updated: created
    };
  });
  roundCache.set(history, rows);
  return rows;
}

function filterRounds(rows, q) {
  const bound = (raw, end) => {
    if (!raw) return '';
    const value = raw.length === 10 ? raw + (end ? 'T23:59:59' : 'T00:00:00') : raw.length === 16 ? raw + ':00' : raw;
    if (!Number.isFinite(Date.parse(value + 'Z'))) throw new Error('请输入有效的创建时间');
    return value.replace('T', ' ');
  };
  const from = bound(q.from, false), to = bound(q.to, true);
  if (from && to) {
    if (from > to) throw new Error('开始时间不能晚于结束时间');
    if (Date.parse(to.replace(' ', 'T') + 'Z') - Date.parse(from.replace(' ', 'T') + 'Z') > 3 * 86400000) {
      throw new Error('创建时间查询跨度不能超过 3 天');
    }
  }
  const exact = ['userId', 'serial', 'roundNo', 'vendor', 'status'].filter(key => q[key]);
  const keyword = (q.game || '').trim().toLowerCase();
  const game = keyword && pickedGame(q.game.trim());
  return rows.filter(row =>
    exact.every(key => row[key] === q[key].trim()) &&
    (!from || row.created >= from) && (!to || row.created <= to) &&
    (!q.empty || (q.empty === '是') === !row.gameName) &&
    (!keyword || (game ? row.gameId === game.id : String(row.gameId) === keyword || row.gameName.toLowerCase().includes(keyword)))
  );
}

// 维护记录保存操作时的快照。单独关闭某个游戏也算游戏级设置，优先于代理商。
function maintenanceLog(db) {
  return db.maintenance ??= [{
    id: 37, gameId: 201227, content: 'Sicbo(201227/huidu)', operator: 'robin',
    created: '2026-12-04 13:02:15', start: '2026-12-03 00:00:00', end: '2027-11-02 00:00:00'
  }];
}
function syncGameMaintenance(db, game) {
  const rows = maintenanceLog(db);
  const rule = rows.find(row => row.gameId === game.id)
    || rows.find(row => row.gameId == null && row.agent === game.agent);
  game.maintStart = rule?.start || '';
  game.maintEnd = rule?.end || '';
}

function isGameMaintained(game) {
  if (!game.maintStart || !game.maintEnd) return false;
  const now = stamp();
  return game.maintStart <= now && now < game.maintEnd;
}

// 编辑单个游戏和批量维护共用一份历史，关闭时保留优先级。
function setGameMaintenance(db, game, start, end, agent = '') {
  const rows = maintenanceLog(db);
  const batch = rows.find(row => row.gameId == null && row.agent === agent);
  const created = stamp();
  rows.unshift({
    id: (rows[0]?.id || 0) + 1, gameId: game?.id, agent: game ? '' : agent,
    content: game ? `${game.name}(${game.id}/${game.agent})` : agent,
    oldStart: game ? game.maintStart : batch?.start,
    oldEnd: game ? game.maintEnd : batch?.end,
    start: start || '', end: end || '', operator: 'admin', created
  });
  const targets = game ? [game] : db.games.filter(row => row.agent === agent);
  for (const item of targets) {
    const {maintStart, maintEnd} = item;
    syncGameMaintenance(db, item);
    if (item.maintStart !== maintStart || item.maintEnd !== maintEnd) {
      item.updated = created;
      if (item.status === '维护中') item.status = '有效';
    }
  }
}

function renderMaintenance(root, db) {
  const rows = maintenanceLog(db);
  const agents = [...new Set([...db.games, ...db.providers].map(row => row.agent).filter(Boolean))];
  root.innerHTML = `
    <form class="gm-card gm-maint" autocomplete="off" novalidate>
      <div class="gm-bar"><strong>游戏维护</strong></div>
      <div class="gm-maint-fields">
        <label for="gm-maint-game">游戏</label>
        <div>${gamePicker('game', '')}<div class="gm-maint-hint">优先级：游戏 &gt; 代理商</div></div>
        <label for="gm-maint-agent">代理商</label>
        <select id="gm-maint-agent" name="agent"><option value="">请选择代理商</option>
          ${agents.map(agent => `<option value="${esc(agent)}">${esc(agent)}</option>`).join('')}
        </select>
        <span id="gm-maint-state"><em>*</em> 维护状态</span>
        <div class="gm-maint-options" role="radiogroup" aria-labelledby="gm-maint-state">
          <label><input type="radio" name="status" value="on" required>开</label>
          <label><input type="radio" name="status" value="off" checked>关</label>
        </div>
        <label for="gm-maint-start">维护时间</label>
        <div class="gm-maint-dates">
          <input type="datetime-local" step="1" name="start" id="gm-maint-start" aria-label="维护开始时间" disabled>
          <span>至</span>
          <input type="datetime-local" step="1" name="end" aria-label="维护结束时间" disabled>
        </div>
      </div>
      <div class="gm-maint-actions">
        <span role="alert"></span>
        <button type="reset" class="gm-btn">重置</button>
        <button type="submit" class="gm-btn primary">提交</button>
      </div>
    </form>
    <section class="gm-card gm-maint-log" aria-label="维护记录">
      <div class="gm-scroll">
        <table class="gm-table">
          <thead><tr>${['ID','类型','内容','旧值','新值','操作人','创建时间','状态'].map(label => `<th>${label}</th>`).join('')}</tr></thead>
          <tbody></tbody>
        </table>
      </div>
    </section>`;

  const form = root.querySelector('form');
  const {game, agent, start, end, status} = form.elements;
  const error = form.querySelector('[role=alert]');
  game.id ||= 'gm-maint-game';
  form.querySelector('label').htmlFor = game.id;
  wirePickers(root);

  const period = (from, to) => from ? `维护开始时间 ${esc(from)}<br>维护结束时间 ${esc(to)}` : '—';
  function drawHistory() {
    root.querySelector('tbody').innerHTML = rows.map(row => `<tr>
      <td>${row.id}</td><td>${row.gameId != null ? '游戏' : '代理商'}</td><td>${esc(row.content)}</td>
      <td>${period(row.oldStart, row.oldEnd)}</td><td>${period(row.start, row.end)}</td>
      <td>${esc(row.operator)}</td><td>${esc(row.created)}</td>
      <td><span class="gm-maint-badge ${row.start ? '' : 'off'}">${row.start ? '开启' : '关闭'}</span></td>
    </tr>`).join('');
  }
  drawHistory();

  let scope = '';
  function selectScope() {
    const selected = pickedGame(game.value);
    const key = selected ? 'game-' + selected.id : 'agent-' + agent.value;
    if (scope === key) return;
    scope = key;
    const batch = rows.find(row => row.gameId == null && row.agent === agent.value);
    start.value = (selected ? selected.maintStart : batch?.start) || '';
    end.value = (selected ? selected.maintEnd : batch?.end) || '';
    status.value = start.value ? 'on' : 'off';
    start.disabled = end.disabled = status.value === 'off';
  }
  function onChange(event) {
    error.textContent = '';
    if (event.target === game || event.target === agent) selectScope();
    if (event.target.name === 'status') start.disabled = end.disabled = status.value === 'off';
  }
  form.addEventListener('input', onChange);
  form.addEventListener('change', onChange);
  form.onreset = () => {
    scope = '';
    error.textContent = '';
    start.disabled = end.disabled = true;
  };
  function invalid(control, message) {
    error.textContent = message;
    control.focus();
  }
  const formatDate = value => value.replace('T', ' ') + (value.length === 16 ? ':00' : '');
  form.onsubmit = event => {
    event.preventDefault();
    const selected = pickedGame(game.value);
    if (!selected && game.value.trim()) return invalid(game, '请选择列表中的游戏');
    if (!selected && !agent.value) return invalid(game, '请选择游戏或代理商');
    const enabled = status.value === 'on';
    if (enabled) {
      if (!start.value) return invalid(start, '请选择维护开始时间');
      if (!end.value) return invalid(end, '请选择维护结束时间');
      if (end.valueAsNumber <= start.valueAsNumber) return invalid(end, '维护结束时间需晚于开始时间');
    }
    setGameMaintenance(db, selected, enabled ? formatDate(start.value) : '',
      enabled ? formatDate(end.value) : '', agent.value);
    save();
    form.reset();
    drawHistory();
    root.querySelector('.gm-maint-log .gm-scroll').scrollTop = 0;
    notify(root, '维护设置已保存');
  };
}

const times = [['created','创建时间'],['updated','更新时间']];
const images = [['small','小图'],['medium','中图'],['large','大图']];
const icons = [['selected','选中图片'],['unselected','未选中图片']];
const statusCol = ['status','状态'], sortCol = ['sort','排序'], badgeCol = ['badge','角标类型'];
const idCol=['id','ID'], pkgCol=['pkg','包ID'], sizeCol=['size','大小'];
const gameStatuses=['无效','有效','维护中','内测'];
const targetCols=[['type','关联类型'],['typeValue','类型值'],['targetName','游戏名称']];
const schemas = {
  providers: {title:'厂商定义', columns:[idCol,['agent','代理商'],['code','厂商ID'],['name','厂商名称']]},
  definitions: {title:'游戏分类定义',columns:[idCol,['name','分类']]},
  labels: {title:'游戏标签管理', columns:[idCol,pkgCol,['name','标签'],...icons,statusCol,sortCol,...times]},
  categories: {title:'游戏分类管理',columns:[idCol,['name','标签'],...icons,['lobby','大厅图片'],sizeCol,
    ...images,statusCol,sortCol,...times]},
  labelLinks: {title:'游戏标签关联表配置',export:true,columns:[idCol,pkgCol,['labelId','标签ID'],['label','标签名'],
    ...targetCols,sizeCol,badgeCol,sortCol,...times]},
  categoryLinks: {title:'游戏分类关联表配置',columns:[idCol,pkgCol,['categoryId','分类ID'],['category','分类名称'],
    ...targetCols,badgeCol,sortCol,...times]},
  games: {title:'游戏列表',export:true,columns:[['id','游戏ID'],pkgCol,['name','游戏名称'],['cover','图片'],statusCol,sortCol,
    ['agent','代理商'],['params','厂商参数'],['vendor','厂商'],['genre','分类'],['thirdId','三方游戏ID'],['gameCategory','Game category'],
    ['validText','有效打码开关'],['arbText','套利游戏'],['maintStart','维护开始时间'],['maintEnd','维护结束时间'],
    ['label','标签名'],['category','分类名称'],...images,...times]},
  rounds: {title:'游戏记录',export:true,columns:roundColumns}
};
// 关联表仅保存 ID，名称和归属在列表打开时按当前配置解析。
function projectedRows(kind,history) {
  if(kind==='rounds') return getRounds(db,history);
  if(kind==='labels' || kind==='categories') return db[kind].map(r=>({...r,status:r.enabled?'有效':'无效'}));
  if(isPlacement(kind)) {
    const targets=new Map(linkTypes.map(type=>[type,new Map(targetRows(type).map(r=>[r.id,r.name]))]));
    return db[kind].map(link=>({
      ...link,targetName:targets.get(link.type)?.get(link.typeValue),
      ...(kind==='labelLinks'?{label:byId(db.labels,link.labelId)?.name}:{category:byId(db.categories,link.categoryId)?.name})
    }));
  }
  if(kind!=='games') return db[kind];
  // 游戏直连取自身，入口关联按厂商映射反查，分别使用各自的 ID。
  const gamesByEntry=new Map(), gameAgents=new Map(db.games.map(g=>[g.id,g.agent]));
  for(const m of db.providerRouting.mappings) {
    if(gameAgents.get(m.gameId)!==m.agent) continue;
    if(!gamesByEntry.has(m.entryId))gamesByEntry.set(m.entryId,[]);
    gamesByEntry.get(m.entryId).push(m.gameId);
  }
  function linked(links,items,key) {
    const map=new Map();
    for(const r of links) {
      const name=byId(items,r[key])?.name;
      if(!name)continue;
      const ids=r.type==='游戏'?[r.typeValue]:(gamesByEntry.get(r.typeValue)||[]);
      for(const id of ids){
        if(!map.has(id))map.set(id,new Set());
        map.get(id).add(name);
      }
    }
    return id=>[...(map.get(id)||[])].join('、');
  }
  const labels=linked(db.labelLinks,db.labels,'labelId'), categories=linked(db.categoryLinks,db.categories,'categoryId');
  return db.games.map(g=>({...g,status:gameStatus(g),vendor:g.provider?g.agent.toUpperCase()+'//'+g.provider:'',
    label:labels(g.id),category:categories(g.id),validText:g.valid?'开':'关',arbText:g.arb?'是':'否'}));
}
function queryRows(kind,rows,q) {
  if(kind==='rounds') return filterRounds(rows,q);
  const game=q.game && pickedGame(q.game);
  const target=lower(q.typeValue);
  return rows.filter(row=>{
    if(q.game && (game ? row.id!==game.id : !lower(row.name).includes(lower(q.game)) && !String(row.id).includes(q.game)))return false;
    if(target && (/^\d+$/.test(target)?String(row.typeValue)!==target:!lower(row.targetName).includes(target)))return false;
    return Object.entries(q).every(([key,value])=>{
      if(!value || key==='game' || key==='typeValue') return true;
      if(kind==='categoryLinks'&&key==='pkg')return matchesPackage(row.pkg,value);
      if(key==='prefix') return row.type==='游戏'&&lower(row.targetName).startsWith(lower(value));
      if(key==='name' || key==='code') return lower(row[key]).includes(lower(value));
      return String(row[key])===value;
    });
  });
}
function searchFields(kind,rows,q) {
  const select=(key,label,options)=>`<label class="gm-field">${label}<select name="${key}">${optionHtml(options,q[key])}</select></label>`;
  const input=(name,label)=>`<label class="gm-field">${label}<input type="search" name="${name}" value="${esc(q[name])}" placeholder="请输入${label}"></label>`;
  const game=()=>`<label class="gm-field gm-wide">游戏${gamePicker('game',q.game||'')}</label>`;
  const placement=()=>select('type','关联类型',linkTypes)+
    `<label class="gm-field gm-wide">类型值<input type="search" name="typeValue" placeholder="游戏ID / 入口ID / 名称" value="${esc(q.typeValue)}"></label>`;
  const options=key=>unique(rows.map(r=>r[key]));
  switch(kind) {
    case 'providers': return select('agent','代理商',options('agent'))+input('code','厂商ID')+input('name','厂商名称');
    case 'definitions': return input('name','分类');
    case 'labelLinks': return placement()+select('label','标签',unique(db.labels.map(r=>r.name)))+select('pkg','包ID',packages());
    case 'categoryLinks': return placement()+select('prefix','游戏名前缀',prefixes())+select('category','分类',unique(db.categories.map(r=>r.name)))+select('pkg','包ID',packages());
    case 'games': return game()+select('agent','游戏厂商',unique([...db.providers,...db.games].map(g=>g.agent)))+
      select('genre','分类',unique(db.definitions.map(r=>r.name)))+select('status','状态',gameStatuses);
    case 'rounds': return input('userId','用户ID')+input('serial','流水号')+input('roundNo','局号')+select('vendor','游戏厂商',options('vendor'))+
      game()+select('status','状态',['已结算','未结算','已取消'])+
      `<div class="gm-field gm-dates"><span>创建时间（仅支持查询跨度 3 天的数据）</span><div class="gm-line">
        <input name="from" type="datetime-local" step="1" aria-label="创建开始时间" value="${esc(q.from)}">至<input name="to" type="datetime-local" step="1" aria-label="创建结束时间" value="${esc(q.to)}"></div></div>
        <div class="gm-field gm-empty-filter"><span>查询游戏名称为空的记录</span>${radios('empty',['是','否'],q.empty)}</div>`;
    default: return '';
  }
}
function exportCsv(title,columns,rows) {
  const csvCell=v=>{
    let s=String(v??'');
    if(/^\s*[=+@\-\t\r]/.test(s)) s="'"+s;
    return '"'+s.replaceAll('"','""')+'"';
  };
  const parts=['\ufeff',columns.map(([,title])=>csvCell(title)).join(',')+'\r\n'];
  for(const row of rows) {
    parts.push(columns.map(([key])=>csvCell(key==='pkg'?packageText(row[key]):row[key])).join(',')+'\r\n');
  }
  const url=URL.createObjectURL(new Blob(parts,{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');
  a.href=url;a.download=title+'.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}

// 游戏列表新增与编辑。厂商参数与三方游戏ID分别回填，不自动互相覆盖。
function gameProviderOptions(agent) {
  return db.providers.filter(item => !agent || item.agent === agent).map(item => [
    item.id, [!agent && item.agent, item.code, item.name !== item.code && item.name].filter(Boolean).join(' / ')
  ]);
}
function gameParamLine(key = '', value = '') {
  return `<div class="gm-param-line">
    <input aria-label="参数 Key" data-key value="${esc(key)}">
    <input aria-label="参数 Value" data-value value="${esc(value)}">
    <button type="button" class="gm-btn" data-param-remove>移除</button>
  </div>`;
}
function gameFields(row) {
  const agent = row.agent || '';
  const providerId = row.providerId || db.providers.find(p => p.agent === agent && p.name && p.name === row.provider)?.id || '';
  const params = Object.entries(JSON.parse(row.params || '{}'));
  const datetime = (key, label) => field(key, label, `<div class="gm-game-time">
    <input type="datetime-local" id="gm-${key}" name="${key}" step="1" value="${esc((row[key] || '').replace(' ', 'T'))}">
    <span>维护状态下必填</span>
  </div>`);
  return [
    textField('pkg', '包ID', row.pkg),
    textField('name', '游戏名称', row.name),
    textField('cover', '图片', row.cover),
    radioField('status', '状态', ['无效', '有效', '维护中', '内测'], row.id ? gameStatus(row) : '有效'),
    radioField('coverSize', '图片大小', ['小图', '大图'], row.coverSize || '小图'),
    field('sort', '排序', `<div class="gm-game-step">
      <button type="button" class="gm-btn" data-step="-1" aria-label="减少排序">−</button>
      <input type="number" name="sort" id="gm-sort" step="1" value="${esc(row.sort ?? 0)}">
      <button type="button" class="gm-btn" data-step="1" aria-label="增加排序">＋</button>
    </div>`),
    selectField('agent', '游戏厂商', [...new Set(db.providers.map(p => p.agent))], agent),
    field('params', '厂商参数', `<div class="gm-game-params" id="gm-params">
      <div class="gm-param-line gm-param-head"><span>Key</span><span>Value</span></div>
      <div data-param-list>${params.length ? params.map(([k, v]) => gameParamLine(k, v)).join('') : gameParamLine()}</div>
      <button class="gm-btn" type="button" data-param-new>＋ 新增</button>
    </div>`),
    textField('lobby', '大厅图片', row.lobby),
    radioField('lobbySize', '大厅图片大小', ['小图', '中图', '大图'], row.lobbySize || '小图'),
    radioField('valid', '有效打码开关', ['开', '关'], row.valid ? '开' : '关'),
    textField('small', '小图', row.small),
    textField('medium', '中图', row.medium),
    textField('large', '大图', row.large),
    textField('thirdId', '三方游戏ID', row.thirdId),
    selectField('providerId', 'Provider ID', gameProviderOptions(agent), providerId),
    selectField('genre', '分类', db.definitions.map(d => d.name), row.genre),
    selectField('arb', '套利游戏', ['否', '是'], row.arb ? '是' : '否'),
    '<div class="gm-game-heading">维护状态参数</div>',
    datetime('maintStart', '维护开始时间'),
    datetime('maintEnd', '维护结束时间')
  ].join('');
}

function wireGameFields(form) {
  const {agent, providerId, sort, status, maintStart, maintEnd} = form.elements;
  form.querySelectorAll('[data-step]').forEach(btn => {
    btn.onclick = () => sort.stepUp(Number(btn.dataset.step));
  });
  const list = form.querySelector('[data-param-list]');
  form.querySelector('[data-param-new]').onclick = () => {
    list.insertAdjacentHTML('beforeend', gameParamLine());
    list.lastElementChild.querySelector('[data-key]').focus();
  };
  list.onclick = e => {
    if (e.target.closest('[data-param-remove]')) e.target.closest('.gm-param-line').remove();
  };
  const updateProvider = () => {
    providerId.innerHTML = optionHtml(gameProviderOptions(agent.value), providerId.value, '请选择 Provider ID');
  };
  agent.onchange = updateProvider;
  providerId.onchange = () => {
    const provider = db.providers.find(p => p.id === Number(providerId.value));
    if (provider && !agent.value) {
      agent.value = provider.agent;
      updateProvider();
    }
  };
  const checkDates = () => {
    maintStart.required = maintEnd.required = status.value === '维护中';
  };
  form.querySelectorAll('input[name=status]').forEach(input => input.onchange = checkDates);
  checkDates();
}

function readGameFields(form, row) {
  const fields = form.elements;
  const value = key => fields.namedItem(key).value.trim();
  const error = (input, message) => { input.focus(); throw new Error(message); };
  const params = Object.create(null);
  for (const line of form.querySelectorAll('[data-param-list] .gm-param-line')) {
    const keyInput = line.querySelector('[data-key]');
    const key = keyInput.value.trim(), param = line.querySelector('[data-value]').value;
    if (!key && !param) continue;
    if (!key) error(keyInput, '请填写厂商参数的 Key');
    if (Object.hasOwn(params, key)) error(keyInput, '厂商参数的 Key 不能重复');
    params[key] = param;
  }
  const status = value('status'), active = status === '维护中';
  const dateTime = key => {
    const text = value(key).replace('T', ' ');
    return text.length === 16 ? text + ':00' : text;
  };
  const start = dateTime('maintStart'), end = dateTime('maintEnd');
  if (active && !start) error(fields.maintStart, '请填写维护开始时间');
  if (active && !end) error(fields.maintEnd, '请填写维护结束时间');
  if (start && end && start >= end) error(fields.maintEnd, '维护结束时间须晚于开始时间');
  const provider = db.providers.find(p => p.id === Number(value('providerId')));
  const game = {
    status, enabled: status !== '无效', sort: Number(value('sort')), providerId: provider?.id || '',
    provider: provider?.name || provider?.code || '', params: JSON.stringify(params),
    gameCategory: row.gameCategory ?? '', valid: value('valid') === '开', arb: value('arb') === '是',
    maintStart: start, maintEnd: end
  };
  for (const key of ['pkg','name','cover','coverSize','agent','lobby','lobbySize','small','medium','large','thirdId','genre']) {
    game[key] = value(key);
  }
  return game;
}

function field(name,label,controlHTML,required=false) {
  return `<div class="gm-row"><label for="gm-${name}">${required?'<em>*</em> ':''}${esc(label)}</label><div>${controlHTML}</div></div>`;
}
function textField(name,label,value,required=false,type='text') {
  return field(name,label,`<div class="gm-entry"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m15 5 4 4M4 20l4-1L21 6l-4-4L4 15z"/></svg><input type="${type}" id="gm-${name}" name="${name}" value="${esc(value)}" placeholder="请输入${esc(label)}" ${required?'required':''}></div>`,required);
}
function selectField(name,label,options,value,required=false) {
  return field(name,label,`<select id="gm-${name}" name="${name}" ${required?'required':''}>${optionHtml(options,value,'请选择'+label)}</select>`,required);
}
function radios(name,options,value,required=false) {
  return `<div class="gm-radios">${options.map((item,i)=>`<label><input type="radio" id="gm-${name}${i?'-'+i:''}" name="${name}" value="${esc(item)}" ${item===value?'checked':''} ${required?'required':''}>${esc(item)}</label>`).join('')}</div>`;
}
function radioField(name,label,options,value,required=false) {
  return field(name,label,radios(name,options,value,required),required);
}
// 与活动编辑共用卡片、字段间距及分组配色。弹层使用原生 dialog 管理焦点。
function gameCard(title,fields,tone=''){
  return `<section class="ac-card gm-group ${tone}"><h3>${title}</h3><div class="ac-grid">${fields}</div></section>`;
}
function gameDrawer(root,{title,meta='',extra='',className='',content,onClose}){
  const drawer=document.createElement('dialog');
  drawer.className='ac-drawer-panel gr-entry-drawer '+className;
  drawer.setAttribute('aria-labelledby','gr-entry-title');
  drawer.innerHTML=`<header class="gm-bar ac-top">
      <div class="gm-line"><h2 id="gr-entry-title" tabindex="-1" autofocus>${esc(title)}</h2>
        ${meta?`<span class="gr-entry-meta">${esc(meta)}</span>`:''}
      </div>
      <div class="gm-line">${extra}<button type="button" class="gm-btn" data-close data-back>关闭</button></div>
    </header>${content}`;
  root.append(drawer);
  const dismiss=()=>{
    drawer.close();
    drawer.remove();
  };
  const close=()=>{dismiss();onClose();};
  drawer.querySelectorAll('[data-close],[data-cancel]').forEach(btn=>btn.onclick=close);
  drawer.oncancel=event=>{event.preventDefault();close();};
  // 从表单内向外拖选文字不应关闭抽屉。
  const onBackdrop=e=>e.target===drawer&&e.clientX<drawer.getBoundingClientRect().left;
  let outside=false;
  drawer.onpointerdown=e=>{outside=onBackdrop(e);};
  drawer.onclick=e=>{if(outside&&onBackdrop(e))close();};
  drawer.showModal();
  return {drawer,dismiss};
}



const labelOptions=pkg=>db.labels.filter(r=>!pkg||r.pkg===pkg).map(r=>[r.id,r.pkg+'/'+r.name]);
function editorFields(kind,r,view) {
  const sort=()=>textField('sort','排序',r.sort,true,'number');
  const size=()=>textField('size','大小',r.size,true,'number');
  const iconInputs=()=>icons.map(([key,label])=>textField(key,label,r[key],true)).join('');
  const display=()=>radioField('enabled','是否展示',['有效','无效'],r.enabled===false?'无效':'有效');
  switch(kind) {
    case 'providers':return textField('agent','代理商',r.agent,true)+textField('code','厂商ID',r.code,true)+textField('name','厂商名称',r.name);
    case 'definitions':return textField('name','分类',r.name);
    case 'labels': return selectField('pkg','包ID',packages(),r.pkg,true)+textField('name','标签',r.name,true)+iconInputs()+display()+sort();
    case 'categories':return textField('name','标签',r.name,true)+iconInputs()+
      textField('lobby','大厅图片',r.lobby,true)+size()+images.map(([key,label])=>textField(key,label,r[key])).join('')+display()+sort();
    case 'labelLinks':
    case 'categoryLinks':{
      const label=kind==='labelLinks';
      const group=label?selectField('labelId','标签ID',labelOptions(r.pkg),r.labelId,true):
        selectField('categoryId','分类',db.categories.map(c=>[c.id,`${c.name} (${c.id})`]),r.categoryId,true);
      const scope=view?textField('pkg','包ID',packageText(r.pkg),true):
        field('pkg','包ID',`<input type="hidden" name="pkg" value="${esc(r.pkg)}"><div data-link-packages aria-label="包ID"></div>`,true);
      return gameCard('包配置',scope+group)+
        gameCard('关联配置',targetFields(r,!label,view),'gm-purple')+
        gameCard('展示配置',(label?size():'')+sort()+
          radioField('badge','角标类型',['无','new','hot'],r.badge||'无',true),'gm-blue')+
        (r.created?gameCard('记录信息',times.map(([key,title])=>textField(key,title,r[key])).join('')):'');
    }

    case 'games':return gameFields(r);
  }
}
function editorValues(form,kind,row) {
  if(kind==='games') return readGameFields(form,row);
  const values=formValues(form);
  for(const key of ["id","after","created","updated"]) delete values[key];
  if('enabled' in values) values.enabled=values.enabled==='有效';
  if(kind==='labels'){
    if(!packages().includes(values.pkg))throw new Error('请选择包ID');
    if(row.pkg!==values.pkg && db.labelLinks.some(link=>link.labelId===row.id))
      throw new Error('此标签已有关联，请先调整关联再更换包ID');
    if(db.labels.some(label=>label.id!==row.id&&label.pkg===values.pkg&&lower(label.name)===lower(values.name)))
      throw new Error('当前包内已存在同名标签');
  }
  if(isPlacement(kind)) {
    if(!linkTypes.includes(values.type))throw new Error('请选择关联类型');
    const target=targetRows(values.type).find(r=>String(r.id)===values.typeValue);
    if(!target)throw new Error('请从下拉列表中选择'+values.type);
    if(!values.pkg)throw new Error('请选择包ID');
    if(values.type==='游戏'&&!matchesPackage(values.pkg,target.pkg))throw new Error('请选择当前包下的'+values.type);
    if(values.type==='游戏'&&values.prefix&&!lower(target.name).startsWith(lower(values.prefix)))throw new Error('名称与所选前缀不符');
    if(kind==='labelLinks'){
      if(!packages().includes(values.pkg)||values.pkg==='all'||values.pkg.includes(','))throw new Error('请选择一个包ID');
      if(byId(db.labels,values.labelId)?.pkg!==values.pkg)throw new Error('请选择当前包下的标签');
    }else if(!byId(db.categories,values.categoryId)){
      throw new Error('请选择分类');
    }
    values.typeValue=target.id;
    delete values.prefix;
  }
  for(const key of ['size','sort','labelId','categoryId']) if(key in values) values[key]=Number(values[key]);
  return values;
}
function commitRow(kind,row,values) {
  const rows=db[kind],newRow=!row.id,time=stamp();
  if(newRow) row={id:Math.max(0,...rows.map(r=>r.id))+1,created:time};
  if(kind==='games') {
    let {maintStart,maintEnd,...config}=values;
    const prevAgent=row.agent;
    const clearExisting=gameStatus(row)==='维护中' && config.status!=='维护中' &&
      maintStart===row.maintStart && maintEnd===row.maintEnd;
    if(clearExisting) maintStart=maintEnd='';
    Object.assign(row,config);
    if(maintStart!==(row.maintStart||'') || maintEnd!==(row.maintEnd||'')){
      setGameMaintenance(db,row,maintStart,maintEnd);
    } else if(newRow || prevAgent!==row.agent) syncGameMaintenance(db,row);
    // 游戏表单的显式状态与按时间生效的维护计划分开。
    row.status=config.status;
  } else {
    if(kind==='providers' && !newRow) {
      for(const g of db.games) if(g.providerId===row.id || (!g.providerId && g.agent===row.agent && g.provider && g.provider===row.name)) {
        g.agent=values.agent;g.provider=values.name||values.code;g.providerId=row.id;
        syncGameMaintenance(db,g);
      }
    }
    if(kind==='definitions' && !newRow && row.name) for(const g of db.games) if(g.genre===row.name) g.genre=values.name;
    Object.assign(row,values);
  }
  row.updated=time;
  if(newRow)rows.unshift(row);
  save();
  return row;
}
function renderEditor(root,kind,record,view,back,openEditor,seed) {
  const toastHost=root.closest('.gm')||root;
  const row=record||seed||{}, mode=view?'查看':row.id?'编辑':'新增';
  const placement=isPlacement(kind);
  const afterOptions=placement?[]:[['view','查看'],['create','继续创建'],['edit','继续编辑']]
    .filter(([v])=>v!=='create'||kind!=='labels');
  const meta=!placement&&record?textField('id',kind==='games'?'游戏ID':'ID',row.id):'';
  const fields=meta+editorFields(kind,row,view)+(!placement&&row.created&&!['definitions','providers'].includes(kind)?
    times.map(([key,label])=>textField(key,label,row[key])).join(''):'');
  const content=`<form class="gm-editor" autocomplete="off">
    <div class="gm-fields${placement?' ac-form':''}">${fields}</div>
    <footer class="gm-save${placement?' ac-footer':''}">
      <span class="gm-error" role="alert"></span>
      ${view?'<button type="button" class="gm-btn primary" data-edit>编辑</button>':
        `${afterOptions.map(([value,label])=>
          `<label><input type="checkbox" name="after" value="${value}">${label}</label>`).join('')}
          <button type="submit" class="gm-btn primary">提交</button>`}
    </footer></form>`;
  let form, dismiss;
  if(placement){
    const panel=gameDrawer(root,{
      title:mode+(kind==='labelLinks'?'游戏标签关联':'游戏分类关联'),meta:record?'ID　'+row.id:'',
      className:'gm-placement-drawer',content,onClose:()=>back(false)
    });
    form=panel.drawer.querySelector('form');
    dismiss=panel.dismiss;
  }else{
    root.innerHTML=`<section class="gm-card gm-edit">
      <header class="gm-bar"><strong>${schemas[kind].title} · ${mode}</strong><button class="gm-btn" data-back>返回列表</button></header>
      ${content}</section>`;
    root.scrollTop=0;
    form=root.querySelector('form');
    root.querySelector('[data-back]').onclick=()=>back(false);
  }

  form.querySelectorAll('[name=id],[name=created],[name=updated]').forEach(el=>el.readOnly=true);
  if(view){
    form.querySelectorAll('.gm-fields :is(input,select,button)').forEach(el=>el.disabled=true);
    form.querySelector('[data-edit]').onclick=()=>{dismiss?.();openEditor(row);};
    return;
  }
  if(kind==='games')wireGameFields(form,row);
  if(isPlacement(kind))wirePlacement(form,kind);
  if(!placement)form.onchange=e=>{
    if(e.target.name==='after' && e.target.checked) form.querySelectorAll('[name=after]').forEach(el=>el.checked=el===e.target);
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const error=form.querySelector('.gm-error');
    for(const input of form.querySelectorAll('input[type=text][required]')) {
      if(!input.value.trim()) {error.textContent=input.placeholder;input.focus();return;}
    }
    let values;
    try { values=editorValues(form,kind,row); }
    catch(err){error.textContent=err.message;return;}
    const after=form.querySelector('[name=after]:checked')?.value;
    const saved=commitRow(kind,row,values);
    dismiss?.();
    if(after==='view' || after==='edit') openEditor(saved,after==='view');
    else if(after==='create')openEditor();
    else back(true);
    notify(toastHost,'已保存');
  };
}

function columnCell(row,key) {
  const v=key==='pkg'?packageText(row.pkg):row[key];
  if(imageLabels[key]) {
    const mark=picture(row,key);
    return mark==='—'?mark:`<button class="gm-thumb" data-pic="${key}" title="${esc(row.name)} · ${imageLabels[key]}">${mark}</button>`;
  }
  if(key==='status') {
    const tone=({'有效':'ok','已结算':'ok','维护中':'pending','未结算':'pending','内测':'test'})[v]||'';
    return `<span class="gm-tag ${tone}">${esc(v)}</span>`;
  }
  if(['params','thirdId','name','gameName','targetName','label','category','vendor'].includes(key)) {
    return `<span title="${esc(v)}" class="gm-clip ${key==='params'?'code':''}">${esc(v)||'—'}</span>`;
  }
  return esc(v)||'—';
}
function pager(page,total,size) {
  const pages=Math.max(1,Math.ceil(total/size));
  const step=(n,label,off)=>`<button class="gm-btn" data-page="${n}" ${off?'disabled':''} ${n===page?'aria-current="page"':''}>${label}</button>`;
  const nums=[];
  for(let n=1;n<=pages;n++){
    if(pages<=7 || n===1 || n===pages || Math.abs(n-page)<=1 || (page<4&&n<=5) || (page>pages-3&&n>=pages-4)){
      if(n>1 && n-nums.at(-1)>1) nums.push('…');
      nums.push(n);
    }
  }
  return `<span>显示 ${total?(page-1)*size+1:0} 至 ${Math.min(page*size,total)} 条，共 ${total} 条</span>
    <div class="gm-line"><select aria-label="每页条数" data-size>${[10,20,50,100].map(s=>`<option value="${s}" ${s===size?'selected':''}>${s} 条 / 页</option>`).join('')}</select>
    ${step(page-1,'上一页',page===1)}${nums.map(n=>n==='…'?n:step(n,n,false)).join('')}${step(page+1,'下一页',page===pages)}</div>`;
}
function previewPlacement(root,row,filterPkg){
  if(row.type==='游戏入口'){
    const from=row.labelId?'m8-8':'m8-9';
    const pkg=filterPkg||(row.pkg==='all'?'101':packageIds(row.pkg)[0]);
    location.hash='menu=m8-13&preview=1&fromLink='+from+'&entry='+row.typeValue+'&pkg='+encodeURIComponent(pkg);
    return;
  }
  const game=byId(db.games,row.typeValue);
  if(!game||!matchesPackage(row.pkg,game.pkg))return notify(root,'当前包未配置该游戏');
  const dialog=document.createElement('dialog');
  dialog.className='gm-preview';
  dialog.setAttribute('aria-label','游戏直连预览');
  const status=gameStatus(game);
  dialog.innerHTML=`<div class="gm-bar"><strong>游戏直连预览</strong><button class="gm-btn" aria-label="关闭">×</button></div>
    <div class="gm-preview-body">${picture(game,'cover',true)}<strong>${esc(game.name)}</strong>
    <div>游戏ID　${game.id}　 · 　游戏厂商　${esc(game.agent)}</div>
    <div>${status==='有效'?'直接进入游戏，不经过分流':'无法进入 · '+esc(status)}</div></div>`;
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  root.append(dialog);
  dialog.showModal();
}

function renderList(root,kind) {
  const schema=schemas[kind], records=kind==='rounds', games=kind==='games';
  const checked=new Set();
  let rows, filtered, q={}, page=1, size=20, history=false;
  const $=selector=>root.querySelector(selector);
  function clear() { page=1;q={};checked.clear(); }
  function route(mode,id,seed) {
    const params=new URLSearchParams(location.hash.slice(1));
    for(const k of ['edit','view','create'])params.delete(k);
    if(isPlacement(kind)){
      if(seed)params.set('entryId',seed.typeValue);
      else params.delete('entryId');
    }
    if(mode)params.set(mode,id||'1');
    window.history.replaceState(null,'','#'+params);
  }
  function open() {
    route();
    rows=projectedRows(kind,history);
    filtered=queryRows(kind,rows,q);
    const fields=searchFields(kind,rows,q);
    const actions=`<div class="gm-line gm-list-actions">
      ${records?`<button type="button" class="gm-btn" data-history>${history?'返回游戏记录':'历史游戏记录'}</button>`:
        '<button type="button" class="gm-btn primary" data-create>＋ 新增</button>'}
      ${schema.export?'<button type="button" class="gm-btn" data-export>导出</button>':''}
    </div>`;
    root.innerHTML=`<section class="gm-card gm-list">
      ${history?'<header class="gm-bar"><strong>历史游戏记录</strong></header>':''}
      ${fields?`<form class="gm-search" autocomplete="off">${fields}
        <div class="gm-line gm-list-controls">
          <div class="gm-line"><button class="gm-btn primary" type="submit">查询</button><button type="button" class="gm-btn" data-reset>重置</button></div>
          ${actions}
        </div>
        <div class="gm-error" role="alert" hidden></div>
      </form>`:kind==='labels'?'':`<div class="gm-search">${actions}</div>`}
      <div class="gm-scroll" tabindex="0"><table class="gm-table" aria-label="${schema.title}"></table></div>
      <footer class="gm-foot"></footer></section>`;
    root.scrollTop=0;
    if(fields) {
      wirePickers(root);
      const form=$('.gm-search'),error=$('.gm-error');
      if(kind==='categoryLinks')wireGamePrefix(form);
      form.onsubmit=e=>{
        e.preventDefault();
        const next=formValues(form);
        try {filtered=queryRows(kind,rows,next);}
        catch(err){error.textContent=err.message;error.hidden=false;return;}
        error.hidden=true;q=next;page=1;checked.clear();draw();
      };
      $('[data-reset]').onclick=()=>{clear();open();};
    }
    if(records) $('[data-history]').onclick=()=>{history=!history;clear();open();};
    if(schema.export) $('[data-export]').onclick=()=>{
      const result=checked.size?filtered.filter(row=>checked.has(row.id)):filtered;
      if(!result.length) return notify(root,'暂无可导出数据');
      exportCsv(history?'历史游戏记录':schema.title,schema.columns,result);
    };
    if($('[data-create]')) $('[data-create]').onclick=()=>editor();
    draw();
  }
  function editor(row,view=false,seed) {
    if(isPlacement(kind)){
      if(!$('.gm-list'))open();
      route(row?(view?'view':'edit'):'create',row?.id,seed);
      renderEditor(root,kind,row,view,changed=>{
        route();
        if(changed){
          if(!row)clear();
          open();
        }
      },(...args)=>{
        if(!row)clear();
        open();
        editor(...args);
      },seed);
      return;
    }
    route(row?(view?'view':'edit'):'create',row?.id,seed);
    const fresh=!row;
    renderEditor(root,kind,row,view,changed=>{
      if(changed && fresh) clear();
      open();
    },editor,seed);
  }
  function draw(){
    const columns=schema.columns;
    page=Math.min(page,Math.max(1,Math.ceil(filtered.length/size)));
    const shown=filtered.slice((page-1)*size,page*size),table=$('.gm-table');
    const count=columns.length+Number(games)+Number(!records);
    table.innerHTML=`<thead><tr>${games?'<th><input type="checkbox" data-all aria-label="全选本页"></th>':''}
      ${columns.map(([key,label])=>`<th scope="col" class="gm-col-${key}">${(isPlacement(kind)&&['type','typeValue'].includes(key)||kind==='labelLinks'&&key==='pkg')?`<span class="gm-revised">${label}</span>`:label}</th>`).join('')}
      ${records?'':'<th class="gm-actions" scope="col">操作</th>'}</tr></thead>
      <tbody>${shown.map(r=>`<tr data-id="${r.id}">
        ${games?`<td><input type="checkbox" aria-label="选择 ${esc(r.name)}" data-check="${r.id}" ${checked.has(r.id)?'checked':''}></td>`:''}
        ${columns.map(([key])=>`<td class="gm-col-${key}">${columnCell(r,key)}</td>`).join('')}
        ${records?'':`<td class="gm-actions"><button data-view>查看</button><button data-edit>编辑</button>${isPlacement(kind)?'<button data-preview-target>预览</button>':''}</td>`}
        </tr>`).join('')||`<tr><td class="gm-empty" colspan="${count}">暂无匹配数据</td></tr>`}</tbody>`;
    const scroll=$('.gm-scroll');
    scroll.scrollTop=0;
    table.onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const row=byId(db[kind],b.closest('tr').dataset.id);
      if(b.hasAttribute('data-preview-target'))return previewPlacement(root,row,q.pkg);
      if(b.dataset.pic) previewImage(root,row,b.dataset.pic);
      else editor(row,b.hasAttribute('data-view'));
    };
    if(games) {
      const all=$('[data-all]');
      function selection(){
        const n=shown.filter(r=>checked.has(r.id)).length;
        all.disabled=!shown.length;all.checked=!!n&&n===shown.length;all.indeterminate=n>0&&n<shown.length;
        $('[data-export]').textContent=checked.size?`导出所选（${checked.size}）`:'导出';
      }
      table.onchange=e=>{
        const box=e.target;
        const ids=box===all ? shown.map(r=>r.id) : [Number(box.dataset.check)];
        for(const id of ids) if(box.checked) checked.add(id);else checked.delete(id);
        if(box===all)table.querySelectorAll('[data-check]').forEach(el=>el.checked=box.checked);
        selection();
      };
      selection();
    }
    const foot=$('.gm-foot');
    foot.innerHTML=pager(page,filtered.length,size);
    foot.onclick=e=>{const btn=e.target.closest('[data-page]');if(btn && !btn.disabled){page=Number(btn.dataset.page);draw();}};
    $('[data-size]').onchange=e=>{size=Number(e.target.value);page=1;draw();};
  }
  const params=new URLSearchParams(location.hash.slice(1));
  const item=!records && byId(db[kind],params.get('edit')||params.get('view'));
  if(item) editor(item,params.has('view'));
  else if(!records && kind!=='labels' && params.has('create')) {
    const entry=isPlacement(kind) && byId(db.gameEntries,params.get('entryId'));
    editor(undefined,false,entry?{type:'游戏入口',typeValue:entry.id}:undefined);
  }
  else open();
}

const styles=document.createElement("style");
styles.textContent=`
.gm {--line:#e2eaf3;--accent:#236dc8;--muted:#5f738c;color:#31445e;font-size:13px;line-height:1.5;display:flex;flex-direction:column;min-width:0;height:100%;overflow:auto;border-radius:6px;font-variant-numeric:tabular-nums}
.gm [hidden]{display:none!important}
.gm .gm-revised{border:1px dashed #f0a9ac;background:#fff6f6;border-radius:4px;padding:2px 6px}
.gm[data-kind=labelLinks] .gm-row>label[for="gm-pkg"],.gm .gm-row>label:is([for="gm-type"],[for="gm-typeValue"],[for="gm-labelId"]){outline:1px dashed #f0a9ac;outline-offset:2px;border-radius:2px;background:#fff6f6}
.gm :is(input,select,button){color:inherit;font:inherit;min-width:0}
.gm :is(input:not([type=checkbox],[type=radio]),select){height:35px;border:1px solid #cddaea;border-radius:5px;background:white;width:100%;padding:5px 10px;color:#273e5b;font-weight:400}
.gm input::placeholder{color:#8797ac}
.gm :is(input,select):focus{outline:2px solid #deedff;border-color:#568fdc}
.gm input:is([type=checkbox],[type=radio]){flex:none;width:15px;height:15px;margin:0;accent-color:var(--accent);vertical-align:middle}
.gm :is(input[readonly],input:disabled,select:disabled){background:#f6f8fc;color:#62748d;opacity:1}
.gm button,.gm select,.gm input:is([type=checkbox],[type=radio]){cursor:pointer}
.gm .gm-btn{border:1px solid #cddbec;background:#fff;color:#35557c;font-weight:500;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-width:34px;height:34px;padding:0 13px;border-radius:5px;white-space:nowrap;transition:background .15s}
.gm .gm-btn:hover:not(:disabled){color:#2264bd;border-color:#87afe4;background:#f4f9ff}
.gm .gm-btn.primary,.gm .gm-btn[aria-current]{color:white;background:var(--accent);border-color:var(--accent)}
.gm .gm-btn:is(.primary,[aria-current]):hover{color:white;background:#1c60b3;border-color:#1c60b3}
.gm .gm-btn:disabled{cursor:default;opacity:.5}
.gm-card{display:flex;flex-direction:column;background:#fff;border:1px solid var(--line);border-radius:6px;min-width:0;overflow:hidden}
.gm-list{height:100%;min-height:415px;border:0}
.gm .gm-bar,.gm .gm-line,.gm .gm-foot,.gm .gm-radios,.gm .gm-save,.gm .gm-radios label,.gm .gm-save label{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.gm-bar,.gm-foot{flex:none;justify-content:space-between;padding:13px 18px;border-bottom:1px solid var(--line)}
.gm-bar strong{font-size:15px}
.gm .gm-list-controls{flex:1 0 auto;max-width:100%;gap:12px}
.gm .gm-list-actions{margin-inline-start:auto;justify-content:flex-end}
.gm-search{display:flex;align-items:end;flex:none;gap:12px;flex-wrap:wrap;padding:15px 18px;border-bottom:1px solid var(--line);background:#fafbfd}
.gm-field{width:min(100%,168px);display:flex;flex-direction:column;gap:6px;min-width:0;color:var(--muted);font-size:13px;font-weight:500}
.gm-wide{width:min(100%,240px)}
.gm-field:has([name=status]){width:136px}
.gm-search .gm-dates{width:min(100%,470px)}
.gm .gm-dates .gm-line{flex-wrap:nowrap}
.gm .gm-dates input{flex:1}
.gm-empty-filter{width:184px}
.gm .gm-radios{min-height:35px;gap:18px;color:#31445e;font-weight:400}
.gm-radios label,.gm-save label{cursor:pointer}
.gm-error{color:#c83546}
.gm-search .gm-error{flex-basis:100%}
.gm-scroll{overflow:auto;min-height:0;max-width:100%;scrollbar-color:#ccd8e6 transparent;scrollbar-width:thin}
.gm-list>.gm-scroll{flex:1}
.gm-table{width:100%;text-align:left;border-spacing:0;border-collapse:separate;white-space:nowrap;font-size:13px}
.gm-table :is(th,td){padding:9px 14px;border-bottom:1px solid #e8eef5;vertical-align:middle}
.gm-table th{position:sticky;top:0;z-index:2;background:#f5f8fb;color:#536782;font-weight:600;line-height:21px;font-size:12px}
.gm-table td{background:#fff;line-height:22px}
.gm-table tbody tr:hover td{background:#f7faff}
.gm-table tr:has(input:checked) td{background:#eef6ff}
.gm .gm-table .gm-actions{position:sticky;right:0;box-shadow:-1px 0 var(--line),-5px 0 9px -7px #16304b25;width:114px;padding-inline:12px;text-align:center}
.gm .gm-table th.gm-actions{z-index:4}
.gm-actions button{background:none;color:var(--accent);border:none;padding:2px 7px;line-height:24px;border-radius:4px}
.gm-actions button:hover{background:#e8f2ff}
.gm .gm-col-name,.gm .gm-col-gameName{font-weight:550}
.gm-tag{font-size:12px;padding:3px 9px;border-radius:12px;line-height:16px;color:#677994;background:#edf1f6}
.gm-tag.ok{background:#e5f6ef;color:#0f8057}.gm-tag.pending{background:#fff3d9;color:#9a6007}.gm-tag.test{background:#eaf1fc;color:#2963b3}
.gm .gm-empty{height:160px;text-align:center;color:#8597af}
.gm-clip{display:block;max-width:270px;text-overflow:ellipsis;overflow:hidden}
.gm-clip.code{max-width:215px;font-family:ui-monospace,monospace;font-size:12px;color:#506785}
.gm .gm-foot{border-top:1px solid var(--line);border-bottom:none;gap:12px;color:var(--muted);font-size:12px}
.gm .gm-foot .gm-line{gap:5px}
.gm .gm-foot select{width:auto;height:30px;margin-right:7px}
.gm .gm-foot button{height:30px;min-width:30px;padding:0 9px}
.gm[data-kind=games] .gm-table :is(th,td),.gm[data-kind=rounds] .gm-table :is(th,td){padding:7px 10px;font-size:12px}
.gm .gm-thumb{display:block;background:white;padding:2px;border-radius:6px;border:1px solid #e0e7f0}
.gm .gm-thumb:hover{border-color:#5897dd}
.gm-pic{display:grid;place-items:center;width:26px;height:26px;border-radius:4px;color:white;font-size:9px;line-height:1;font-weight:750;overflow:hidden}
.gm-pic.big{width:186px;height:186px;border-radius:16px;font-size:39px}
.gm-art{text-shadow:0 1px 2px #15223566;background:linear-gradient(140deg,#f19653,#a52854)}
.gm-tone-1{background:linear-gradient(140deg,#1ebbc0,#2950ad)}.gm-tone-2{background:linear-gradient(140deg,#8073ff,#512675)}.gm-tone-3{background:linear-gradient(140deg,#1cb195,#005568)}
.gm-tone-4{background:linear-gradient(140deg,#ff6975,#ab184a)}.gm-tone-5{background:linear-gradient(140deg,#3b7bb8,#19285a)}
.gm-tone-gold{background:linear-gradient(145deg,#ffdc6b,#ef8412);color:#753a00;text-shadow:none}
.gm-tone-red{background:linear-gradient(145deg,#e0655c,#8d1f27)}
.gm-preview{margin:auto;border:1px solid var(--line);border-radius:9px;padding:0;width:min(404px,90vw);color:inherit;box-shadow:0 12px 40px #14233726}
.gm-preview::backdrop{background:#1423375e}.gm-preview-body{padding:26px;display:grid;gap:14px;justify-items:center;text-align:center;overflow-wrap:anywhere}
.gm .gm-edit{height:100%;border:none;min-height:310px}
.gm-editor{flex:1;min-height:0;display:flex;flex-direction:column}
.gm-fields{padding:24px clamp(15px,6vw,126px);min-height:0;overflow:auto;display:flex;flex-direction:column;gap:14px}
.gm-row{display:grid;grid-template-columns:minmax(120px,14%) minmax(0,1fr);gap:20px;align-items:start}
.gm-row>label{padding-top:7px;text-align:right;font-weight:550;color:#374d66}
.gm-row em{font-style:normal;color:#d63747}
.gm-row>div{min-width:0}
.gm-save{border-top:1px solid var(--line);justify-content:flex-end;flex:none;padding:15px clamp(15px,6vw,126px)}
.gm .gm-save{gap:17px}
.gm-save .gm-error{margin-right:auto}
.gm-toast{position:fixed;left:50%;transform:translateX(-50%);top:76px;z-index:30;padding:10px 18px;background:#21415f;color:#fff;box-shadow:0 4px 16px #1934511a;border-radius:6px;pointer-events:none}
@media(min-width:1800px){.gm-row{grid-template-columns:minmax(128px,15%) minmax(0,1fr)}.gm-fields,.gm-save{padding-right:14%}}
@media(max-width:1150px){.gm-fields,.gm-save{padding:16px}.gm-row{grid-template-columns:108px minmax(0,1fr);gap:12px}.gm-field,.gm-field:has([name=status]){width:155px}.gm-wide{width:195px}.gm-list{min-height:540px}}
@media(max-width:940px){.gm[data-kind=rounds] .gm-list{min-height:750px}.gm .gm-foot{padding:10px}.gm .gm-foot .gm-line{max-width:100%}}
@media(max-width:620px){.gm-search,.gm-bar{padding:12px}.gm-field,.gm-field:has([name=status]){width:calc(50% - 6px)}.gm-wide,.gm-search .gm-dates,.gm-empty-filter{width:100%}.gm .gm-dates .gm-line{flex-direction:column;align-items:stretch}.gm .gm-dates input{flex:auto}.gm-row{grid-template-columns:minmax(0,1fr);gap:4px}.gm-row>label{text-align:left}.gm .gm-save{gap:8px;font-size:12px}.gm .gm-save .gm-error:empty{display:none}.gm[data-kind=rounds] .gm-list{min-height:850px}.gm .gm-table .gm-actions{padding-inline:4px}}
.gm .gm-entry{position:relative}
.gm .gm-entry svg{position:absolute;top:10px;left:10px;pointer-events:none;color:#7690ae}
.gm .gm-entry input:not([type=radio],[type=checkbox]){padding-left:34px}
.gm .gm-entry:has(input:read-only) svg{display:none}
.gm .gm-entry input[readonly]:not([type=radio],[type=checkbox]){padding-left:10px}
.gm .gm-col-lobby .gm-pic,.gm[data-kind=categories] :is(.gm-col-medium,.gm-col-large) .gm-pic{width:39px;height:20px}
.gm .gm-col-lobby .gm-art,.gm[data-kind=categories] :is(.gm-col-medium,.gm-col-large) .gm-art{font-size:10px}
.gm .gm-search+.gm-scroll{min-height:140px}
@media(max-width:1150px){
 .gm-list{height:auto;min-height:100%;flex:1 0 auto}
 .gm-list .gm-scroll{flex:1 1 250px;min-height:225px}
 .gm .gm-edit{height:100%}
}
@media(max-width:940px){
 .gm[data-kind=rounds] .gm-list{min-height:100%}
 .gm .gm-bar{padding:10px}
 .gm .gm-bar .gm-btn,.gm .gm-list-controls .gm-btn{padding-inline:9px}
 .gm .gm-foot .gm-line{align-items:stretch}
}

.gm .gm-maint {flex:none;overflow:visible}
.gm .gm-maint-fields {display:grid;grid-template-columns:minmax(110px,14%) minmax(0,1fr);align-items:start;gap:14px 22px;padding:22px clamp(14px,6vw,125px)}
.gm .gm-maint-fields>label,.gm .gm-maint-fields>span {text-align:right;padding:7px 0;line-height:20px;font-weight:550;color:#394d66}
.gm .gm-maint-fields em {font-style:normal;color:#d63d49}
.gm .gm-maint-fields>div,.gm .gm-maint-fields>select {min-width:0}
.gm .gm-maint-hint {font-size:12px;margin-top:6px;color:#6c8099}
.gm .gm-maint-options,.gm .gm-maint-options label,.gm .gm-maint-dates,.gm .gm-maint-actions {display:flex;align-items:center;gap:12px;min-height:34px}
.gm .gm-maint-options label {gap:6px;cursor:pointer}
.gm .gm-maint-dates input {width:min(230px,calc(50% - 20px));min-width:0}
.gm .gm-maint-dates input:disabled {color:#8292a7;background:#f7f9fc}
.gm .gm-maint-actions {border-top:1px solid #e3eaf3;justify-content:flex-end;padding:14px clamp(14px,6vw,125px)}
.gm .gm-maint-actions [role=alert] {color:#ca3743;font-size:13px;margin-right:auto}
.gm .gm-maint-log {margin-top:16px;min-height:132px;flex:0 1 auto}
.gm .gm-maint-log td {vertical-align:middle;line-height:1.65}
.gm .gm-maint-badge {display:inline-flex;padding:0 9px;border-radius:12px;background:#e5f6ee;color:#14724c;font-size:12px}
.gm .gm-maint-badge.off {background:#edf1f6;color:#637288}
@media(max-width:1050px) {
  .gm .gm-maint-fields {padding:18px;grid-template-columns:78px minmax(0,1fr);column-gap:14px}
  .gm .gm-maint-actions {padding-inline:18px}
}
@media(max-width:850px) {
  .gm .gm-maint-dates {flex-direction:column;align-items:start;gap:6px}
  .gm .gm-maint-dates span {display:none}
  .gm .gm-maint-dates input {width:100%}
}
@media(max-width:600px) {
  .gm .gm-maint-fields {grid-template-columns:minmax(0,1fr);gap:5px}
  .gm .gm-maint-fields>label,.gm .gm-maint-fields>span {text-align:left;padding:4px 0}
}

.gm .gm-game-step,.gm .gm-game-time {display:flex;align-items:center}
.gm .gm-game-step {width:164px;max-width:100%}
.gm .gm-game-step .gm-btn {font-size:16px;padding:0;width:34px;flex:none;height:35px;border-radius:5px 0 0 5px;color:#2369b5;background:#f1f7ff}
.gm .gm-game-step .gm-btn:last-child {border-radius:0 5px 5px 0}
.gm .gm-game-step input[type=number] {appearance:textfield;text-align:center;border-radius:0;margin:0 -1px;flex:1;min-width:0}
.gm .gm-game-step input::-webkit-inner-spin-button,.gm .gm-game-step input::-webkit-outer-spin-button {appearance:none}
.gm .gm-game-params {border:1px solid #dce5ef;border-radius:5px;overflow:hidden;background:white}
.gm .gm-game-params .gm-param-line {display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) 64px;align-items:center;gap:10px;padding:8px 12px;border-bottom:1px solid #e5ecf4}
.gm .gm-game-params .gm-param-head {background:#f6f9fd;font-weight:600;color:#546883;font-size:12px}
.gm .gm-game-params [data-param-remove] {border:0;color:#b34242;height:30px}
.gm .gm-game-params [data-param-new] {display:flex;margin:8px 12px 8px auto;color:#246dc9;height:30px;font-size:12px}
.gm .gm-game-time {gap:10px;flex-wrap:wrap}
.gm .gm-game-time input[type=datetime-local] {max-width:260px}
.gm .gm-game-time span {color:#667991;font-size:12px}
.gm .gm-game-heading {display:flex;gap:12px;align-items:center;font-weight:600;margin:9px 0;color:#354d6a}
.gm .gm-game-heading::before,.gm .gm-game-heading::after {content:"";height:1px;background:#e2e9f3;flex:1}
@media(max-width:720px){.gm .gm-game-params .gm-param-line{grid-template-columns:minmax(0,1fr) minmax(0,1fr) 48px;padding:6px;gap:6px}.gm .gm-game-params [data-param-remove]{padding:0}}
.gm:is([data-kind=labelLinks],[data-kind=categoryLinks]) td.gm-col-pkg{max-width:180px;white-space:normal}
.gm:is([data-kind=labelLinks],[data-kind=categoryLinks]) .gm-col-targetName{font-weight:550}
@media(max-width:1660px){
  .gm:is([data-kind=labelLinks],[data-kind=categoryLinks]) .gm-table :is(th,td){padding-inline:9px}
  .gm:is([data-kind=labelLinks],[data-kind=categoryLinks]) .gm-col-targetName .gm-clip{max-width:175px}
}
.gm .gr-picker{display:flex;align-items:center;gap:4px;flex-wrap:wrap;min-height:35px;min-width:0;width:100%;padding:4px 27px 4px 7px;position:relative;background:#fff;border:1px solid #cddaea;border-radius:5px;cursor:text;box-sizing:border-box}
.gm .gr-picker:focus-within{border-color:#568fdc;box-shadow:0 0 0 2px #deedff}
.gm .gr-picker::after{content:"";width:6px;height:6px;position:absolute;right:11px;top:calc(50% - 5px);border:solid #607791;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);pointer-events:none}
.gm .gr-picker input.gr-picker-input[type=text]{flex:1 1 80px;width:0;min-width:0;height:25px;line-height:25px;background:none;border:none;box-shadow:none;outline:none;padding:0 2px;text-overflow:ellipsis}
.gm .gr-picker-chips{display:contents}
.gm .gr-picker-chip{display:inline-flex;max-width:100%;height:24px;padding:0 2px 0 7px;box-sizing:border-box;align-items:center;gap:3px;background:#edf4ff;color:#245fa8;border-radius:4px;font-size:12px}
.gm .gr-picker-name{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.gm .gr-picker button{background:none;padding:0;border:none;font-size:16px;line-height:20px;flex:none;width:20px;border-radius:4px;color:#607c9c}
.gm .gr-picker button:hover{color:#194e91;background:#dceaff}
.gm .gr-picker .gr-picker-list{position:fixed;inset:auto;margin:0;padding:4px;z-index:1000;overflow:auto;box-sizing:border-box;overscroll-behavior:contain;box-shadow:0 6px 24px #17365222;background:white;color:#31445e;font-size:13px;font-weight:400;line-height:1.5;border-radius:6px;border:1px solid #d7e2ee;text-align:left;white-space:normal}
.gm .gr-picker-option,.gm .gr-picker-none{display:flex;gap:8px;justify-content:space-between;align-items:center;min-height:32px;padding:6px 9px;border-radius:4px;overflow-wrap:anywhere;cursor:pointer}
.gm .gr-picker-option[aria-selected=true]{color:#236dc8;font-weight:600}
.gm .gr-picker-option[aria-disabled=true]{color:#8794a8;background:#f3f5f8;cursor:not-allowed}
.gm .gr-picker-chip:not(:has(button)){padding-right:7px}
.gm .gr-picker-option[aria-selected=true]::after{content:"✓"}
.gm .gr-picker-option.is-active,.gm .gr-picker-option:hover{background:#eef5ff}
.gm .gr-picker-none{cursor:default;color:#74849a}

/* 沿用活动抽屉的 ac-card、ac-grid、ac-top、ac-footer，仅覆盖游戏表单内的行式布局。 */
.gm .gr-entry-drawer{
  position:fixed;inset:0 0 0 auto;margin:0;padding:0;border:0;box-sizing:border-box;
  width:min(760px,calc(100vw - 16px));height:100vh;height:100dvh;max-width:none;max-height:none;
  overflow:hidden;background:#f7f9fc;color:#334155;font-size:13px;line-height:normal;
  box-shadow:-18px 0 46px #0f172a30;container:entry-drawer / inline-size;
}
.gm .gr-entry-drawer[open]{display:flex;flex-direction:column}
.gr-entry-drawer::backdrop{background:#0f172a80}
@media(prefers-reduced-motion:no-preference){
  .gr-entry-drawer[open]{animation:gr-drawer-in .2s cubic-bezier(.2,.75,.25,1)}
  @keyframes gr-drawer-in{from{transform:translateX(100%)}to{transform:translateX(0)}}
}
.gm .gr-entry-drawer .ac-top{flex:none;min-height:0;padding:18px 22px;gap:10px;flex-wrap:nowrap;border-bottom:1px solid #e2e8f0}
.gm .gr-entry-drawer .ac-top .gm-line{gap:10px;min-width:0}
.gm .gr-entry-drawer .ac-top .gm-line:last-child{flex:none;flex-wrap:nowrap}
.gm .gr-entry-drawer .ac-top h2{font-size:18px;margin:0;outline:none}
.gr-entry-drawer .gr-entry-meta{color:#708096;font-size:13px}
.gm .gr-entry-drawer .gm-btn{font-size:13px;border-radius:5px;min-height:35px;padding:0 15px;font-weight:400}
.gm .gr-entry-drawer .gm-btn:not(.primary):not(:hover){color:#334155;border:1px solid #dce4ef}
.gm .gr-entry-drawer .ac-form{
  display:grid;grid-template-columns:minmax(0,1fr);align-content:start;flex:1;min-height:0;
  overflow:auto;overscroll-behavior:contain;padding:16px;gap:14px;background:#f7f9fc
}
.gm .gr-entry-drawer .ac-card{box-shadow:0 2px 8px #26364b0a}
.gm .gm-group h3{font-size:14px;font-weight:650;color:#334155;background:#f8fafc;border-radius:6px 6px 0 0}
.gm .gm-group.gm-purple h3{background:#f3f0ff;border-left:5px solid #8065c5;color:#514184;border-radius:0 6px 0 0}
.gm .gm-group.gm-blue h3{background:#eaf5ff;border-left:5px solid #3781cb;color:#285889;border-radius:0 6px 0 0}
.gm .gm-group .ac-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}
.gm .gm-group .ac-grid>*{min-width:0}
.gm .gm-group .gm-span,.gm .gm-group .gm-row:not([hidden]):has(#gm-prefix)+.gm-row{grid-column:1/-1}
.gm .gm-group :is(.gm-row,.gr-label){display:flex;flex-direction:column;align-items:stretch;gap:8px;min-width:0;color:inherit;font-size:13px;font-weight:600}
.gm .gm-group .gm-row>label{margin:0;padding:0;align-self:start;text-align:left;color:inherit;font-weight:600;line-height:18px}
.gm .gm-group .gm-row>div{font-weight:400}
.gm .gm-group .gm-row .gm-entry svg{display:none}
.gm .gm-group :is(input:not([type=checkbox],[type=radio],.gr-picker-input),select){
  box-sizing:border-box;width:100%;min-width:0;min-height:36px;height:36px;
  border:1px solid #dce4ef;border-radius:5px;padding:8px 10px;background:#f8fafc;color:#334155;font-size:13px;font-weight:400
}
.gm .gm-group .gr-picker{height:auto;min-height:36px;padding:4px 28px 4px 8px;background:#f8fafc;border-color:#dce4ef;font-size:13px}
#page .gm .gm-group .gr-picker input.gr-picker-input[type=text]{background:transparent;box-shadow:none;outline:none;border:none;font-size:13px}
.gm .gm-group .gr-picker button.gr-picker-clear{margin-right:2px}
.gm .gm-group :is(input:not([type=checkbox],[type=radio],.gr-picker-input):focus,select:focus,.gr-picker:focus-within){outline:2px solid #b8cee9;box-shadow:none}
.gm .gm-group :is(input[readonly],input:disabled,select:disabled){color:#64748b;background:#f1f5f9}
.gm .gm-group .gm-radios{gap:12px;min-height:36px;color:inherit}
.gm .gm-group .gm-radios label{gap:5px}
.gm .gm-group .gm-radios input{width:13px;height:13px;accent-color:#337adb}
.gm .gm-group .ac-hint{line-height:1.55;color:#64748b}
.gm .gr-entry-drawer .gm-save{flex:none;position:static;background:#fff;gap:14px;padding:14px 20px max(14px,env(safe-area-inset-bottom));justify-content:flex-end}
.gm .gr-entry-drawer .gm-error:empty{display:none}
.gm .gr-entry-drawer .gm-error{flex:1 1 150px}
.gm .gm-placement-drawer .gm-error:not(:empty){flex-basis:100%}
@container entry-drawer (max-width:600px){
  .gm .gr-entry-drawer .ac-top{padding:14px 16px}
  .gm .gr-entry-drawer .ac-top .gm-line:first-child{flex-direction:column;align-items:start;gap:4px}
  .gm .gr-entry-drawer .ac-top h2{font-size:16px}
  .gm .gr-entry-drawer .gm-btn{padding:0 9px;min-width:0}
  .gm .gr-entry-drawer .ac-form{padding:12px;gap:12px}
  .gm .gm-group .ac-grid{grid-template-columns:minmax(0,1fr);gap:14px;padding:14px}
  .gm .gr-entry-drawer .gm-save{gap:8px 12px;padding-inline:12px}
  .gm .gr-entry-drawer .gm-error{flex-basis:100%}
}

`;
document.head.append(styles);
window.renderGameManagement=function(host,path){
  const kind=routes[path];
  if(!kind)return;
  if(!db){
    db=loadData();
    const labelsChanged=restorePackageLabels();
    const categoriesChanged=migrateCategories();
    if(labelsChanged||categoriesChanged)save();
  }
  window.prepareGameEntries(db);
  const root=document.createElement('section');
  root.className='gm';root.dataset.kind=kind;
  host.replaceChildren(root);
  const group=document.getElementById('children-m8');
  if(group)requestAnimationFrame(()=>{
    Promise.allSettled(group.getAnimations().map(a=>a.finished)).then(()=>{
      if(root.isConnected)group.querySelector('[aria-current=page]')?.scrollIntoView({block:'nearest'});
    });
  });
  if(['routing','gameEntries','gameMappings'].includes(kind))window.renderGameRouting(root,{db,save,stamp,esc,notify,pager,picture,columnCell,previewImage,packages,gameName,gameStatus,gameCard,gameDrawer,mountPicker,packageIds,matchesPackage});
  else if(kind==='maintenance')renderMaintenance(root,db);
  else renderList(root,kind);
};
})();
