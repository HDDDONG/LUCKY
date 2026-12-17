// 活动管理和游戏入口共用筛选栏。每个字段独立提交，页面负责匹配和分页。
(() => {
  'use strict';
  const style=document.createElement('style');
  style.textContent=`
    .users-filters.admin-filters{padding:16px;flex-shrink:0;max-height:56%;overflow:auto;border-bottom:1px solid #edf0f4;color:#4c596a;font-size:13px;line-height:normal}
    .admin-filters .users-grid{display:flex;flex-wrap:wrap;gap:16px;align-items:end}
    .admin-filters .users-field{display:flex;flex-direction:column;gap:7px;width:256px;max-width:100%;min-width:0}
    .admin-filters .users-field>label{text-align:left;font-weight:600;color:#334155}
    .users-filters.admin-filters .users-field :is(input,select){width:100%;min-width:0;height:36px;padding:5px 9px;border:1px solid #dce4ef;border-radius:5px;background:#f8fafc;color:#334155;font:inherit}
    .admin-filters .users-field input::placeholder{color:#757575}
    .admin-filters .users-search{display:flex;align-items:center;flex-wrap:wrap;min-height:36px;padding:0;gap:10px}
    .admin-filters .users-search button{height:34px;min-width:76px;padding:0 15px;border:1px solid #dce4ef;border-radius:5px;background:white;color:#334155;font:inherit;font-weight:600}
    .admin-filters .users-search .blue{background:#e2e8f0;color:#1e293b;border-color:#e2e8f0}
    .admin-filters .users-search button:hover{background:#edf2f8}
    @media(max-width:700px){.users-filters.admin-filters{max-height:48%}}
  `;
  document.head.append(style);

  // 字段格式为 [字段名, 标题, 可选的下拉选项]。末尾可追加页面自己的操作按钮。
  window.adminFilterForm=function(prefix,fields,actions=''){
    const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const controls=fields.map(([key,title,options])=>{
      const id=prefix+'-'+key;
      const control=options?
        `<select id="${id}" name="${key}"><option value="">全部</option>${options.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('')}</select>`:
        `<input id="${id}" name="${key}" placeholder="请输入">`;
      return `<div class="users-field"><label for="${id}">${esc(title)}</label>${control}</div>`;
    });
    return `<form class="users-filters admin-filters" autocomplete="off"><div class="users-grid">
      ${controls.join('')}
      <div class="users-search"><button class="blue" type="submit">查询</button><button type="reset" data-reset>重置</button></div>
      ${actions}
    </div></form>`;
  };
})();

