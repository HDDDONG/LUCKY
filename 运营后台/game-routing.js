// IN02 本地原型。分流规则只选游戏厂商，独立映射配置指向游戏列表中的内部 ID。
(() => {
'use strict';

// 兼容映射配置拆分前收藏的列表、编辑和预览地址。先转到新菜单，再由后台渲染导航。
function migrateMappingLink(){
  const params=new URLSearchParams(location.hash.slice(1));
  if(params.get('menu')!=='m8-13'||(params.get('tab')!=='entries'&&!params.has('editEntry')))return;
  params.set('menu','m8-15');
  params.delete('tab');
  history.replaceState(history.state,'','#'+params);
}
migrateMappingLink();
window.addEventListener('hashchange',migrateMappingLink);

const metrics = {deposit:'累充', balance:'余额', net:'充提差', ratio:'提充比'};
const operators = [['>=','≥'],['>','>'],['=','='],['<','<'],['<=','≤'],['between','区间（含两端）']];
const freshCondition = () => ({metric:'',op:'>=',value:'',max:''});
const freshRule = () => ({agent:'',enabled:true,match:'all',conditions:[freshCondition()]});
function sampleRouting(games) {
  const rule=(agent,metric,value)=>({agent,enabled:true,match:'all',conditions:[{metric,op:'>=',value}]});
  const meta=id=>({operator:'admin',created:'2026-12-15 10:0'+id+':00',updated:'2026-12-15 10:0'+id+':00'});
  const frame=(id,name,packages,enabled,defaultAgent,rules)=>({id,name,packages,enabled,defaultAgent,rules,...meta(id)});
  const entry=(id,display,jili,jdb)=>{
    // 新版样例只引用游戏列表已有、厂商一致的行。旧会话不覆盖用户修改过的游戏。
    const mappings=[['huidu',display],['JILI',jili],['JDB',jdb]]
      .filter(([agent,gameId])=>games.get(gameId)?.agent===agent)
      .map(([agent,gameId])=>({agent,gameId}));
    return {id,display,enabled:true,mappings,...meta(id-30000)};
  };
  return {
    frames:[
      frame(1,'全平台兜底规则',['101'],true,'huidu',[rule('JDB','deposit',100)]),
      frame(2,'规则 A',['102','103'],true,'huidu',[rule('JILI','deposit',5000),rule('JDB','balance',1000)]),
      frame(3,'规则 B',['199','401'],false,'JDB',[rule('huidu','ratio',150)])
    ],
    entries:[entry(30001,202605,198941,198940),entry(30002,202603,198956,198949),entry(30003,201302,198948)]
  };
}


// 保留历史直连游戏。已绑定入口的旧数据按入口 ID 迁移，不按名称推断。
window.prepareGameEntries=function(db){
  if(db.placementVersion===3)return;
  // 入口全局复用。旧会话只移除入口的包归属，保留每个入口的 ID、关联和映射。
  if(!db.gameEntries){
    const games=new Map(db.games.map(g=>[g.id,g]));
    const {entries,frames}=db.providerRouting||sampleRouting(games);
    const mappings=[];
    db.gameEntries=[];
    for(const source of entries){
      const game=games.get(source.display);
      if(!game)continue;
      db.gameEntries.push({
        id:source.id,name:game.name,icon:game.cover||'',
        status:source.enabled===false?'关闭':'开启',small:game.small||'',medium:game.medium||'',large:game.large||'',
        created:source.created,updated:source.updated,operator:source.operator
      });
      for(const m of source.mappings)mappings.push({entryId:source.id,agent:m.agent,gameId:m.gameId,updated:source.updated});
    }
    db.providerRouting={frames,mappings};
  }else{
    db.gameEntries=db.gameEntries.map(e=>({
      id:e.id,name:e.name,icon:e.icon??e.cover??'',small:e.small||'',medium:e.medium||'',large:e.large||'',
      status:['开启','有效'].includes(e.status)?'开启':'关闭',created:e.created,updated:e.updated,operator:e.operator
    }));
  }
  for(const row of [...db.labelLinks,...db.categoryLinks]){
    if(row.typeValue==null){
      row.type=row.entryId!=null?'游戏入口':'游戏';
      row.typeValue=Number(row.entryId??row.gameId);
    }
    delete row.entryId;
    delete row.gameId;
  }
  db.placementVersion=3;
};


const fallbackApp='101';
// 旧会话可能把新规则插在最前，兜底身份始终跟随 101，和当前页的行号无关。
function ensureFallback(routing,games){
  const {frames}=routing;
  routing.lastFrameId??=Math.max(0,...frames.map(f=>f.id));
  const owns101=f=>f.packages.includes(fallbackApp);
  let fallback=frames.find(f=>f.enabled&&owns101(f))||frames.find(owns101);
  if(!fallback){
    fallback=sampleRouting(games).frames[0];
    fallback.id=++routing.lastFrameId;
  }else{
    if(!fallback.enabled){
      // 旧规则若还关联其他包，恢复 101 时保留这些包的停用状态。
      const others=fallback.packages.filter(id=>id!==fallbackApp);
      if(others.length){
        frames.push({...structuredClone(fallback),id:++routing.lastFrameId,packages:others});
        fallback.packages=[fallbackApp];
      }
      fallback.enabled=true;
    }
    if(fallback.name==='默认框架')fallback.name='全平台兜底规则';
    if(frames[0]===fallback)return fallback;
    frames.splice(frames.indexOf(fallback),1);
  }
  frames.unshift(fallback);
  return fallback;
}

function packageConflict(frames,draft) {
  if(!draft.enabled)return '';
  for(const f of frames){
    if(!f.enabled || f.id===draft.id)continue;
    const ids=f.packages.filter(p=>draft.packages.includes(p));
    if(ids.length)return `APPID ${ids.join('、')} 已关联启用中的「${f.name}」，请先移除重复的 APPID。`;
  }
  return '';
}
const icons={
  arrow:'M3 12h17m-6-6 6 6-6 6',
  trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  back:'M20 12H4m7-7-7 7 7 7',
  plus:'M12 5v14M5 12h14',
  up:'M5 15l7-7 7 7',
  down:'M5 9l7 7 7-7',
  close:'M6 6l12 12M18 6 6 18'
};
const icon=name=>`<svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
const tag=enabled=>`<span class="gm-tag ${enabled?'ok':''}">${enabled?'启用':'停用'}</span>`;
const radiosForState=(enabled,locked)=>`<div class="gm-radios"><label><input type="radio" name="state" value="on" ${enabled?'checked':''}>启用</label><label><input type="radio" name="state" value="off" ${locked?'disabled':''} ${enabled?'':'checked'}>停用</label></div>`;
const saveBar=`<footer class="gm-save ac-footer"><span class="gm-error" role="alert"></span><button class="gm-btn" type="button" data-cancel>取消</button><button class="gm-btn primary" type="submit">保存</button></footer>`;
const changed=title=>`<span class="gr-new">${title}</span>`;
function headers(cells){
  return `<thead><tr>${cells.map((label,i)=>`<th scope="col" class="${i===cells.length-1?'gm-actions':''}">${label}</th>`).join('')}</tr></thead>`;
}
function selectOptions(options,value,esc){
  return options.map(([key,title])=>`<option value="${esc(key)}" ${key===value?'selected':''}>${esc(title)}</option>`).join('');
}

window.renderGameRouting=function(root,{db,save,stamp,esc,notify,pager,picture,columnCell,previewImage,packages,gameName,gameStatus,gameCard,gameDrawer,mountPicker,packageIds,matchesPackage}){
  root.classList.add('gr');
  const games=new Map(db.games.map(g=>[g.id,g]));
  const {frames,mappings}=db.providerRouting;
  const platformRule=ensureFallback(db.providerRouting,games);
  const catalog=db.gameEntries;
  const byEntryId=new Map(catalog.map(e=>[e.id,e]));
  const entryMappings=new Map();
  function indexMappings(){
    entryMappings.clear();
    for(const item of mappings){
      if(!entryMappings.has(item.entryId))entryMappings.set(item.entryId,[]);
      entryMappings.get(item.entryId).push(item);
    }
  }
  indexMappings();
  const linkedGames=id=>entryMappings.get(id)||[];
  const statusTag=r=>`<span class="gm-tag ${r.status==='开启'?'ok':''}">${esc(r.status)}</span>`;
  const entryTitle=e=>e.id+' · '+e.name;
  const imageSource=(entry,key)=>{
    const sample=/^demo\/game\/(\d+)\//.exec(entry[key]);
    return sample?{...entry,id:Number(sample[1])}:entry;
  };
  const entryImage=(e,large=false)=>{
    const key=e.icon?'icon':e.small?'small':e.medium?'medium':'large';
    return picture(imageSource(e,key),key,large);
  };
  const agents=[...new Set([...db.games,...db.providers].map(g=>g.agent).filter(Boolean))];
  const gameOptions=db.games.map(g=>({value:g.id,label:gameName(g),agent:g.agent}));
  const agentChoices=(value='',empty='请选择游戏厂商')=>selectOptions([['',empty],...agents.map(a=>[a,a])],value,esc);
  const gameProblem=mapping=>{
    if(!mapping)return '未配置';
    const g=games.get(mapping.gameId);
    if(!g)return '游戏不存在';
    if(g.agent!==mapping.agent)return '厂商已变更';
    const status=gameStatus(g);
    return status==='有效'?'':status;
  };
  const allPackages=()=>[...new Set([...packages(),...frames.flatMap(f=>f.packages)])].sort((a,b)=>Number(a)-Number(b));
  const $=s=>root.querySelector(s);
  const toast=text=>notify(root,text);
  const params=new URLSearchParams(location.hash.slice(1));
  const menu=params.get('menu');
  const isFrame=root.dataset.kind==='routing';
  const isMapping=root.dataset.kind==='gameMappings';
  const mappingNote='<span role="note" class="gr-warning gr-mapping-note">本版本暂不开发游戏映射表，映射数据仅供演示。</span>';
  function locationFor(params={}) {
    const qs=new URLSearchParams({menu});
    for(const [key,val] of Object.entries(params)) if(val!=null)qs.set(key,String(val));
    history.replaceState(null,'','#'+qs);
  }
  function mount(html,params={}){
    locationFor(params);root.innerHTML=html;root.scrollTop=0;
  }
  function persist(row){
    row.updated=stamp();row.operator='admin';
    save();
  }
  const backBtn=label=>`<button type="button" class="gm-btn" data-back>${icon('back')}${label}</button>`;
  const searches={};

  const statuses=['开启','关闭'];
  // 模拟进入时只显示用户当前包的展示位置。
  function placements(entryId,pkg){
    const names=(links,items,key)=>{
      const rows=links.filter(r=>r.type==='游戏入口'&&r.typeValue===entryId&&matchesPackage(r.pkg,pkg));
      const values=rows.map(r=>items.find(item=>item.id===r[key])?.name).filter(Boolean);
      return [...new Set(values)].join('、');
    };
    return {labels:names(db.labelLinks,db.labels,'labelId'),categories:names(db.categoryLinks,db.categories,'categoryId')};
  }
  function catalogList(initialEntry,create=false,copySource){
    // 删除后不复用旧入口 ID。
    db.lastEntryId??=catalog.reduce((max,e)=>Math.max(e.id,max),0);
    const s={entryId:'',gameName:'',status:'',page:1,size:20};
    const fields=[['entryId','入口ID'],['gameName','游戏名称'],['status','状态',statuses]];
    const createButton=`<button type="button" class="gm-btn primary" data-create>${icon('plus')}新增入口配置</button>`;
    mount(`<section class="gm-list gr-list gr-catalog">
      <header class="gm-bar"><strong>游戏入口</strong></header>
      ${window.adminFilterForm('entry',fields,createButton)}
      <div class="gm-scroll" tabindex="0"><table class="gm-table" aria-label="游戏入口配置">
        ${headers(['入口ID',changed('游戏名称'),changed('小图'),changed('中图'),changed('大图'),'状态',changed('创建时间'),changed('更新时间'),changed('Action')])}<tbody></tbody>
      </table></div>
      <footer class="gm-foot"></footer>
    </section>`);
    function matches(e){
      return (!s.entryId||String(e.id)===s.entryId)
        && (!s.gameName||e.name.toLowerCase().includes(s.gameName.toLowerCase()))
        && (!s.status||e.status===s.status);
    }
    function draw(keepScroll=false){
      const scroller=$('.gr-catalog .gm-scroll');
      const top=keepScroll?scroller.scrollTop:0;
      const left=keepScroll?scroller.scrollLeft:0;
      const rows=catalog.filter(matches);
      s.page=Math.min(s.page,Math.max(1,Math.ceil(rows.length/s.size)));
      $('tbody').innerHTML=rows.slice((s.page-1)*s.size,s.page*s.size).map(e=>`
        <tr data-catalog-id="${e.id}">
          <td>${e.id}</td><td class="gm-col-name"><strong>${esc(e.name)}</strong></td>
          ${['small','medium','large'].map(key=>`<td>${columnCell(imageSource(e,key),key)}</td>`).join('')}
          <td>${statusTag(e)}</td>
          <td class="gr-date">${esc(e.created||'—')}</td><td class="gr-date">${esc(e.updated||'—')}</td>
          <td class="gm-actions"><button data-edit>编辑</button><button class="gr-danger" data-delete>删除</button><button data-copy>拷贝</button></td>
        </tr>`).join('')||'<tr><td colspan="9" class="gm-empty">暂无匹配的游戏入口</td></tr>';
      $('.gm-foot').innerHTML=pager(s.page,rows.length,s.size);
      scroller.scrollTo(left,top);
      $('[data-size]').onchange=ev=>{s.page=1;s.size=Number(ev.target.value);draw();};
      $('.gm-foot').onclick=ev=>{const b=ev.target.closest('[data-page]');if(b&&!b.disabled){s.page=Number(b.dataset.page);draw();}};
    }
    draw();
    const filters=$('.gr-catalog .users-filters');
    filters.onsubmit=ev=>{
      ev.preventDefault();
      for(const [key,value] of new FormData(filters))s[key]=value.trim();
      s.page=1;draw();
    };
    filters.onreset=()=>{
      s.entryId=s.gameName=s.status='';
      s.page=1;draw();
    };
    function openEditor(entry,copySource){
      catalogEditor(entry,saved=>{
        if(!entry)s.page=1;
        if(!entry&&!matches(saved))filters.reset();
        else draw(!!entry);
        const trigger=$('[data-catalog-id="'+saved.id+'"] [data-edit]');
        (trigger||$('[data-create]')).focus({preventScroll:true});
      },copySource);
    }
    function confirmDelete(entry){
      const references=row=>row.type==='游戏入口'&&row.typeValue===entry.id;
      const counts=[
        ['标签关联',db.labelLinks.filter(references).length],
        ['分类关联',db.categoryLinks.filter(references).length],
        ['游戏映射',linkedGames(entry.id).length]
      ].filter(([,count])=>count);
      const linked=counts.length>0;
      const dialog=document.createElement('dialog');
      dialog.className='gm-preview gr-delete-entry';
      dialog.setAttribute('aria-labelledby','gr-delete-title');
      dialog.innerHTML=`<form method="dialog">
        <div class="gr-delete-body">
          <h3 id="gr-delete-title">删除游戏入口？</h3>
          <p><strong>${esc(entryTitle(entry))}</strong></p>
          ${linked?`<p>该入口有${counts.map(([label,n])=>n+' 条'+label).join('、')}。删除后，所有使用此入口的包都会受到影响。</p>
            <label><input type="checkbox" data-unlink> 同时删除该入口的上述关联和映射</label>`
            :'<p>删除后无法恢复。</p>'}
        </div>
        <footer class="gm-save">
          <button class="gm-btn" type="button" data-cancel autofocus>取消</button>
          <button class="gm-btn" type="submit" data-confirm-delete ${linked?'disabled':''}>确认删除</button>
        </footer></form>`;
      root.append(dialog);
      const unlink=dialog.querySelector('[data-unlink]');
      if(unlink)unlink.onchange=()=>{dialog.querySelector('[data-confirm-delete]').disabled=!unlink.checked;};
      dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
      dialog.onclose=()=>dialog.remove();
      dialog.querySelector('form').onsubmit=ev=>{
        ev.preventDefault();
        if(linked&&!unlink.checked)return;
        if(linked){
          db.labelLinks=db.labelLinks.filter(r=>!references(r));
          db.categoryLinks=db.categoryLinks.filter(r=>!references(r));
          for(let i=mappings.length-1;i>=0;i--)if(mappings[i].entryId===entry.id)mappings.splice(i,1);
          indexMappings();
        }
        catalog.splice(catalog.indexOf(entry),1);
        byEntryId.delete(entry.id);
        save();
        dialog.close();
        draw(true);
        toast('已删除游戏入口 '+entry.id);
      };
      dialog.showModal();
    }
    $('[data-create]').onclick=()=>openEditor();
    $('tbody').onclick=ev=>{
      const b=ev.target.closest('button');
      if(!b)return;
      const e=byEntryId.get(Number(b.closest('tr').dataset.catalogId));
      if(b.dataset.pic)return previewImage(root,imageSource(e,b.dataset.pic),b.dataset.pic);
      if(b.hasAttribute('data-edit'))return openEditor(e);
      if(b.hasAttribute('data-copy'))return openEditor(null,e);
      if(b.hasAttribute('data-delete'))return confirmDelete(e);
    };
    if(initialEntry||create||copySource)openEditor(initialEntry,copySource);
  }
  function catalogEditor(current,onSaved,copySource){
    const r=current||copySource||{status:'开启'};
    const field=(title,body,required=false)=>`<div class="gr-label"><span>${required?'<em>*</em> ':''}${['图标','状态'].includes(title)?changed(title):title}</span>${body}</div>`;
    const input=(key,title)=>field(title,`<input type="text" required autocomplete="off" name="${key}" aria-label="${title}" value="${esc(r[key])}" placeholder="请输入${title}">`,true);
    const radios=(key,title,options,value=r[key])=>field(title,`<div class="gm-radios">${options.map(v=>`<label><input type="radio" name="${key}" value="${v}" ${v===value?'checked':''}>${v}</label>`).join('')}</div>`);
    const basic=input('name','游戏名')+radios('status','状态',statuses)+
      `<div class="gm-span ac-hint">${copySource?'保存时入口 ID 自动递增，仅拷贝本页资料。':'关闭后，所有关联此入口的包都将停用该入口。'}</div>`;
    const images=input('icon','图标')+input('small','小图')+input('medium','中图')+input('large','大图');
    const panel=gameDrawer(root,{
      title:(current?'编辑':copySource?'拷贝':'新增')+'游戏入口',
      meta:copySource?'来源入口ID　'+copySource.id:'游戏入口ID　'+(current?.id||'保存时自动递增'),
      content:`<form class="gm-editor gr-catalog-editor" autocomplete="off" novalidate>
        <div class="gr-body ac-form">${gameCard('基本信息',basic)}${gameCard('入口图片',images,'gm-blue')}</div>
        ${saveBar}</form>`,
      onClose:()=>locationFor()
    });
    locationFor(current?{edit:r.id}:copySource?{copy:copySource.id}:{create:1});
    const form=panel.drawer.querySelector('form');

    const required=form.querySelectorAll('input[required]');
    const error=form.querySelector('.gm-error');
    function validate(){
      let first;
      for(const input of required){
        if(input.value.trim())input.removeAttribute('aria-invalid');
        else {
          input.setAttribute('aria-invalid','true');
          first??=input;
        }
      }
      error.textContent=first?.placeholder||'';
      return first;
    }
    form.oninput=()=>{if(error.textContent)validate();};
    form.onsubmit=ev=>{
      ev.preventDefault();
      const missing=validate();
      if(missing){missing.focus();return;}
      const v=Object.fromEntries([...new FormData(form)].map(([k,val])=>[k,val.trim()]));
      if(!current){
        v.id=++db.lastEntryId;
        v.created=stamp();
        catalog.unshift(v);byEntryId.set(v.id,v);
      }else Object.assign(current,v);
      persist(current||v);
      panel.dismiss();locationFor();onSaved(current||v);toast(current?'入口已保存':`已生成游戏入口ID ${v.id}`);
    };
  }


  function ruleText(rule){
    const value=(v,metric)=>metric==='ratio'?v+'%':'₹'+Number(v).toLocaleString('en-IN',{maximumFractionDigits:15});
    return rule.conditions.map(c=>{
      const op=operators.find(o=>o[0]===c.op)?.[1];
      const v=value(c.value,c.metric);
      return metrics[c.metric]+' '+(c.op==='between'?v+' – '+value(c.max,c.metric):op+' '+v);
    }).join(rule.match==='all'?' 且 ':' 或 ');
  }
  function listShell(){
    const records=isFrame?frames:catalog.filter(e=>entryMappings.has(e.id));
    const key=isFrame?'frames':'entries';
    const fields=isFrame?[
      ['frameId','规则ID'],['frameName','规则名称'],['packageId','关联APPID',allPackages()],['status','状态',['启用','停用']]
    ]:[
      ['entryId','游戏入口ID'],['entryName','入口名称'],['agent','游戏厂商',agents],
      ['gameId','游戏ID'],['gameName','游戏名称'],['status','入口状态',statuses]
    ];
    const emptyFilters=Object.fromEntries(fields.map(([name])=>[name,'']));
    const s=searches[key]??={...emptyFilters,page:1,size:20};
    const heading=isFrame?
      ['规则ID','规则名称','关联APPID','默认厂商','状态','创建时间','更新时间','Action']:
      [changed('游戏入口ID'),'入口名称',changed('游戏厂商'),changed('游戏ID'),'游戏名称','可用状态','入口状态','更新时间','操作'];
    const createButton=isFrame
      ? `<button class="gm-btn primary" type="button" data-new-frame>${icon('plus')}新增分流规则</button>`
      : `<button class="gm-btn primary" type="button" data-new-entry>${icon('plus')}新增映射</button>`;
    mount(`<section class="gm-list gr-list ${isFrame?'gr-frames':'gr-entries'}">
      <header class="gm-bar"><strong>${isFrame?'分流规则':'已关联入口'}</strong>${isMapping?mappingNote:''}</header>
      ${window.adminFilterForm(isFrame?'routing':'mapping',fields,createButton)}
      <div class="gm-scroll" tabindex="0"><table class="gm-table" aria-label="${isFrame?'分流规则':'游戏映射配置'}">${headers(heading)}<tbody></tbody></table></div>
      <footer class="gm-foot"></footer></section>`);
    const actions=r=>isFrame?`<button data-edit-frame>编辑</button>${r===platformRule?'':'<button class="gr-danger" data-delete-frame>删除</button>'}`:
      `<button data-edit-entry>编辑映射</button><button data-row-preview>预览</button>`;
    const frameRow=r=>`<tr data-frame="${r.id}" class="${r===platformRule?'gr-fallback':''}">
      <td>${r.id}</td><td class="gm-col-name"><strong>${esc(r.name)}</strong></td>
      <td class="gr-apps">${r.packages.map(esc).join('、')}</td><td>${esc(r.defaultAgent)}</td>
      <td>${tag(r.enabled)}</td><td>${esc(r.created||'—')}</td><td>${esc(r.updated||'—')}</td>
      <td class="gm-actions">${actions(r)}</td></tr>`;
    const entryRow=r=>{
      const links=r.mappings;
      const span=`rowspan="${links.length}"`;
      return links.map((m,i)=>{
        const problem=gameProblem(m);
        return `<tr data-entry="${r.id}" class="${i?'gr-subrow':''}">
          ${i?'':`<td ${span}><strong>${r.id}</strong></td><td ${span} class="gm-col-name"><span class="gm-clip" title="${esc(r.name)}">${esc(r.name)}</span></td>`}
          <td>${esc(m?.agent||'—')}</td><td><strong>${m?.gameId||'—'}</strong></td><td class="gm-col-name">${esc(games.get(m?.gameId)?.name||'—')}</td>
          <td><span class="gm-tag ${problem?'pending':'ok'}">${problem||'可用'}</span></td>
          ${i?'':`<td ${span}>${statusTag(r)}</td><td ${span}>${esc((links[0].updated||r.updated).slice(0,16))}</td><td ${span} class="gm-actions">${actions(r)}</td>`}</tr>`;
      }).join('');
    };
    function matchingEntries(){
      const entryName=s.entryName.toLowerCase(),gameQuery=s.gameName.toLowerCase();
      const matched=[];
      for(const entry of records){
        if(s.entryId&&String(entry.id)!==s.entryId)continue;
        if(entryName&&!entry.name.toLowerCase().includes(entryName))continue;
        if(s.status&&entry.status!==s.status)continue;
        // 厂商、游戏 ID 和游戏名称必须命中同一条映射。只过滤展示行，编辑仍读取完整映射。
        const links=linkedGames(entry.id).filter(m=>
          (!s.agent||m.agent===s.agent)
          && (!s.gameId||String(m.gameId)===s.gameId)
          && (!gameQuery||games.get(m.gameId)?.name?.toLowerCase().includes(gameQuery)));
        if(links.length)matched.push({...entry,mappings:links});
      }
      return matched;
    }
    const draw=()=>{
      const matched=isFrame?records.filter(r=>
        (!s.frameId||String(r.id)===s.frameId)
        && (!s.frameName||r.name.toLowerCase().includes(s.frameName.toLowerCase()))
        && (!s.packageId||r.packages.includes(s.packageId))
        && (!s.status||r.enabled===(s.status==='启用'))
      ):matchingEntries();
      s.page=Math.min(s.page,Math.max(1,Math.ceil(matched.length/s.size)));
      $('tbody').innerHTML=matched.slice((s.page-1)*s.size,s.page*s.size).map(isFrame?frameRow:entryRow).join('')||
        `<tr><td colspan="${heading.length}" class="gm-empty">暂无匹配数据</td></tr>`;
      $('.gm-scroll').scrollTop=0;
      $('.gm-foot').innerHTML=pager(s.page,matched.length,s.size);
      $('[data-size]').onchange=e=>{s.page=1;s.size=Number(e.target.value);draw();};
      $('.gm-foot').onclick=e=>{const b=e.target.closest('[data-page]');if(b&&!b.disabled){s.page=Number(b.dataset.page);draw();}};
    };
    draw();
    const filters=$('.gr-list form');
    filters.onsubmit=e=>{
      e.preventDefault();
      for(const [k,v] of new FormData(e.currentTarget))s[k]=v.trim();
      s.page=1;draw();
    };
    for(const field of filters.querySelectorAll('[name]'))field.value=s[field.name];
    filters.onreset=()=>{
      Object.assign(s,emptyFilters,{page:1});
      draw();
    };
    if(isFrame)$('[data-new-frame]').onclick=()=>frameEditor();
    else $('[data-new-entry]').onclick=()=>mappingEditor();
    $('tbody').onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const tr=b.closest('tr');
      const r=records.find(i=>i.id===Number(tr.dataset.frame||tr.dataset.entry));
      if(b.hasAttribute('data-edit-frame'))return frameEditor(r);
      if(b.hasAttribute('data-edit-entry'))return mappingEditor(r);
      if(!isFrame&&b.hasAttribute('data-row-preview'))return preview(null,r.id);
      if(isFrame&&b.hasAttribute('data-delete-frame'))confirmRuleDelete(r);
    };
  }

  function confirmRuleDelete(rule){
    if(!rule||rule===platformRule)return;
    const dialog=document.createElement('dialog');
    dialog.className='gm-preview gr-delete-entry';
    dialog.setAttribute('aria-labelledby','gr-delete-title');
    dialog.innerHTML=`<form method="dialog">
      <div class="gr-delete-body">
        <h3 id="gr-delete-title">删除分流规则「${esc(rule.name)}」？</h3>
        <p>删除后，未关联其他启用规则的 APPID 将使用全平台兜底规则。</p>
      </div>
      <footer class="gm-save">
        <button class="gm-btn" type="button" data-cancel autofocus>取消</button>
        <button class="gm-btn" type="submit" data-confirm-delete>确认删除</button>
      </footer></form>`;
    root.append(dialog);
    dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    dialog.querySelector('form').onsubmit=e=>{
      e.preventDefault();
      const index=frames.indexOf(rule);
      if(index<0||rule===platformRule)return;
      frames.splice(index,1);
      save();
      dialog.close();
      if(!allPackages().includes(searches.frames.packageId))searches.frames.packageId='';
      listShell();
      toast('分流规则已删除');
    };
    dialog.showModal();
  }

  function routeDrawer(params,options){
    if(!$('.gr-list'))listShell();
    locationFor(params);
    return gameDrawer(root,{...options,onClose:()=>locationFor()});
  }

  function frameEditor(current){
    const protectedRule=current===platformRule;
    const draft=current?structuredClone(current):{
      id:db.providerRouting.lastFrameId+1,name:'',packages:[],enabled:true,defaultAgent:'',rules:[]
    };
    const basic=`<label class="gr-label"><span><em>*</em> 规则名称</span><input name="name" value="${esc(draft.name)}" placeholder="请输入规则名称"></label>
      <div class="gr-label"><span>规则状态</span>${radiosForState(draft.enabled,protectedRule)}</div>
      <div class="gr-label gm-span"><label for="gr-packages"><em>*</em> 关联APPID</label><div data-packages aria-label="关联APPID"></div>
        ${protectedRule?'<span class="ac-hint">全平台兜底规则始终启用，固定关联 APPID 101。</span>':''}</div>`;
    const base=`<label class="gr-label"><span><em>*</em> 默认厂商</span>
      <select name="defaultAgent" aria-label="默认厂商">${agentChoices(draft.defaultAgent)}</select></label>
      <div class="ac-hint gr-base-note">用户未命中任何启用的规则时，进入默认厂商的游戏。</div>`;
    const rulesHead=`<div class="gr-rule-tools gm-span"><span>从上到下匹配，首条命中后停止。</span>
      <button class="gm-btn gr-add-rule" type="button" data-add-rule>${icon('plus')}添加分流规则</button></div>
      <div class="gm-span" data-rules></div>`;
    const panel=routeDrawer({editFrame:current?.id??'new'},{
      title:current?'编辑分流规则':'新增分流规则',meta:current?'规则ID　'+draft.id:'',
      content:`<form class="gm-editor gr-frame-editor" autocomplete="off" novalidate>
        <div class="gr-body ac-form">
          ${gameCard('基本信息',basic)}
          ${gameCard('基础配置',base,'gm-purple')}
          ${gameCard('厂商分流',rulesHead,'gm-blue')}
        </div>${saveBar}</form>`
    });

    const form=$('.gr-frame-editor'),error=$('.gm-error'),rules=$('[data-rules]');
    const input=mountPicker($('[data-packages]'),{multi:true,free:true,value:draft.packages,
      locked:!protectedRule&&draft.packages.includes(fallbackApp)?undefined:fallbackApp,
      placeholder:'选择 APPID，或输入后按回车',options:allPackages().map(value=>({value,label:value})),
      onChange:ids=>{draft.packages=ids;error.textContent='';}});
    input.id='gr-packages';
    form.oninput=()=>{error.textContent='';};

    function conditionHtml(c,j){
      const number=(name,label)=>`<div class="gr-amount" title="${c.metric==='ratio'?'累计提现 ÷ 累计充值 × 100%':c.metric==='net'?'累充 − 累计提现':metrics[c.metric]}">
        <input aria-label="${label}" data-key="${name}" type="number" step="any" ${c.metric==='net'?'':'min="0"'} placeholder="${label}" value="${esc(c[name])}">
        <span>${c.metric==='ratio'?'%':'₹'}</span></div>`;
      return `<div class="gr-condition" data-condition="${j}">
        <select data-key="metric" aria-label="用户条件 ${j+1}">${selectOptions([['','请选择条件'],...Object.entries(metrics)],c.metric,esc)}</select>
        ${c.metric?`<select data-key="op" aria-label="比较方式">${selectOptions(operators,c.op,esc)}</select>
          ${c.op==='between'?`${number('value','最小值')}<span>至</span>${number('max','最大值')}`:number('value','条件值')}`:''}
        <button type="button" class="gr-link gr-danger" data-act="remove" title="删除条件" aria-label="删除条件 ${j+1}">${icon('close')}</button>
      </div>`;
    }
    function ruleHtml(rule,i){
      return `<section class="gr-rule" data-rule="${i}">
        <header class="gr-section-head">
          <strong>分流规则 ${i+1}</strong>
          <label class="gr-switch"><input type="checkbox" aria-label="启用规则 ${i+1}" data-key="enabled" ${rule.enabled?'checked':''}><span></span>启用</label>
          <div class="gm-line gr-controls">
            <button type="button" data-act="up" class="gr-link" aria-label="上移" title="上移" ${i===0?'disabled':''}>${icon('up')}上移</button>
            <button type="button" data-act="down" class="gr-link" aria-label="下移" title="下移" ${i===draft.rules.length-1?'disabled':''}>${icon('down')}下移</button>
            <button type="button" data-act="delete" class="gr-link gr-danger" title="删除规则" aria-label="删除规则 ${i+1}">${icon('trash')}删除</button>
          </div>
        </header>
        <div class="gr-split">
          <div class="gr-conditions">
            <div class="gr-label-line"><span>用户条件</span>
              ${rule.conditions.length>1?`<div class="gm-radios gr-logic">
                <label><input name="match-${i}" data-key="match" type="radio" value="all" ${rule.match==='all'?'checked':''}>全部满足（且）</label>
                <label><input name="match-${i}" data-key="match" type="radio" value="any" ${rule.match==='any'?'checked':''}>任一满足（或）</label>
              </div>`:''}
            </div>
            ${rule.conditions.map(conditionHtml).join('')}
            <button type="button" data-act="add" class="gr-link gr-add">${icon('plus')}添加条件</button>
          </div>
          <label class="gr-label"><span>${changed('目标厂商')}</span><select data-key="agent" aria-label="分流规则 ${i+1} 目标厂商">${agentChoices(rule.agent)}</select></label>
        </div>
      </section>`;
    }
    function drawRules(focusSelector){
      const top=$('.gr-body').scrollTop;
      rules.innerHTML=draft.rules.map(ruleHtml).join('');
      $('.gr-body').scrollTop=top;
      if(focusSelector)rules.querySelector(focusSelector)?.scrollIntoView({block:'nearest'});
    }
    drawRules();
    $('[data-add-rule]').onclick=()=>{
      draft.rules.push(freshRule());
      drawRules(`[data-rule="${draft.rules.length-1}"]`);
    };
    rules.onclick=e=>{
      const btn=e.target.closest('[data-act]');
      if(!btn)return;
      error.textContent='';
      const i=Number(btn.closest('[data-rule]').dataset.rule);
      const rule=draft.rules[i],act=btn.dataset.act;
      const focus=`[data-rule="${i}"]`;
      if(act==='add'){
        rule.conditions.push(freshCondition());drawRules(focus+' .gr-add');
      } else if(act==='remove'){
        rule.conditions.splice(Number(btn.closest('[data-condition]').dataset.condition),1);
        if(!rule.conditions.length)rule.conditions.push(freshCondition());
        if(rule.conditions.length<2)rule.match='all';
        drawRules();
      } else if(act==='delete'){
        draft.rules.splice(i,1);drawRules();
      } else {
        const j=i+(act==='up'?-1:1);
        if(j<0||j>=draft.rules.length)return;
        [draft.rules[i],draft.rules[j]]=[draft.rules[j],draft.rules[i]];
        drawRules(`[data-rule="${j}"]`);
      }
    };
    rules.oninput=e=>{
      const key=e.target.dataset.key;
      if(key!=='value'&&key!=='max')return;
      const rule=draft.rules[Number(e.target.closest('[data-rule]').dataset.rule)];
      rule.conditions[Number(e.target.closest('[data-condition]').dataset.condition)][key]=e.target.value;
      error.textContent='';
    };
    rules.onchange=e=>{
      const key=e.target.dataset.key;
      if(!key)return;
      const i=Number(e.target.closest('[data-rule]').dataset.rule);
      const rule=draft.rules[i];
      error.textContent='';
      if(key==='enabled'){rule.enabled=e.target.checked;return;}
      if(key==='match'||key==='agent'){rule[key]=e.target.value;return;}
      if(key==='metric'||key==='op'){
        const line=e.target.closest('[data-condition]'),j=Number(line.dataset.condition);
        const c=rule.conditions[j];
        if(key==='metric')Object.assign(c,freshCondition(),{metric:e.target.value});
        else {c.op=e.target.value;c.max='';}
        line.outerHTML=conditionHtml(c,j);
        const updated=rules.querySelector(`[data-rule="${i}"] [data-condition="${j}"]`);
        updated.querySelector('[data-key=value]')?.focus({preventScroll:true});
        updated.scrollIntoView({block:'nearest'});
      }
    };
    function invalid(selector,message){
      error.textContent=message;
      const el=form.querySelector(selector);
      el?.scrollIntoView({block:'nearest'});el?.focus({preventScroll:true});
    }
    form.onsubmit=e=>{
      e.preventDefault();error.textContent='';
      const saved=structuredClone(draft);
      saved.name=form.elements.name.value.trim();
      saved.defaultAgent=form.elements.defaultAgent.value;
      saved.enabled=protectedRule||form.elements.state.value==='on';
      if(!saved.name)return invalid('[name=name]','请输入规则名称');
      if(!saved.packages.length)return invalid('#gr-packages','请至少选择一个 APPID');
      if(saved.packages.includes(fallbackApp)!==protectedRule)return invalid('#gr-packages','APPID 101 固定关联全平台兜底规则');
      const conflict=packageConflict(frames,saved);
      if(conflict)return invalid('#gr-packages',conflict);
      if(!saved.defaultAgent)return invalid('[name=defaultAgent]','请选择默认厂商');
      for(const [i,rule] of saved.rules.entries()){
        const scope=`[data-rule="${i}"] `;
        const name=`分流规则 ${i+1}`;
        if(!rule.agent)return invalid(scope+'[data-key=agent]',name+' 请选择目标厂商');
        for(const [j,c] of rule.conditions.entries()){
          const path=scope+`[data-condition="${j}"] `;
          if(!c.metric)return invalid(path+'[data-key=metric]',name+' 请选择用户条件');
          for(const key of c.op==='between'?['value','max']:['value']){
            if(c[key]===''||!Number.isFinite(Number(c[key])))return invalid(path+`[data-key="${key}"]`,name+' 请填写条件数值');
            c[key]=Number(c[key]);
            if(c.metric!=='net' && c[key]<0)return invalid(path+`[data-key="${key}"]`,metrics[c.metric]+'不能为负数');
          }
          if(c.op==='between'&&c.value>c.max)return invalid(path+'[data-key=max]','区间最大值不能小于最小值');
          if(c.op!=='between')delete c.max;
        }
      }
      if(current)Object.assign(current,saved);
      else {
        saved.created=stamp();
        db.providerRouting.lastFrameId=saved.id;
        frames.splice(1,0,saved);
        delete searches.frames;
      }
      persist(current||saved);panel.dismiss();listShell();toast('分流规则已保存');
    };
  }

  function mappingEditor(current){
    const saved=current&&byEntryId.get(current.id);
    const existing=saved&&entryMappings.has(saved.id);
    const source=`<div class="gr-label"><span><em>*</em> ${changed('游戏入口ID')}</span><div data-source aria-label="游戏入口ID"></div></div>
      <div class="gr-label"><span>入口状态</span><div data-state>—</div></div>`;
    const mapping=`<div data-unselected class="gm-span ac-hint">请先选择已保存的游戏入口</div>
      <div data-assigned class="gm-span" hidden>
        <div class="ac-hint">同一入口下，每个厂商对应一个游戏ID。</div>
        <div class="gr-map">
          <div class="gr-map-line gr-map-head"><span>游戏厂商</span><span>${changed('游戏ID / 游戏名称')}</span><span>可用状态</span><span>操作</span></div>
          <div data-mappings></div>
          <button type="button" class="gr-link gr-add-map" data-add-map>${icon('plus')}添加厂商</button>
        </div>
      </div>`;
    const panel=routeDrawer({editEntry:saved?.id??'new'},{
      title:(existing?'编辑':'新增')+'游戏映射',
      extra:'<button type="button" class="gm-btn" data-catalog>游戏入口配置</button>',
      content:`<form class="gm-editor gr-entry-editor" autocomplete="off" novalidate>
        <div class="gr-body ac-form">
          ${mappingNote}
          ${gameCard('游戏入口',source)}
          ${gameCard('厂商与游戏ID',mapping,'gm-blue')}
        </div>${saveBar}</form>`
    });
    const form=$('.gr-entry-editor'),error=form.querySelector('.gm-error'),box=$('[data-mappings]');
    let entry,rows=[];
    panel.drawer.querySelector('[data-catalog]').onclick=()=>{location.hash='menu=m8-14';};

    function selectEntry(e){
      entry=e;error.textContent='';
      $('[data-state]').innerHTML=e?statusTag(e):'—';
      $('[data-unselected]').hidden=!!entry;
      $('[data-assigned]').hidden=!entry;
      form.querySelector('[type=submit]').disabled=!entry;
      rows=entry?structuredClone(linkedGames(e.id)):[];
      if(entry&&!rows.length)rows.push({agent:'',gameId:''});
      draw();
    }
    if(saved)$('[data-source]').innerHTML=`<div class="gr-key" data-entry-id>${esc(entryTitle(saved))}</div>`;
    else {
      const options=catalog.filter(e=>!entryMappings.has(e.id)).map(e=>({value:e.id,label:entryTitle(e)}));
      if(options.length)mountPicker($('[data-source]'),{options,placeholder:'搜索未配置映射的入口ID或名称',onChange:id=>selectEntry(byEntryId.get(id))});
      else {
        $('[data-source]').textContent='暂无未配置映射的入口';
        $('[data-unselected]').innerHTML='请先在游戏入口配置中保存入口，或返回映射配置编辑已有记录。 <button type="button" class="gr-link" data-first>新增游戏入口</button>';
        $('[data-first]').onclick=()=>{location.hash='menu=m8-14&create=1';};
      }
    }
    function draw(){
      box.innerHTML=rows.map((r,i)=>`<div class="gr-map-line" data-map="${i}">
        <select aria-label="游戏厂商 ${i+1}" data-agent>${agentChoices(r.agent)}</select>
        <div data-game aria-label="关联游戏 ${i+1}"></div>
        <div data-available></div>
        <button type="button" class="gr-link gr-danger" data-remove-map aria-label="移除厂商 ${i+1}">${icon('trash')}移除</button>
      </div>`).join('');
      box.querySelectorAll('[data-map]').forEach((line,i)=>{
        const row=rows[i],agent=line.querySelector('select');
        const availability=()=>{
          const problem=gameProblem(row);
          line.querySelector('[data-available]').innerHTML=!row.gameId?'—':
            `<span class="gm-tag ${problem?'pending':'ok'}">${problem||'可用'}</span>`;
        };
        const setChoices=()=>{
          const choices=gameOptions.filter(g=>g.agent===row.agent);
          const input=mountPicker(line.querySelector('[data-game]'),{
            options:choices,value:row.gameId,placeholder:!row.agent?'请先选择游戏厂商':choices.length?'搜索游戏ID / 名称':'该厂商暂无游戏',
            onChange:id=>{row.gameId=id;error.textContent='';availability();}
          });
          input.disabled=!row.agent;
          availability();
        };
        agent.onchange=()=>{
          row.agent=agent.value;row.gameId='';error.textContent='';setChoices();
        };
        setChoices();
        line.querySelector('[data-remove-map]').onclick=()=>{
          rows.splice(i,1);error.textContent='';draw();
        };
      });
    }
    selectEntry(saved);
    $('[data-add-map]').onclick=()=>{
      rows.push({agent:'',gameId:''});error.textContent='';draw();
      box.lastElementChild.querySelector('select').focus();
    };
    const invalid=(sel,text)=>{error.textContent=text;$(sel)?.focus();};
    form.onsubmit=e=>{
      e.preventDefault();
      if(!entry||!byEntryId.has(entry.id))return invalid('[data-source] input','请选择已保存的游戏入口');
      if(!rows.length)return invalid('[data-add-map]','请至少关联一个厂商');
      const seen=new Set();
      for(const [i,r] of rows.entries()){
        const sel=`[data-map="${i}"] `;
        if(!r.agent)return invalid(sel+'select','请选择游戏厂商');
        if(seen.has(r.agent))return invalid(sel+'select',`同一入口下，${r.agent} 只能关联一个游戏ID`);
        seen.add(r.agent);
        if(games.get(r.gameId)?.agent!==r.agent)return invalid(sel+'input',`请选择 ${r.agent} 的游戏ID`);
      }

      const updated=stamp();
      for(let i=mappings.length-1;i>=0;i--)if(mappings[i].entryId===entry.id)mappings.splice(i,1);
      mappings.unshift(...rows.map(({agent,gameId})=>({entryId:entry.id,agent,gameId,updated})));
      indexMappings();save();delete searches.entries;
      panel.dismiss();listShell();toast('游戏映射已保存');
    };
  }

  function preview(frame,entryId,pkg){
    const initial=entryId||catalog[0]?.id;
    const linkedPackages=[...db.labelLinks,...db.categoryLinks]
      .filter(r=>r.type==='游戏入口'&&r.typeValue===initial)
      .flatMap(r=>r.pkg==='all'?['101']:packageIds(r.pkg));
    const packageId=pkg||frame?.packages[0]||(linkedPackages.includes('101')?'101':linkedPackages[0])||'101';
    const options=catalog.map(e=>[e.id,entryTitle(e)+(e.status==='开启'?'':' · '+e.status)]);
    if(entryId&&!byEntryId.has(entryId))options.unshift([entryId,entryId+' · 未配置']);
    const entryOptions=options.length?selectOptions(options,initial,esc):'<option value="">暂无游戏入口</option>';
    const amount=(name,label)=>`<label class="gr-label">${label}<span class="gr-currency"><i>₹</i><input type="number" step="0.01" min="0" value="0" name="${name}" required></span></label>`;
    const fromCatalog=params.has('fromCatalog');
    const origin=params.get('fromLink');
    const fromLink=['m8-8','m8-9'].includes(origin)?origin:undefined;
    const previewParams={preview:1,fromCatalog:fromCatalog?1:undefined,fromLink};
    mount(`<section class="gr-panel">
      <header class="gm-bar"><div class="gm-line">${backBtn(fromLink?'关联列表':fromCatalog?'入口列表':isMapping?'游戏映射配置':'分流规则')}<strong>分流预览</strong></div>${mappingNote}</header>
      <div class="gr-body"><div class="gr-preview gr-width">
        <form class="gr-sim" autocomplete="off">
          <h3>模拟用户</h3>
          <label class="gr-label">用户包ID<input name="pkg" type="text" inputmode="numeric" pattern="[1-9][0-9]*" list="gr-packs" value="${esc(packageId)}" required></label>
          <datalist id="gr-packs">${allPackages().map(id=>`<option value="${esc(id)}"></option>`).join('')}</datalist>
          <label class="gr-label">游戏入口<select name="entryId" required>${entryOptions}</select></label>
          ${amount('deposit','累充') + amount('withdraw','累计提现') + amount('balance','余额')}
          <button class="gm-btn primary" type="submit">${icon('preview')}模拟进入</button>
        </form>
        <div class="gr-outcome" aria-live="polite"></div>
      </div></div>
    </section>`,previewParams);
    $('[data-back]').onclick=()=>{if(fromLink||fromCatalog)location.hash='menu='+(fromLink||'m8-14');else listShell();};
    const form=$('.gr-sim'), result=$('.gr-outcome');
    const show=()=>{
      const input=Object.fromEntries(new FormData(form));
      locationFor({...previewParams,pkg:input.pkg,entry:input.entryId});
      const hit=resolveEntry(frames,byEntryId.get(Number(input.entryId)),mappings,input.pkg,input,gameProblem);
      const {frame,entry,source,ruleIndex,agent,actualAgent,gameId,attempts,error}=hit;
      const rule=frame?.rules[ruleIndex], game=games.get(gameId);
      const why=!agent?'未执行':rule?`分流规则 ${ruleIndex+1}`:'基础配置';
      const data=userMetrics(input),fallback=attempts.length>1;
      const steps=attempts.map((a,i)=>`<span>${i?'默认厂商 ':''}${esc(a.agent)}${a.problem?' · '+a.problem:' · 可用'}</span>`).join(icon('arrow'));
      const statuses=entry?linkedGames(entry.id).map(m=>{
        const problem=gameProblem(m);
        const actual=m.agent===actualAgent&&m.gameId===gameId;
        return `<tr class="${actual?'gr-current':''}"><td>${esc(m.agent)}</td><td>${m.gameId}</td><td>${esc(games.get(m.gameId)?.name||'—')}</td>
          <td>${actual?'已选用':problem||'可用'}</td></tr>`;
      }).join(''):'';
      const slots=entry&&placements(entry.id,input.pkg);
      result.innerHTML=`${entry?`<div class="gr-slot"><strong>${esc(entry.name)}</strong><span>入口ID　${entry.id}</span>
          ${slots.labels||slots.categories
            ?`<span>标签　${esc(slots.labels||'未关联')}</span><span>展示分类　${esc(slots.categories||'未关联')}</span>`
            :'<span>当前包未关联此入口，仅模拟分流</span>'}</div>`:''}
        <section class="gr-verdict ${error?'gr-fail':''}">
        ${entry?entryImage(entry,true):''}
        <div><small>${error?'无法进入':fallback?'回退到默认厂商':'实际进入'}</small>
          <h3>${esc(error||game?.name)}</h3>
          ${game?`<strong data-actual-agent>${esc(actualAgent)}</strong><span class="gr-uid" data-gameuid="${game.id}">游戏ID　${game.id}</span>`:''}
        </div></section>
        <div class="gr-track">
          <div><small>匹配规则</small><strong data-resolved-frame>${esc(frame?.name||'—')}</strong><span>${source}</span></div>
          ${icon('arrow')}
          <div><small>命中配置</small><strong data-reason>${why}</strong><span>${rule?esc(ruleText(rule)):agent?'全量用户':'—'}</span></div>
          ${icon('arrow')}
          <div><small>命中厂商</small><strong data-hit-agent>${esc(agent||'—')}</strong><span>${esc(attempts[0]?.problem||'')}</span></div>
        </div>
        ${(fallback||error)&&steps?`<div class="gr-warning">${steps}</div>`:''}
        ${statuses?`<div class="gr-heading"><strong>游戏映射配置</strong><span>入口ID　${entry.id}</span></div>
          <div class="gm-scroll"><table class="gm-table"><thead><tr><th>游戏厂商</th><th>游戏ID</th><th>游戏名称</th><th>状态</th></tr></thead><tbody>${statuses}</tbody></table></div>`:entry?`<div class="gr-note">入口 ${entry.id} 暂未关联厂商。 <button type="button" data-setup class="gr-link">配置游戏映射</button></div>`:''}
        ${frame?.rules.some(r=>r.enabled&&r.conditions.some(c=>c.metric==='ratio'||c.metric==='net'))?
          `<div class="gr-note">充提差　₹${data.net}　　提充比　${data.ratio==null?'累计充值为 0，提充比条件不命中':Number(data.ratio.toFixed(4))+'%'}</div>`:''}`;
      if($('[data-setup]'))$('[data-setup]').onclick=()=>{location.hash='menu=m8-15&editEntry='+entry.id;};
    };
    form.oninput=()=>{result.innerHTML='<div class="gr-wait">点击「模拟进入」查看本次结果</div>';};
    form.onsubmit=e=>{e.preventDefault();show();};
    show();
  }

  const frameId=Number(params.get('editFrame')||params.get('frame'));
  const frame=frames.find(f=>f.id===frameId);
  if(root.dataset.kind==='gameEntries'){
    const row=byEntryId.get(Number(params.get('edit')));
    const source=!row&&byEntryId.get(Number(params.get('copy')));
    catalogList(row,params.has('create'),source);
  }
  else if(params.has('preview'))preview(frame,Number(params.get('entry')),params.get('pkg'));
  else if(isMapping&&params.has('editEntry'))mappingEditor(byEntryId.get(Number(params.get('editEntry'))));
  else if(isFrame&&(params.has('editFrame')||frame))frameEditor(frame);
  else listShell();
};

function packageFrame(frames,pkg) {
  const owns=id=>frames.find(f=>f.enabled && f.packages.includes(id));
  const direct=owns(String(pkg)),frame=direct||owns(fallbackApp);
  return {frame,source:direct?'独立配置':frame?'101 兜底':'无可用分流规则'};
}
// 预览使用本次输入的用户数据，不读写游戏记录。比值以百分数表示，展示端单独处理小数位。
function userMetrics(user) {
  const number = x => x == null || String(x).trim() === '' || !Number.isFinite(Number(x)) ? null : Number(x);
  const deposit = number(user.deposit), withdraw = number(user.withdraw), balance = number(user.balance);
  if (deposit === null || withdraw === null) return {deposit, balance, net:null, ratio:null};
  // 按输入的小数位统一单位，避免 0.3 - 0.1 变成 0.19999999999999998。
  const places = n => {
    const [digits, exponent = 0] = String(n).split('e');
    return Math.max(0, (digits.split('.')[1] || '').length - Number(exponent));
  };
  const scale = 10 ** Math.max(places(deposit), places(withdraw));
  const paid = Math.round(deposit * scale), drawn = Math.round(withdraw * scale);
  const net = (paid - drawn) / scale;
  const ratio = paid === 0 ? null : drawn * 100 / paid;
  return {deposit, balance, net, ratio};
}

// 先按包和用户条件选择游戏厂商。入口 ID 仅用于第二步，绝不按名称或三方 ID 查找。
function resolveEntry(frames, entry, mappings, pkg, user, gameProblem) {
  const {frame,source}=packageFrame(frames,pkg);
  const result={frame,entry,source,ruleIndex:-1,agent:'',actualAgent:'',gameId:null,attempts:[]};
  if(!frame)return {...result,error:'当前包和 101 均未配置可用分流规则'};
  if(!entry || entry.status!=='开启')return {...result,error:entry?'该游戏入口已关闭':'未配置游戏入口'};
  const metrics = userMetrics(user);
  function matches({metric, op, value, max}) {
    const actual = metrics[metric];
    if (!Number.isFinite(actual) || !Number.isFinite(value)) return false;
    switch (op) {
      case '>=': return actual >= value;
      case '>': return actual > value;
      case '=': return actual === value;
      case '<': return actual < value;
      case '<=': return actual <= value;
      case 'between': return actual >= value && Number.isFinite(max) && actual <= max;
      default: return false;
    }
  }


  result.ruleIndex=frame.rules.findIndex(rule=>rule.enabled && rule.conditions.length &&
    (rule.match==='any'?rule.conditions.some(matches):rule.conditions.every(matches)));
  result.agent=frame.rules[result.ruleIndex]?.agent || frame.defaultAgent;
  // 缺映射时只试本规则默认厂商，不能再匹配其他规则或串到 101。
  for(const agent of new Set([result.agent,frame.defaultAgent])){
    const mapping=mappings.find(m=>m.entryId===entry.id&&m.agent===agent);
    const problem=gameProblem(mapping);
    result.attempts.push({agent,problem});
    if(!problem)return {...result,actualAgent:agent,gameId:mapping.gameId};
  }
  return {...result,error:'未配置可用游戏，请检查默认厂商的游戏ID'};
}

const style=document.createElement("style");
style.textContent=`
.gm.gr{background:#fff;--line:#e3e9f2;--muted:#667893;--ink:#182e4a;--accent:#2265d4;color:#334963;font-size:14px;border:1px solid var(--line);border-radius:10px;box-shadow:0 2px 5px #263f6606;container-type:inline-size;container-name:routing}
.gr .gr-list,.gr .gr-panel{display:flex;flex-direction:column;min-height:0;flex:1;overflow:hidden}
.gm.gr:has(.gr-list){height:fit-content;max-height:100%}
.gr .gr-list{min-height:0;height:auto;flex:0 1 auto}
.gr .gr-list .gm-scroll{flex:1 1 auto;min-height:115px}
.gr :is(input:not([type=checkbox],[type=radio]),select),.gr .gm-btn,.gr .gr-picker{border-radius:6px;min-height:36px;font-size:14px}
.gr .gr-picker .gr-picker-input[type=text]{min-height:25px}
.gr .gm-btn.primary{box-shadow:0 2px 3px #215bbe1a}
.gr .gm-bar{min-height:68px;padding:14px 24px;background:white;gap:15px}
.gr .gm-bar strong,.gr h3{margin:0;font-size:17px;font-weight:600;color:var(--ink)}
.gr .gm-bar .gm-line{gap:12px}
.gr .gm-bar [data-back]:not([data-close]){border:none;border-right:1px solid var(--line);border-radius:0;padding-left:0;color:var(--muted)}
.gr .gm-table{font-size:14px;color:#324864}
.gr .gm-table th{background:#f6f8fc;color:#62738e;font-weight:500;font-size:13px;padding:13px 15px}
.gr .gm-table :is(th,td):first-child:not(.gr-subrow td){padding-left:24px}
.gr .gr-list .gm-table td{padding:18px 15px;border-color:#e9eef5}
.gr .gr-entries .gm-table td{padding-block:12px}
.gr .gr-list .gm-table .gm-actions{width:1%;padding-inline:12px}
.gr .gr-list .gm-table .gm-actions button{font-size:13px;padding-inline:8px}
.gr .gm-table td small,.gr-id{display:block;color:var(--muted);font-size:12px;margin-top:4px;font-weight:400}
.gr .gr-list .gm-col-name{max-width:210px;overflow-wrap:anywhere;white-space:normal}
.gr .gr-list strong{font-weight:600;color:var(--ink)}
.gr .gr-frames .gm-table td{padding-block:12px}
.gr .gr-frames .gm-table .gr-apps{max-width:210px;white-space:normal;overflow-wrap:anywhere}
#page .gr-frames .gm-table tr.gr-fallback>td{background:#edf0f4}
.gr .gr-frames .gm-actions [data-delete-frame]:hover{background:#fff2f3}
.gr .gm-tag{display:inline-flex;align-items:center;gap:6px;font-size:13px;background:none;padding:0}
.gr .gm-tag:before{content:'';width:7px;height:7px;border-radius:50%;background:currentColor}
.gr .gm-tag.ok:before{background:#1db385}
.gr .gr-new{padding:1px 5px;border:1px dashed #f0a9ac;border-radius:4px;background:#fff6f6;color:inherit}
.gr .gm-foot{padding:15px 22px;font-size:13px}
.gr .gm-foot .gm-btn,.gr .gm-foot select{min-height:31px;font-size:13px}
.gr .gm-save{padding:15px 25px;gap:12px}
.gr .gm-save button{min-width:82px}
.gr .gr-body{overflow:auto;min-height:0;flex:1;background:#fff;padding:24px 28px 32px}
.gr .gr-width{max-width:1260px;margin:0 auto;min-width:0}
.gr .gr-key{min-height:36px;display:flex;align-items:center;gap:12px;font-size:16px;color:var(--ink);font-weight:600}
.gr .gr-key small{font-size:12px;font-weight:400;color:var(--muted)}
.gr .gr-label{display:flex;flex-direction:column;min-width:0;gap:8px;font-size:14px;font-weight:550;color:#324763}
.gr .gr-label em{color:#cd3847;font-style:normal}
#page .gr-catalog-editor .gm-group .gr-label input[aria-invalid="true"]{border-color:#d65260}
#page .gr-catalog-editor .gm-group .gr-label input[aria-invalid="true"]:focus{box-shadow:0 0 0 3px #d6526026}
.gr .gr-label>div{font-weight:400}
.gr .gr-heading{display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px;margin:16px 0 12px}
.gr .gr-heading strong{font-size:17px;font-weight:600;color:var(--ink)}
.gr .gr-heading span,.gr .gr-note{color:var(--muted);font-size:13px;line-height:1.6}
.gr .gr-link{background:none;padding:2px 0;border:none;font-size:13px;font-weight:500;color:var(--accent);display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.gr .gr-link:hover{color:#1550a8}
.gr .gr-danger{color:#bc4550}
.gr .gr-danger:hover{color:#c12035}
.gr .gr-link:disabled{color:#b5c0cf;cursor:default}
.gr .gr-label-line{min-height:21px;line-height:21px;font-weight:550;margin-bottom:8px}
.gr .gr-logic{min-height:21px;font-size:13px}
.gr .gr-amount span{position:absolute;right:11px;top:8px;color:var(--muted);pointer-events:none}
.gr input::-webkit-inner-spin-button,.gr input::-webkit-outer-spin-button{appearance:none}
.gr .gr-conditions:not(:has(.gr-condition + .gr-condition)) .gr-condition:not(:has(.gr-amount)) .gr-danger{display:none}
.gr .gr-add-rule{margin-left:auto;color:var(--accent);border-color:#bfd5f6;min-height:34px}
.gr .gr-switch{display:inline-flex;align-items:center;gap:7px;color:var(--muted);font-size:13px;cursor:pointer;position:relative}
.gr .gr-switch input{position:absolute;opacity:0}
.gr .gr-switch span{width:30px;height:17px;border-radius:12px;background:#bac5d5;transition:background .15s}
.gr .gr-switch input:checked+span{background:var(--accent)}
.gr .gr-switch input:focus-visible+span{outline:2px solid #b6d5ff;outline-offset:2px}
.gr .gr-switch span:before{content:'';display:block;border-radius:100%;width:13px;height:13px;background:white;margin:2px;transition:transform .15s}
.gr .gr-switch input:checked+span:before{transform:translateX(13px)}
.gr .gm-toast{max-width:90vw}


.gr .gr-preview{display:grid;grid-template-columns:minmax(250px,29%) minmax(0,1fr);gap:32px;align-items:start}
.gr .gr-sim{display:grid;gap:17px;background:#f7f9fc;border:1px solid var(--line);border-radius:10px;padding:22px}
.gr .gr-sim button{margin-top:6px;height:40px}
.gr .gr-sim input[type=number]{padding-left:28px}
.gr .gr-currency{position:relative}
.gr .gr-currency i{position:absolute;top:7px;left:11px;font-style:normal;color:var(--muted)}
.gr .gr-outcome{min-width:0}
.gr .gr-verdict{display:flex;align-items:center;gap:19px;padding:22px 24px;background:#edf6ff;border:1px solid #d8e9fc;border-radius:10px;color:#1e569d;overflow-wrap:anywhere}
.gr .gr-fail{background:#fff6ec;color:#9b5d12;border-color:#f6dfbf}
.gr .gr-verdict h3{font-size:21px;margin:3px 0 7px}
.gr .gr-verdict small,.gr .gr-track small{font-size:13px}
.gr .gr-verdict .gm-pic{width:82px;height:82px;border-radius:14px;flex:none}
.gr .gr-uid{border-left:1px solid #c6daef;margin-left:15px;padding-left:15px}
.gr .gr-track{display:grid;grid-template-columns:1fr 32px 1fr 32px 1fr;align-items:start;gap:10px;padding:24px 4px;border-bottom:1px solid var(--line)}
.gr .gr-track>div{display:grid;gap:6px;overflow-wrap:anywhere}
.gr .gr-track strong{font-size:16px;color:var(--ink)}
.gr .gr-track svg{color:#83a0c5;margin-top:30px}
.gr .gr-track span,.gr .gr-track small{color:var(--muted);font-size:13px}
.gr .gr-warning{margin-top:16px;background:#fff8ed;padding:11px 14px;color:#94550b;border-radius:6px}
.gr .gr-current td{color:#195aac;background:#eff6ff;font-weight:550}
.gr .gr-note{margin-top:15px}
.gr .gr-mapping-note{margin:0 auto 0 0;padding:5px 10px;font-size:13px;line-height:1.6}
.gr .gr-entry-editor .gr-mapping-note{align-self:stretch;margin:0;padding:9px 14px}
.gr .gr-wait{padding:35px;text-align:center;color:var(--muted);background:#f7f9fc;border-radius:9px}
@container routing (max-width:1150px){
  .gr .gm-bar,.gr .gr-body{padding-inline:18px}
  .gr .gr-list .gm-table :is(th,td),.gr .gr-list .gm-table .gm-actions{padding-inline:9px;font-size:13px}
  .gr .gr-list .gm-table :is(th,td):first-child:not(.gr-subrow td){padding-left:16px}
  .gr .gr-list .gm-table .gm-actions button{padding-inline:5px}
  .gr .gr-preview{gap:18px}
  .gr .gr-sim{padding:17px}
  .gr .gr-track{gap:6px}
}
@container routing (max-width:910px){
  .gr .gr-preview{grid-template-columns:minmax(0,1fr)}
  .gr .gr-sim{grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
  .gr .gr-sim h3{grid-column:1/-1}
  .gr .gr-sim button{align-self:end;height:36px}
  .gr .gr-sim .gr-label:has(select){grid-column:span 2}
  .gr .gr-sim button{grid-column:1/-1;justify-self:end;min-width:140px}
  .gr .gm-foot{padding:12px}
}
@container routing (max-width:760px){
  .gr .gr-list{min-height:560px}
  .gr .gm-bar{gap:12px;padding:14px}
  .gr .gr-list .gm-table .gm-actions{position:static;box-shadow:none}
  .gr .gr-body{padding:16px}
  .gr .gr-section-head{gap:10px}
  .gr .gr-controls{gap:10px}
  .gr .gm-foot .gm-line{flex-wrap:wrap}
}
@container routing (max-width:520px){
  .gr .gm-bar .gm-line,.gr .gr-controls{gap:9px}
  .gr .gr-heading{margin-top:16px}
  .gr .gr-add-rule{margin:4px 0 0;width:100%}
  .gr .gr-sim{grid-template-columns:1fr 1fr}
  .gr .gr-sim .gr-label:has(select){grid-column:1/-1;grid-row:2}
  .gr .gr-sim button{width:100%}
  .gr .gr-track{grid-template-columns:minmax(0,1fr);gap:15px}
  .gr .gr-track>div{display:flex;align-items:baseline;flex-wrap:wrap;gap:12px}
  .gr .gr-track svg{display:none}
  .gr .gr-verdict{padding:14px;gap:12px}
  .gr .gr-verdict h3{font-size:17px}
  .gr .gr-verdict .gm-pic{width:54px;height:54px}
  .gr .gr-uid{display:block;border:0;margin:2px 0 0;padding:0}
  .gr .gr-id{display:none}
  .gr .gm-save{padding:12px}
}


@container routing (max-width:760px){
  .gr .gr-list{min-height:0}
}

.gr .admin-filters :is([data-create],[data-new-frame],[data-new-entry]){margin-inline-start:auto}
.gr .gr-catalog .gm-table td{padding-block:11px}
.gr .gr-catalog .gm-thumb .gm-pic{width:34px;height:34px;border-radius:5px;font-size:12px}
.gr .gr-catalog td.gr-date{font-size:13px;color:#52647c}
.gr .gr-catalog .gm-actions [data-delete]:hover{background:#fff2f3}
.gr .gr-delete-entry .gr-delete-body{padding:22px 24px;overflow-wrap:anywhere}
.gr .gr-delete-entry p{margin:12px 0 0;line-height:1.7}
.gr .gr-delete-entry label{display:flex;align-items:center;gap:8px;margin-top:18px}
.gr .gr-delete-entry .gm-btn[data-confirm-delete]{background:#c73746;border-color:#c73746;color:white}
.gr .gr-delete-entry .gm-btn[data-confirm-delete]:hover:not(:disabled){background:#ad2e3c;border-color:#ad2e3c}
@container routing (max-width:1150px){
  .gr .gr-catalog td.gr-date{white-space:normal;max-width:113px;min-width:97px}
}
.gr .gr-slot{display:flex;align-items:center;gap:8px 16px;flex-wrap:wrap;font-size:13px;color:var(--muted);overflow-wrap:anywhere;padding:3px 0 16px}
.gr .gr-slot strong{font-size:16px;color:var(--ink)}
@container routing (min-width:820px){
  .gr-list .admin-filters .users-field{flex:1 1 130px;max-width:256px}
}
@container routing (min-width:1020px){
  .gr-entries .admin-filters .users-field{flex-basis:100px}
}
@container routing (max-width:1019px){
  .gr-entries .admin-filters .users-field{flex:none;width:calc((100% - 80px)/6)}
}
@container routing (max-width:779px){
  .gr-entries .admin-filters .users-field{flex:none;width:calc((100% - 32px)/3)}
}
@container routing (max-width:540px){
  .gr-entries .admin-filters .users-field{width:calc((100% - 16px)/2)}
}
@container routing (max-width:939px){
  .gr-frames .admin-filters .users-field{flex:none;width:calc((100% - 16px)/2);max-width:none}
}
@container routing (max-width:819px){
  .gr-catalog .admin-filters .users-field{width:calc((100% - 32px)/3)}
}
@container routing (max-width:540px){
  .gr-catalog .admin-filters .users-field{width:calc((100% - 16px)/2)}
  .gr-catalog .admin-filters .users-field:has(select){width:100%}
}
@container routing (max-width:340px){
  .gr-list .users-filters.admin-filters{padding:12px}
  .gr-list .admin-filters .users-grid{gap:12px 8px}
  .gr-list .admin-filters .users-search{gap:6px}
  .gr-list .admin-filters .users-search button{min-width:54px;padding-inline:6px}
  .gr-list .admin-filters :is([data-create],[data-new-frame],[data-new-entry]){padding-inline:7px;font-size:13px;gap:4px}
}
@container routing (max-width:600px){
  .gr .gm-bar .gr-key{font-size:13px}
  .gr .gm-bar .gm-btn{padding:0 8px;font-size:13px}
}

.gr .gr-base-note{align-self:center}
.gr .gr-rule-tools{display:flex;align-items:center;flex-wrap:wrap;gap:10px;color:#64748b}
.gr .gm-group [data-rules]:empty{display:none}
.gr .gr-rule{background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:16px}
.gr .gr-rule+.gr-rule{margin-top:14px}
.gr .gr-rule:has(.gr-switch input:not(:checked)){background:#f8fafc}
.gr .gr-section-head,.gr .gr-section-head strong,.gr .gr-label-line,.gr .gr-warning{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.gr .gr-section-head{padding-bottom:12px;border-bottom:1px solid #e7ecf3;margin-bottom:14px}
.gr .gr-section-head strong{gap:6px;font-size:14px;color:#285889}
.gr .gr-controls{margin-left:auto}
.gr .gr-split{display:grid;gap:14px;grid-template-columns:minmax(0,1fr)}
.gr .gr-split>.gr-label{width:calc(50% - 9px)}
.gr .gr-conditions .gr-condition{display:grid;grid-template-columns:1.25fr 1fr 1fr 24px;gap:8px;align-items:center;margin-bottom:9px}
.gr .gr-conditions .gr-condition:has([data-key=max]){grid-template-columns:1.25fr 1fr 1fr auto 1fr 24px}
.gr .gr-conditions .gr-condition .gr-danger{grid-column:-2}
.gr .gr-conditions .gr-amount{position:relative;min-width:0}
.gr .gm-group .gr-amount input[type=number]{padding-right:26px;appearance:textfield}
.gr .gr-condition .gr-danger{color:#8293ab;justify-content:center;width:24px;height:26px;border-radius:5px}
.gr .gr-condition .gr-danger:hover{background:#fff0f2;color:#b43340}
.gr .gr-entry-editor [data-state]{min-height:36px;display:flex;align-items:center}
.gr .gr-entry-editor .gr-key{font-size:14px;overflow-wrap:anywhere}
.gr .gr-map{border:1px solid var(--line);border-radius:6px;margin-top:12px}
.gr .gr-map-line{display:grid;align-items:center;grid-template-columns:22% minmax(0,1fr) 72px 54px;gap:12px;padding:12px 14px;border-bottom:1px solid var(--line)}
.gr .gr-map-head{background:#f8fafc;border-radius:6px 6px 0 0;color:#475569;font-weight:600}
.gr .gr-add-map{padding:13px 14px}
@container entry-drawer (max-width:600px){
  .gr .gr-map-head{display:none}
  .gr .gr-map-line[data-map]{grid-template-columns:minmax(0,1fr) auto;padding:12px}
  .gr .gr-map-line select,.gr .gr-map-line [data-game]{grid-column:1/-1}
  .gr .gr-rule{padding:12px}
  .gr .gr-split>.gr-label{width:100%}
  .gr .gr-section-head .gr-controls{gap:10px}
  .gr .gr-conditions .gr-condition,.gr .gr-conditions .gr-condition:has([data-key=max]){grid-template-columns:minmax(0,1fr) minmax(0,1fr) 24px}
  .gr .gr-condition .gr-danger{grid-row:1}
  .gr .gr-condition>span{display:none}
  .gr .gr-condition .gr-amount:only-of-type{grid-column:1/3}
}

`;
document.head.append(style);
})();
