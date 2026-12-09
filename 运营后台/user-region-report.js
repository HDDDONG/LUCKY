(() => {
  'use strict';
  const css=document.createElement('style');
  css.textContent=`.ur-page{height:100%;overflow:auto;background:white;color:#334155;font:13px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}.ur-head,.ur-filter{display:flex;align-items:center;gap:12px;padding:16px 20px;border-bottom:1px solid #e4ebf2}.ur-head{justify-content:space-between}.ur-head h2{font-size:17px;margin:0}.ur-note{color:#687b91}.ur-filter{background:#fafbfd;align-items:end;flex-wrap:wrap}.ur-field{display:grid;gap:6px}.ur-field label{font-weight:600}.ur-field input,.ur-field select,.ur-actions button{border:1px solid #d4dfeb;background:white;border-radius:4px;height:35px;padding:0 12px;color:inherit;font:inherit}.ur-actions{display:flex;gap:8px}.ur-actions button{cursor:pointer}.ur-actions .primary{background:#287ac6;color:white;border-color:#287ac6}.ur-error{color:#b52c38}.ur-table-wrap{overflow:auto;padding:0 20px}.ur-page table{border-collapse:collapse;width:100%}.ur-page td,.ur-page th{text-align:left;padding:12px;border-bottom:1px solid #e6ecf2}.ur-page thead,.ur-page tfoot{background:#f6f8fb}.ur-page td:not(:first-child),.ur-page thead th:not(:first-child){text-align:right;font-variant-numeric:tabular-nums}`;
  css.textContent += `
    .ur-page *{box-sizing:border-box}.ur-page table{min-width:1280px}
    .ur-page thead th{white-space:nowrap}.ur-page .ur-group{text-align:center!important;border-left:1px solid #e2e8f0}
    .ur-page .ur-change{background:#fff5f5;outline:1px dashed #e7a0a4;outline-offset:-2px}
    .ur-page tbody tr:hover{background:#f8fafc}.ur-page tfoot{font-weight:650}
    .ur-page .ur-old-start{border-left:1px solid #e2e8f0}.ur-page .ur-total{color:#234a74}
    .ur-page .ur-shortcut{margin-right:6px}.ur-page .ur-shortcut[aria-pressed=true]{background:#edf5ff;color:#245fa3;border-color:#88b3df}
  `;
  document.head.append(css);
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const regions = ['马哈拉施特拉邦', '卡纳塔克邦', '泰米尔纳德邦', '北方邦', '德里', '西孟加拉邦', null];
  const day = offset => new Date(Date.parse(today+'T00:00:00Z') + (offset-7)*86400000).toISOString().slice(0, 10);
  // Local examples include older registrations, repeat deposits and unsuccessful orders.
  const packages = ['106/CC666','60001/mangogame','60002/shivagame','60003/fastgame','60004/ikashgame'];
  const merchants = ['IndiaMain','MG联运'];
  const rupees = new Intl.NumberFormat('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const options = values => '<option value="">全部</option>' + values.map(value => `<option>${value}</option>`).join('');
  const users = Array.from({length: 160}, (_, i) => ({
    id: i + 1, packageId: packages[i % packages.length], merchant: merchants[Math.floor(i / 5) % 2], region: regions[i % 13 < 12 ? Math.floor(i / 4) % 6 : 6], registered: day(i % 16 - 8)
  }));
  const deposits = users.flatMap((u, i) => i % 3 === 0 ? [
    {user: u.id, date: u.registered, paise: 10000 + i*25, success: i % 5 !== 0},
    {user: u.id, date: day(Math.max(0, i % 16 - 8)), paise: 25000 + i*50, success: i % 5 !== 0},
    {user: u.id, date: day(7), paise: 50000 + i*75, success: i % 4 !== 0}
  ] : []);
  const successfulOrders = new Map();
  for (const order of deposits) {
    if (!order.success) continue;
    if (!successfulOrders.has(order.user)) successfulOrders.set(order.user, []);
    successfulOrders.get(order.user).push(order);
  }
  for (const orders of successfulOrders.values()) orders.sort((a,b) => a.date.localeCompare(b.date));
  const empty=()=>({added:0,same:0,later:0,oldFirst:0,oldRepeat:0,newAmount:0,oldAmount:0});
  function report(start,end,packageId,merchant){
    const inside=d=>d>=start && d<=end, regions=new Map(), total=empty();
    for(const user of users){
      if (packageId && user.packageId !== packageId) continue;
      if (merchant && user.merchant !== merchant) continue;
      const orders = successfulOrders.get(user.id) || [];
      const periodOrders = orders.filter(order => inside(order.date));
      const amount = periodOrders.reduce((sum,order) => sum + order.paise, 0);
      const added = inside(user.registered), paid = periodOrders.length > 0;
      if(!added && !paid) continue;
      const region=user.region||'未知地区';
      if(!regions.has(region)) regions.set(region,empty());
      for(const r of [regions.get(region),total]){
        if(added) r.added++;
        if(paid){
          r[added ? 'newAmount' : 'oldAmount'] += amount;
          if(added) r[orders[0].date===user.registered?'same':'later']++;
          else r[orders[0].date>=start?'oldFirst':'oldRepeat']++;
        }
      }
    }
    return {rows:[...regions].sort(([a,x],[b,y])=>(a==='未知地区')-(b==='未知地区') || y.added-x.added || a.localeCompare(b,'zh')),total};
  }
  window.renderUserRegionReport=host=>{
    host.innerHTML=`<section class="ur-page"><header class="ur-head"><h2>用户地区报表</h2><span class="ur-note">演示数据 · 印度时间</span></header>
    <form class="ur-filter"><div class="ur-actions"><button class="ur-shortcut" type="button" data-days="1">今日</button><button class="ur-shortcut" type="button" data-days="7">近7天</button></div>
    <div class="ur-field"><label for="ur-from">开始日期</label><input id="ur-from" name="start" type="date" value="${today}" required></div>
    <div class="ur-field"><label for="ur-to">结束日期</label><input id="ur-to" name="end" type="date" value="${today}" required></div>
    <div class="ur-field ur-change"><label for="ur-package">包ID</label><select id="ur-package" name="packageId">${options(packages)}</select></div>
    <div class="ur-field ur-change"><label for="ur-merchant">联运商户</label><select id="ur-merchant" name="merchant">${options(merchants)}</select></div>
    <div class="ur-actions"><button type="submit" class="primary">查询</button><button type="reset">重置</button></div><span class="ur-error" role="alert"></span></form>
    <div class="ur-table-wrap" style="margin-top:16px"><table aria-label="按注册地区统计用户"><thead><tr>
    <th scope="col" rowspan="2">地区</th><th class="ur-group" scope="colgroup" colspan="5">新增用户</th><th class="ur-group" scope="colgroup" colspan="4" title="统计开始日期之前已注册的用户">历史用户</th><th class="ur-group ur-total" scope="col" rowspan="2" title="所选日期内至少成功充值一次的去重人数">付费用户总数</th><th class="ur-group ur-change" scope="col" rowspan="2">总付费金额（₹）</th></tr><tr>
    <th data-registered scope="col">今日注册人数</th><th class="ur-change" scope="col" title="注册当天完成首次成功充值的人数">首日首付人数</th>
    <th class="ur-change" scope="col" title="首日首付人数 ÷ 新增注册人数">首日首付率</th><th class="ur-change" scope="col" title="期内注册，且在注册日之后、所选日期内首次成功充值的人数">后续首付人数</th><th class="ur-change" scope="col">新增用户付费金额（₹）</th>
    <th class="ur-old-start ur-change" scope="col" title="期前注册，所选日期内首次成功充值">历史首付人数</th><th class="ur-change" scope="col" title="期前已有成功充值，所选日期内再次成功充值">历史复付人数</th><th class="ur-change" scope="col">历史付费人数</th><th class="ur-change" scope="col">历史用户付费金额（₹）</th>
    </tr></thead><tbody></tbody><tfoot></tfoot></table></div></section>`;
    const form=host.querySelector('form'),error=form.querySelector('[role=alert]');
    function cells(r){
      const old=r.oldFirst+r.oldRepeat;
      return [r.added,r.same,r.added?(100*r.same/r.added).toFixed(2)+'%':'—',r.later,
        rupees.format(r.newAmount/100),r.oldFirst,r.oldRepeat,old,rupees.format(r.oldAmount/100),
        old+r.same+r.later,rupees.format((r.newAmount+r.oldAmount)/100)]
        .map((v,i)=>`<td class="${i===5?'ur-old-start':i>=9?'ur-total':''}">${v}</td>`).join('');
    }
    function draw(start,end){
      const {rows,total}=report(start,end,form.elements.packageId.value,form.elements.merchant.value);
      host.querySelector('[data-registered]').textContent=start===end?(start===today?'今日注册人数':'当日注册人数'):'期间注册人数';
      host.querySelector('tbody').innerHTML=rows.map(([region,r])=>`<tr><td>${region}</td>${cells(r)}</tr>`).join('')||'<tr><td colspan="12">所选日期范围内暂无数据</td></tr>';
      host.querySelector('tfoot').innerHTML=rows.length?`<tr><th scope="row">合计</th>${cells(total)}</tr>`:'';
      form.querySelectorAll('[data-days]').forEach(b=>b.setAttribute('aria-pressed',String(end===today && start===day(8-Number(b.dataset.days)))));
      error.textContent='';
    }
    form.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>{
      form.elements.start.value=day(8-Number(b.dataset.days));form.elements.end.value=today;
      draw(form.elements.start.value,today);
    });
    form.onsubmit=e=>{e.preventDefault();const {start,end}=form.elements;
      if(start.value>end.value){error.textContent='开始日期不能晚于结束日期';return;}
      draw(start.value,end.value);
    };
    form.onreset=()=>{
      form.elements.packageId.value='';
      form.elements.merchant.value='';
      draw(today,today);
    };
    draw(today,today);
  };
})();
