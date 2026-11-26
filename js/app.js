/* LeadMitra CRM - UI */
(function () {
  'use strict';
  const C = window.Core, DB = window.DB;
  const APP_VERSION = '1.0.0';
  const S = { leads: [], tasks: [], policies: [], activities: [], templates: [], kv: {} };
  const UI = { leadFilter: { q: '', stage: '', product: '', source: '', sort: 'updated' }, pipeView: 'kanban', taskTab: 'today', importState: null, dragId: null, installEvt: null };

  /* ---------------- helpers ---------------- */
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const opts = (arr, sel, labelFn) => arr.map(v => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(labelFn ? labelFn(v) : v)}</option>`).join('');
  const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const leadById = id => S.leads.find(l => l.id === id);
  const kv = (k, d) => (S.kv[k] !== undefined ? S.kv[k] : d);
  const agentName = () => kv('agentName', '') || 'your insurance advisor';
  function toast(msg, ms) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms || 2600); }
  async function setKV(key, value) { S.kv[key] = value; await DB.put('kv', { key, value }); }
  function download(name, content, type) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: type || 'application/octet-stream' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function formData(form) {
    const o = {}; $$('input,select,textarea', form).forEach(el => { if (!el.name) return; o[el.name] = el.type === 'checkbox' ? el.checked : el.value; }); return o;
  }

  /* ---------------- data ops ---------------- */
  async function loadAll() {
    for (const s of ['leads', 'tasks', 'policies', 'activities', 'templates']) S[s] = await DB.all(s);
    S.kv = {}; (await DB.all('kv')).forEach(r => { S.kv[r.key] = r.value; });
    if (!S.templates.length && !kv('templatesSeeded')) { S.templates = C.DEFAULT_TEMPLATES.map(t => ({ ...t })); await DB.bulkPut('templates', S.templates); await setKV('templatesSeeded', true); }
  }
  async function addActivity(leadId, type, text, meta, demo) {
    const a = { id: C.uid('act'), leadId, type, text, meta: meta || {}, at: C.nowISTLocal(), demo: !!demo };
    S.activities.push(a); await DB.put('activities', a); return a;
  }
  async function saveLead(lead) {
    lead.updatedAt = new Date().toISOString();
    const i = S.leads.findIndex(l => l.id === lead.id);
    if (i >= 0) S.leads[i] = lead; else S.leads.push(lead);
    await DB.put('leads', lead); return lead;
  }
  async function setStage(lead, stage) {
    if (lead.stage === stage) return;
    const from = lead.stage; lead.stage = stage;
    if (stage === 'Won') { lead.isCustomer = true; lead.wonAt = lead.wonAt || C.todayIST(); }
    await saveLead(lead);
    await addActivity(lead.id, 'stage', `Stage: ${C.stageLabel(from)} → ${C.stageLabel(stage)}`);
  }
  async function deleteLead(id) {
    const rm = (store) => { const ids = S[store].filter(x => x.leadId === id).map(x => x.id); S[store] = S[store].filter(x => x.leadId !== id); return DB.bulkDel(store, ids); };
    await rm('activities'); await rm('tasks'); await rm('policies');
    S.leads = S.leads.filter(l => l.id !== id); await DB.del('leads', id);
  }
  async function saveTask(t) { const i = S.tasks.findIndex(x => x.id === t.id); if (i >= 0) S.tasks[i] = t; else S.tasks.push(t); await DB.put('tasks', t); }
  async function savePolicy(p) { const i = S.policies.findIndex(x => x.id === p.id); if (i >= 0) S.policies[i] = p; else S.policies.push(p); await DB.put('policies', p); }

  /* ---------------- modal ---------------- */
  function openModal(title, html, onMount) {
    $('#modalTitle').textContent = title; $('#modalBody').innerHTML = html; $('#modal').classList.remove('hidden');
    if (onMount) onMount($('#modalBody'));
    const f = $('#modalBody input:not([type=checkbox]):not([type=hidden]),#modalBody textarea'); if (f && window.innerWidth > 720) f.focus();
  }
  function closeModal() { $('#modal').classList.add('hidden'); $('#modalBody').innerHTML = ''; }
  function confirmBox(title, msg, okLabel, danger) {
    return new Promise(res => {
      openModal(title, `<p>${msg}</p><div class="btn-row"><button class="btn" id="cfNo">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" id="cfYes">${esc(okLabel || 'OK')}</button></div>`, b => {
        $('#cfNo', b).onclick = () => { closeModal(); res(false); }; $('#cfYes', b).onclick = () => { closeModal(); res(true); };
      });
    });
  }

  /* ---------------- router ---------------- */
  const TITLES = { home: 'LeadMitra CRM', leads: 'Leads', lead: 'Lead', pipeline: 'Pipeline', tasks: 'Follow-ups', renewals: 'Renewals', commissions: 'Commissions', templates: 'WhatsApp templates', data: 'Import / Export / Backup', settings: 'Settings', help: 'Help & compliance', more: 'More' };
  function route() { const h = location.hash.replace(/^#\/?/, '') || 'home'; const [name, id] = h.split('/'); return { name: TITLES[name] ? name : 'home', id }; }
  function render() {
    const r = route(); const v = $('#view');
    $('#title').textContent = r.name === 'lead' && leadById(r.id) ? leadById(r.id).name : TITLES[r.name];
    $('#backBtn').hidden = !['lead', 'renewals', 'commissions', 'templates', 'data', 'settings', 'help'].includes(r.name);
    $$('#nav a').forEach(a => a.classList.toggle('active', a.dataset.r === r.name || (r.name === 'lead' && a.dataset.r === 'leads') || (['renewals', 'commissions', 'templates', 'data', 'settings', 'help'].includes(r.name) && a.dataset.r === 'more')));
    $('#fab').classList.toggle('hidden', !['home', 'leads', 'pipeline'].includes(r.name));
    $('#lockBtn').hidden = !kv('pinHash');
    const views = { home: vHome, leads: vLeads, lead: vLead, pipeline: vPipeline, tasks: vTasks, renewals: vRenewals, commissions: vCommissions, templates: vTemplates, data: vData, settings: vSettings, help: vHelp, more: vMore };
    v.innerHTML = views[r.name](r.id);
    if (r.name === 'pipeline') bindDrag();
  }
  function rerender() { const y = window.scrollY; render(); window.scrollTo(0, y); }

  /* ---------------- views ---------------- */
  function statCard(n, label, href, cls) { return `<a class="stat ${cls || ''}" href="${href}"><b>${n}</b><small>${label}</small></a>`; }
  function bars(obj, labelFn) {
    const max = Math.max(1, ...Object.values(obj));
    return `<div class="bars">${Object.keys(obj).map(k => `<div class="bar-row"><span>${esc(labelFn ? labelFn(k) : k)}</span><div class="bar"><i style="width:${(obj[k] / max * 100).toFixed(1)}%"></i></div><b>${obj[k]}</b></div>`).join('')}</div>`;
  }
  function taskItem(t) {
    const l = leadById(t.leadId); const b = C.taskBucket(t);
    return `<div class="item" data-act="open-lead" data-id="${t.leadId}">
      <div class="main"><div class="t">${esc(t.title)}</div><div class="s">${esc(l ? l.name : 'Deleted lead')} · ${C.fmtDateTime(t.due)}</div>
      ${b === 'overdue' ? '<span class="chip overdue">Overdue</span>' : b === 'today' ? '<span class="chip today">Today</span>' : ''}</div>
      ${t.done ? '<span class="chip Won">Done</span>' : `<button class="btn sm green" data-act="task-done" data-id="${t.id}">Done</button>`}</div>`;
  }
  function policyItem(p, withWA) {
    const l = leadById(p.leadId); const d = C.daysBetween(C.todayIST(), p.renewalDate);
    return `<div class="item" data-act="open-lead" data-id="${p.leadId}"><div class="main"><div class="t">${esc(l ? l.name : '?')} · ${esc(p.insurer)}</div>
      <div class="s">${esc(p.plan || '')} · ${C.formatINR(p.premium)} ${esc(C.MODE_LABEL[p.mode] || '')}</div>
      <div class="s">Renewal ${C.fmtDate(p.renewalDate)} · <b style="color:${d < 0 ? 'var(--danger)' : 'inherit'}">${d < 0 ? Math.abs(d) + ' days overdue' : d === 0 ? 'today' : 'in ' + d + ' days'}</b></div></div>
      ${withWA ? `<div style="display:flex;flex-direction:column;gap:6px"><button class="btn sm green" data-act="wa" data-id="${p.leadId}" data-tpl="tpl_renewal" data-policy="${p.id}">WhatsApp</button><button class="btn sm" data-act="renewed" data-id="${p.id}">Renewed</button></div>` : ''}</div>`;
  }

  function vHome() {
    const today = C.todayIST(); const now = C.nowISTLocal();
    const open = S.tasks.filter(t => !t.done);
    const todayT = open.filter(t => C.taskBucket(t, now) === 'today'), overdue = open.filter(t => C.taskBucket(t, now) === 'overdue');
    const ren = S.policies.filter(p => C.renewalBucket(p.renewalDate, today));
    const ren30 = ren.filter(p => ['overdue', '7', '30'].includes(C.renewalBucket(p.renewalDate, today)));
    const mk = C.monthKey(today);
    const wonMonth = S.leads.filter(l => l.stage === 'Won' && C.monthKey(l.wonAt) === mk).length;
    const comm = (C.commissionByMonth(S.policies)[mk] || { total: 0 }).total;
    const lastBackup = kv('lastBackup'); const days = lastBackup ? C.daysBetween(lastBackup, today) : null;
    const bdays = S.leads.filter(l => C.isBirthdayToday(l.dob, today));
    let h = '';
    if (!S.leads.length) h += `<div class="banner info"><b>Welcome to LeadMitra!</b> Add your first lead with the + button, import from Excel, or try the app with demo data.<div class="btn-row"><button class="btn primary" data-act="demo-load">Load demo data</button><a class="btn" href="#/data">Import Excel</a></div></div>`;
    else if (days === null || days >= 7) h += `<div class="banner">⚠ Your data lives only on this phone. ${days === null ? 'You have never taken a backup.' : 'Last backup was ' + days + ' days ago.'} <a href="#/data">Back up now</a></div>`;
    if (S.leads.some(l => l.demo)) h += `<div class="banner info">Demo data is loaded. <a href="#" data-act="demo-clear">Clear demo data</a></div>`;
    if (UI.installEvt) h += `<div class="banner info">Install LeadMitra on your home screen for quick access. <button class="btn sm primary" data-act="install">Install app</button></div>`;
    h += `<div class="grid">
      ${statCard(S.leads.length, 'Total leads', '#/leads')}
      ${statCard(todayT.length, "Today's follow-ups", '#/tasks', 'amber')}
      ${statCard(overdue.length, 'Overdue', '#/tasks', 'red')}
      ${statCard(ren30.length, 'Renewals ≤30 days', '#/renewals', ren30.some(p => C.renewalBucket(p.renewalDate) === 'overdue') ? 'red' : '')}
      ${statCard(wonMonth, 'Conversions this month', '#/pipeline', 'green')}
      ${statCard(C.shortINR(comm), 'Commission this month', '#/commissions', 'green')}
    </div>`;
    if (overdue.length || todayT.length) h += `<div class="card"><h3>Follow-ups due</h3><div class="list">${overdue.concat(todayT).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 6).map(taskItem).join('')}</div><a class="btn sm block" style="margin-top:8px" href="#/tasks">All follow-ups</a></div>`;
    if (bdays.length) h += `<div class="card"><h3>🎂 Birthdays today</h3><div class="list">${bdays.map(l => `<div class="item" data-act="open-lead" data-id="${l.id}"><div class="main"><div class="t">${esc(l.name)}</div></div><button class="btn sm green" data-act="wa" data-id="${l.id}" data-tpl="tpl_bday">Wish</button></div>`).join('')}</div></div>`;
    if (ren.length) h += `<div class="card"><h3>Renewals due (60 days)</h3><div class="list">${ren.sort((a, b) => a.renewalDate.localeCompare(b.renewalDate)).slice(0, 4).map(p => policyItem(p, true)).join('')}</div><a class="btn sm block" style="margin-top:8px" href="#/renewals">All renewals</a></div>`;
    h += `<div class="two-col"><div class="card"><h3>Leads by stage</h3>${bars(C.stageCounts(S.leads), C.stageLabel)}</div><div class="card"><h3>Leads by source</h3>${bars(C.sourceCounts(S.leads))}</div></div>`;
    return h;
  }

  function leadItem(l) {
    const flags = (l.dnd ? '<span class="chip dnd">DND</span>' : '') + (!l.consent ? '<span class="chip noconsent">No consent</span>' : '');
    return `<a class="item" href="#/lead/${l.id}"><div class="avatar">${esc(initials(l.name))}</div><div class="main"><div class="t">${esc(l.name)}</div>
      <div class="s">${C.displayPhone(l.phone)}${l.city ? ' · ' + esc(l.city) : ''}</div>
      <div><span class="chip ${l.stage}">${esc(C.stageLabel(l.stage))}</span><span class="chip">${esc(l.product)}</span>${l.amount ? `<span class="chip">${C.shortINR(l.amount)}</span>` : ''}${flags}</div></div></a>`;
  }
  function vLeads() {
    const f = UI.leadFilter; const list = C.filterSortLeads(S.leads, f);
    return `<div class="toolbar">
      <input type="search" id="leadSearch" placeholder="Search name, phone, city, tag…" value="${esc(f.q)}" aria-label="Search leads">
      <select data-filter="stage" aria-label="Stage"><option value="">All stages</option>${opts(C.STAGES, f.stage, C.stageLabel)}</select>
      <select data-filter="product" aria-label="Product"><option value="">All products</option>${opts(C.PRODUCTS, f.product)}</select>
      <select data-filter="source" aria-label="Source"><option value="">All sources</option>${opts(C.SOURCES, f.source)}</select>
      <select data-filter="sort" aria-label="Sort"><option value="updated"${f.sort === 'updated' ? ' selected' : ''}>Sort: Recently updated</option><option value="created"${f.sort === 'created' ? ' selected' : ''}>Sort: Newest</option><option value="name"${f.sort === 'name' ? ' selected' : ''}>Sort: Name A-Z</option><option value="amount"${f.sort === 'amount' ? ' selected' : ''}>Sort: Amount</option><option value="stage"${f.sort === 'stage' ? ' selected' : ''}>Sort: Stage</option></select>
    </div><p class="muted small" id="leadCount">${list.length} of ${S.leads.length} leads</p>
    <div class="list" id="leadList">${list.map(leadItem).join('') || '<div class="empty">No leads match. Tap + to add one.</div>'}</div>`;
  }

  function vLead(id) {
    const l = leadById(id); if (!l) return '<div class="empty">Lead not found. <a href="#/leads">Back to leads</a></div>';
    const acts = S.activities.filter(a => a.leadId === id).sort((a, b) => b.at.localeCompare(a.at));
    const calls = acts.filter(a => a.type === 'call');
    const tasks = S.tasks.filter(t => t.leadId === id).sort((a, b) => a.due.localeCompare(b.due));
    const pols = S.policies.filter(p => p.leadId === id);
    const si = C.STAGES.indexOf(l.stage);
    const age = l.dob ? C.ageFromDob(l.dob) : l.age;
    const icon = { created: '✚', stage: '➜', call: '📞', whatsapp: '💬', note: '📝', task: '⏰', policy: '📄', edit: '✎', import: '⬇' };
    return `<div class="detail-head"><div class="avatar">${esc(initials(l.name))}</div><div><h2>${esc(l.name)}</h2>
      <div class="muted">${C.displayPhone(l.phone)}</div><div><span class="chip ${l.stage}">${esc(C.stageLabel(l.stage))}</span>${l.isCustomer ? '<span class="chip Won">Customer</span>' : ''}${l.dnd ? '<span class="chip dnd">DND</span>' : ''}${!l.consent ? '<span class="chip noconsent">No consent</span>' : ''}</div></div></div>
    <div class="actions">
      <button class="btn green" data-act="call" data-id="${id}"><span>📞</span>Call</button>
      <button class="btn green" data-act="wa" data-id="${id}"><span>💬</span>WhatsApp</button>
      <button class="btn" data-act="task-new" data-id="${id}"><span>⏰</span>Follow-up</button>
      <button class="btn" data-act="lead-edit" data-id="${id}"><span>✎</span>Edit</button>
      <button class="btn" data-act="policy-new" data-id="${id}"><span>📄</span>${l.isCustomer ? 'Add policy' : 'Convert'}</button>
      <button class="btn" data-act="log-call" data-id="${id}"><span>📝</span>Log call</button>
    </div>
    <div class="card"><h3>Stage</h3><select id="stageSel" data-id="${id}" class="field" style="width:100%;min-height:46px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--text);font-size:16px;padding:8px">${opts(C.STAGES, l.stage, C.stageLabel)}</select>
      <div class="btn-row"><button class="btn sm" data-act="move" data-id="${id}" data-dir="-1" ${si <= 0 ? 'disabled' : ''}>◀ ${si > 0 ? esc(C.stageLabel(C.STAGES[si - 1])) : ''}</button><button class="btn sm" data-act="move" data-id="${id}" data-dir="1" ${si >= C.STAGES.length - 1 ? 'disabled' : ''}>${si < C.STAGES.length - 1 ? esc(C.stageLabel(C.STAGES[si + 1])) : ''} ▶</button></div></div>
    <div class="card"><h3>Details</h3><dl class="kv">
      ${l.altPhone ? `<dt>Alt phone</dt><dd><a href="${C.telLink(l.altPhone)}">${C.displayPhone(l.altPhone)}</a></dd>` : ''}
      ${l.email ? `<dt>Email</dt><dd><a href="mailto:${esc(l.email)}">${esc(l.email)}</a></dd>` : ''}
      ${l.city ? `<dt>City</dt><dd>${esc(l.city)}</dd>` : ''}
      ${l.dob ? `<dt>DOB</dt><dd>${C.fmtDate(l.dob)} (${age} yrs)</dd>` : age ? `<dt>Age</dt><dd>${age}</dd>` : ''}
      <dt>Product</dt><dd>${esc(l.product)}</dd>
      ${l.amount ? `<dt>Sum assured / budget</dt><dd>${C.formatINR(l.amount)}</dd>` : ''}
      <dt>Source</dt><dd>${esc(l.source)}</dd>
      ${(l.tags || []).length ? `<dt>Tags</dt><dd>${l.tags.map(t => `<span class="chip">${esc(t)}</span>`).join('')}</dd>` : ''}
      <dt>Consent</dt><dd>${l.consent ? 'Yes, on ' + C.fmtDate(l.consentDate) : '<b style="color:var(--warn)">Not recorded</b>'}</dd>
      <dt>DND</dt><dd>${l.dnd ? '<b style="color:var(--danger)">Yes - do not call for promotion</b>' : 'No'}</dd>
      ${l.notes ? `<dt>Notes</dt><dd style="white-space:pre-wrap">${esc(l.notes)}</dd>` : ''}
      <dt>Created</dt><dd>${C.fmtDateTime(C.isoToISTLocal(l.createdAt))}</dd>
    </dl></div>
    ${pols.length ? `<div class="card"><h3>Policies</h3><div class="list">${pols.map(p => `<div class="item" data-act="policy-edit" data-id="${p.id}"><div class="main"><div class="t">${esc(p.insurer)} · ${esc(p.plan || '')}</div><div class="s">No. ${esc(p.policyNo || '-')} · ${C.formatINR(p.premium)} ${esc(C.MODE_LABEL[p.mode])}</div><div class="s">Start ${C.fmtDate(p.startDate)} · Renewal ${C.fmtDate(p.renewalDate)} · Comm. ${C.formatINR(C.commissionAmount(p))} ${p.commissionReceived ? '(received)' : '(pending)'}</div></div></div>`).join('')}</div></div>` : ''}
    <div class="card"><h3>Follow-ups</h3>${tasks.length ? `<div class="list">${tasks.map(taskItem).join('')}</div>` : '<p class="muted">No follow-ups. Tap Follow-up to add one.</p>'}</div>
    <div class="card"><h3>Call history (${calls.length})</h3>${calls.length ? `<ul class="timeline">${calls.map(a => `<li><b>${esc(a.meta.outcome || '')}</b>${a.meta.notes ? ' - ' + esc(a.meta.notes) : ''}<div class="when">${C.fmtDateTime(a.at)}</div></li>`).join('')}</ul>` : '<p class="muted">No calls logged yet.</p>'}</div>
    <div class="card"><h3>Activity timeline</h3>
      <div class="field" style="display:flex;gap:8px"><input id="noteInput" placeholder="Add a note…" aria-label="Add a note"><button class="btn primary" data-act="note-add" data-id="${id}">Add</button></div>
      <ul class="timeline">${acts.map(a => `<li>${icon[a.type] || '•'} ${esc(a.text)}<div class="when">${C.fmtDateTime(a.at)}</div></li>`).join('')}</ul></div>
    <button class="btn danger block" data-act="lead-delete" data-id="${id}">Delete lead</button>`;
  }

  function vPipeline() {
    const seg = `<div class="seg"><button data-act="pipe-view" data-v="kanban" class="${UI.pipeView === 'kanban' ? 'on' : ''}">Board</button><button data-act="pipe-view" data-v="list" class="${UI.pipeView === 'list' ? 'on' : ''}">List</button></div>`;
    const by = s => S.leads.filter(l => l.stage === s).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    if (UI.pipeView === 'list') {
      return seg + C.STAGES.map(s => { const ls = by(s); return `<div class="card"><h3>${esc(C.stageLabel(s))} (${ls.length})</h3><div class="list">${ls.map(leadItem).join('') || '<p class="muted small">None</p>'}</div></div>`; }).join('');
    }
    return seg + `<p class="muted small">Swipe sideways for more stages. Use ◀ ▶ to move a lead${window.matchMedia('(pointer:fine)').matches ? ', or drag cards between columns' : ''}.</p><div class="kanban">${C.STAGES.map((s, i) => {
      const ls = by(s);
      return `<div class="col" data-stage="${esc(s)}"><h4><span>${esc(C.stageLabel(s))}</span><span>${ls.length}</span></h4>${ls.map(l => `<div class="kcard" draggable="true" data-id="${l.id}">
        <div class="t" data-act="open-lead" data-id="${l.id}" style="cursor:pointer">${esc(l.name)}</div><div class="muted small">${esc(l.product)}${l.amount ? ' · ' + C.shortINR(l.amount) : ''}</div>
        <div class="moves"><button data-act="move" data-id="${l.id}" data-dir="-1" aria-label="Move to previous stage" ${i === 0 ? 'disabled' : ''}>◀</button><button data-act="move" data-id="${l.id}" data-dir="1" aria-label="Move to next stage" ${i === C.STAGES.length - 1 ? 'disabled' : ''}>▶</button></div></div>`).join('')}</div>`;
    }).join('')}</div>`;
  }
  function bindDrag() {
    $$('.kcard[draggable]').forEach(c => { c.addEventListener('dragstart', e => { UI.dragId = c.dataset.id; e.dataTransfer.setData('text/plain', c.dataset.id); }); });
    $$('.col').forEach(col => {
      col.addEventListener('dragover', e => { e.preventDefault(); col.classList.add('drag-over'); });
      col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
      col.addEventListener('drop', async e => {
        e.preventDefault(); col.classList.remove('drag-over');
        const id = e.dataTransfer.getData('text/plain') || UI.dragId; const l = leadById(id);
        if (l) { await setStage(l, col.dataset.stage); afterStage(l); }
      });
    });
  }
  function afterStage(l) {
    rerender(); toast(`${l.name} → ${C.stageLabel(l.stage)}`);
    if (l.stage === 'Won' && !S.policies.some(p => p.leadId === l.id)) policyForm(l.id);
  }

  function vTasks() {
    const now = C.nowISTLocal(); const tab = UI.taskTab;
    const groups = { overdue: [], today: [], upcoming: [], done: [] };
    S.tasks.forEach(t => groups[C.taskBucket(t, now)].push(t));
    Object.values(groups).forEach(g => g.sort((a, b) => a.due.localeCompare(b.due))); groups.done.reverse();
    const perm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    return `${perm === 'default' ? '<div class="banner info">Get a reminder pop-up when a follow-up is due (while the app is open). <button class="btn sm primary" data-act="notify-perm">Enable reminders</button></div>' : ''}
    <div class="seg">${['overdue', 'today', 'upcoming', 'done'].map(k => `<button data-act="task-tab" data-v="${k}" class="${tab === k ? 'on' : ''}">${k[0].toUpperCase() + k.slice(1)} (${groups[k].length})</button>`).join('')}</div>
    <div class="list">${groups[tab].slice(0, 200).map(t => {
      const l = leadById(t.leadId);
      return `<div class="card" style="margin:0"><div style="display:flex;justify-content:space-between;gap:8px"><div><b>${esc(t.title)}</b><div class="muted small">${esc(l ? l.name : 'Deleted lead')} · ${C.fmtDateTime(t.due)}</div>${t.note ? `<div class="small">${esc(t.note)}</div>` : ''}</div>
      ${t.done ? '<span class="chip Won">Done</span>' : ''}</div>
      <div class="btn-row">${l ? `<button class="btn sm green" data-act="call" data-id="${l.id}">📞 Call</button><button class="btn sm green" data-act="wa" data-id="${l.id}">💬</button><a class="btn sm" href="#/lead/${l.id}">Open</a>` : ''}
      ${t.done ? `<button class="btn sm" data-act="task-undo" data-id="${t.id}">Undo</button>` : `<button class="btn sm primary" data-act="task-done" data-id="${t.id}">✓ Done</button>`}<button class="btn sm" data-act="task-edit" data-id="${t.id}">Edit</button></div></div>`;
    }).join('') || '<div class="empty">Nothing here. 🎉</div>'}</div>
    <button class="btn primary block" style="margin-top:12px" data-act="task-new">+ New follow-up</button>`;
  }

  function vRenewals() {
    const today = C.todayIST(); const b = { overdue: [], '7': [], '30': [], '60': [] };
    S.policies.forEach(p => { const k = C.renewalBucket(p.renewalDate, today); if (k) b[k].push(p); });
    Object.values(b).forEach(g => g.sort((x, y) => x.renewalDate.localeCompare(y.renewalDate)));
    const sec = (k, t) => `<div class="card"><h3>${t} (${b[k].length})</h3><div class="list">${b[k].map(p => policyItem(p, true)).join('') || '<p class="muted small">None</p>'}</div></div>`;
    return `<p class="muted small">"Renewed" moves the renewal date forward by one premium period (yearly/half/quarterly/monthly).</p>` + sec('overdue', '⚠ Overdue') + sec('7', 'Due in 7 days') + sec('30', 'Due in 8-30 days') + sec('60', 'Due in 31-60 days');
  }

  function vCommissions() {
    const by = C.commissionByMonth(S.policies); const keys = Object.keys(by).sort().reverse();
    const mk = C.monthKey(C.todayIST()); const cur = by[mk] || { total: 0, received: 0, pending: 0, count: 0 };
    const allPending = S.policies.filter(p => !p.commissionReceived).reduce((s, p) => s + C.commissionAmount(p), 0);
    const last6 = {}; for (let i = 5; i >= 0; i--) { const k = C.monthKey(C.addMonths(C.todayIST().slice(0, 7) + '-01', -i)); last6[C.monthLabel(k)] = Math.round((by[k] || { total: 0 }).total); }
    const max = Math.max(1, ...Object.values(last6));
    return `<div class="grid">${statCard(C.shortINR(cur.total), 'This month total', '#/commissions', 'green')}${statCard(C.shortINR(cur.received), 'Received this month', '#/commissions')}${statCard(C.shortINR(cur.pending), 'Pending this month', '#/commissions', 'amber')}${statCard(C.shortINR(allPending), 'All pending', '#/commissions', 'red')}</div>
    <div class="card"><h3>Last 6 months</h3><svg viewBox="0 0 300 130" width="100%" role="img" aria-label="Commission by month">${Object.keys(last6).map((k, i) => { const h = last6[k] / max * 90; return `<rect x="${i * 50 + 8}" y="${100 - h}" width="34" height="${h}" rx="4" fill="#16a34a"/><text x="${i * 50 + 25}" y="114" font-size="9" text-anchor="middle" fill="currentColor">${k.split(' ')[0]}</text><text x="${i * 50 + 25}" y="${96 - h}" font-size="8" text-anchor="middle" fill="currentColor">${last6[k] ? C.shortINR(last6[k]).replace('₹', '') : ''}</text>`; }).join('')}</svg></div>
    <p class="muted small">Commission = premium × commission %. Month = policy start month. Tick "Received" when the insurer pays you.</p>
    ${keys.map(k => `<div class="card"><h3>${C.monthLabel(k)} - ${C.formatINR(by[k].total)} <span class="muted small">(received ${C.formatINR(by[k].received)}, pending ${C.formatINR(by[k].pending)})</span></h3>
      ${S.policies.filter(p => C.monthKey(p.startDate) === k).map(p => { const l = leadById(p.leadId); return `<label class="switch"><span><b>${esc(l ? l.name : '?')}</b> · ${esc(p.insurer)}<br><span class="muted small">${C.formatINR(p.premium)} × ${p.commissionPct}% = <b>${C.formatINR(C.commissionAmount(p))}</b></span></span><span class="small">Received <input type="checkbox" data-act="comm-toggle" data-id="${p.id}" ${p.commissionReceived ? 'checked' : ''}></span></label>`; }).join('')}</div>`).join('') || '<div class="empty">No policies yet. Convert a lead to customer to add a policy.</div>'}`;
  }

  function vTemplates() {
    return `<div class="banner info">Placeholders: <b>{name}</b> <b>{product}</b> <b>{amount}</b> <b>{date}</b> <b>{agent}</b>. Messages open in WhatsApp one at a time - you press Send yourself. No bulk or automatic sending.</div>
    <div class="list">${S.templates.map(t => `<div class="item" data-act="tpl-edit" data-id="${t.id}"><div class="main"><div class="t">${esc(t.name)}</div><div class="s">${esc(t.body)}</div></div><span>✎</span></div>`).join('')}</div>
    <div class="btn-row" style="margin-top:12px"><button class="btn primary" data-act="tpl-edit">+ New template</button><button class="btn" data-act="tpl-reset">Restore defaults</button></div>`;
  }

  function vData() {
    const lb = kv('lastBackup');
    return `<div class="banner">⚠ <b>Your data is stored only on this phone</b> (in this browser). If you clear browser data, uninstall, or lose the phone, it is gone. Take a backup <b>every week</b> and keep the file in Google Drive or email it to yourself. Last backup: <b>${lb ? C.fmtDate(lb) : 'never'}</b></div>
    <div class="card"><h3>Backup & restore</h3><div class="btn-row"><button class="btn primary" data-act="backup">⬇ Download backup (JSON)</button></div>
      <div class="field"><label for="restoreFile">Restore from a backup file (replaces all current data)</label><input type="file" id="restoreFile" accept=".json,application/json"></div></div>
    <div class="card"><h3>Export</h3><div class="btn-row"><button class="btn" data-act="export-xlsx">Excel (leads + policies + follow-ups)</button><button class="btn" data-act="export-csv">Leads CSV</button></div></div>
    <div class="card"><h3>Import leads from Excel / CSV</h3><p class="muted small">First row must be column headings. Name and phone are required. You can match columns on the next step.</p>
      <div class="field"><label for="importFile">Choose .xlsx, .xls or .csv file</label><input type="file" id="importFile" accept=".xlsx,.xls,.csv,text/csv"></div>
      <div id="importArea">${UI.importState ? importMappingHTML() : ''}</div>
      <button class="btn sm" data-act="sample-csv">Download sample CSV</button></div>
    <div class="card"><h3>Demo data</h3><p class="muted small">Fictional names and numbers to try the app.</p><div class="btn-row"><button class="btn" data-act="demo-load">Load demo data</button><button class="btn danger" data-act="demo-clear">Clear demo data</button></div></div>`;
  }
  const IMPORT_FIELDS = [['name', 'Name *'], ['phone', 'Phone *'], ['altPhone', 'Alt phone'], ['email', 'Email'], ['city', 'City'], ['dob', 'DOB'], ['age', 'Age'], ['product', 'Product'], ['amount', 'Sum assured / budget'], ['source', 'Source'], ['stage', 'Stage'], ['tags', 'Tags'], ['notes', 'Notes'], ['consent', 'Consent (Yes/No)']];
  function importPreview() {
    const st = UI.importState; const existing = S.leads.slice(); const seen = new Set();
    return st.rows.map(r => {
      const lead = C.mapRow(r, st.mapping); const v = C.validateLead(lead, existing);
      const dupFile = v.phone && seen.has(v.phone); if (v.phone) seen.add(v.phone);
      return { lead, ok: v.ok, dup: v.warnings.length > 0 || dupFile, err: Object.values(v.errors).join('; ') };
    });
  }
  function importMappingHTML() {
    const st = UI.importState; const pv = importPreview();
    const ok = pv.filter(p => p.ok && !p.dup).length, dup = pv.filter(p => p.ok && p.dup).length, bad = pv.filter(p => !p.ok).length;
    return `<h4>Match columns (${esc(st.fileName)}, ${st.rows.length} rows)</h4>
      <div class="row2">${IMPORT_FIELDS.map(([f, label]) => `<div class="field"><label>${label}</label><select data-map="${f}"><option value="">- skip -</option>${opts(st.headers, st.mapping[f])}</select></div>`).join('')}</div>
      <h4>Preview</h4><div class="scroll-x"><table class="simple"><tr><th>#</th><th>Name</th><th>Phone</th><th>Product</th><th>Status</th></tr>${pv.slice(0, 8).map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.lead.name)}</td><td>${esc(p.lead.phone)}</td><td>${esc(p.lead.product)}</td><td>${!p.ok ? '<span style="color:var(--danger)">✕ ' + esc(p.err) + '</span>' : p.dup ? '<span style="color:var(--warn)">Duplicate</span>' : '✓'}</td></tr>`).join('')}</table></div>
      <p class="small"><b>${ok}</b> ready · <b>${dup}</b> duplicates · <b>${bad}</b> invalid (skipped)</p>
      <label class="check"><input type="checkbox" id="impDup"> <span>Also import duplicates (same phone already in CRM)</span></label>
      <label class="check"><input type="checkbox" id="impConsent"> <span>All these people agreed to be contacted by call/WhatsApp (sets consent = today when the file has no consent column)</span></label>
      <div class="btn-row"><button class="btn" data-act="import-cancel">Cancel</button><button class="btn primary" data-act="import-go" ${ok + dup ? '' : 'disabled'}>Import</button></div>`;
  }

  function vSettings() {
    const pin = !!kv('pinHash');
    return `<form class="card" id="settingsForm"><h3>Your profile (used in WhatsApp messages as {agent})</h3>
      <div class="field"><label>Agent name</label><input name="agentName" value="${esc(kv('agentName', ''))}" placeholder="e.g. Ravi Kumar"></div>
      <div class="field"><label>Agency / company</label><input name="agencyName" value="${esc(kv('agencyName', ''))}"></div>
      <div class="field"><label>Your phone</label><input name="agentPhone" inputmode="tel" value="${esc(kv('agentPhone', ''))}"></div>
      <div class="field"><label>IRDAI licence / POSP code (optional)</label><input name="licence" value="${esc(kv('licence', ''))}"></div>
      <label class="check"><input type="checkbox" name="signAgency" ${kv('signAgency') ? 'checked' : ''}><span>Add agency name after my name in messages</span></label>
      <button class="btn primary block" type="submit">Save profile</button></form>
    <div class="card"><h3>Security</h3><p class="muted small">${pin ? 'PIN lock is ON. The app asks for your PIN when opened.' : 'Protect customer data with a 4-digit PIN.'}</p>
      <div class="btn-row"><button class="btn primary" data-act="pin-set">${pin ? 'Change PIN' : 'Set PIN'}</button>${pin ? '<button class="btn danger" data-act="pin-remove">Remove PIN</button>' : ''}</div></div>
    <div class="card"><h3>Appearance</h3><label class="switch"><span>Dark mode</span><input type="checkbox" data-act="dark-toggle" ${kv('dark') ? 'checked' : ''}></label></div>
    <div class="card"><h3>Data</h3><div class="btn-row"><a class="btn" href="#/data">Backup / import / export</a><button class="btn danger" data-act="wipe">Delete ALL data</button></div></div>
    <p class="muted small" style="text-align:center">LeadMitra CRM v${APP_VERSION} · works offline · no account, no server</p>`;
  }

  function vMore() {
    const it = (href, ic, t, s) => `<a class="item" href="${href}"><span class="ic">${ic}</span><div class="main"><div class="t">${t}</div><div class="s">${s}</div></div></a>`;
    return `<div class="list menu-list">
      ${it('#/renewals', '🔁', 'Renewals', 'Due in 60/30/7 days and overdue')}
      ${it('#/commissions', '₹', 'Commissions', 'Monthly totals, received / pending')}
      ${it('#/templates', '💬', 'WhatsApp templates', 'Edit message templates')}
      ${it('#/data', '⇅', 'Import / Export / Backup', 'Excel import, Excel export, JSON backup')}
      ${it('#/settings', '⚙', 'Settings', 'Profile, PIN lock, dark mode')}
      ${it('#/help', '❓', 'Help & compliance', 'How to use, DND / consent rules, privacy')}
    </div>${UI.installEvt ? '<button class="btn primary block" style="margin-top:12px" data-act="install">Install app on home screen</button>' : ''}`;
  }

  function vHelp() {
    return `<div class="card help"><h3>Quick start</h3><ol>
      <li>Settings → enter your name (used as {agent} in messages) and set a PIN.</li>
      <li>Add leads with <b>+</b> or import your Excel sheet (More → Import).</li>
      <li>Open a lead → <b>Call</b> (your phone dialer opens) → come back and log the outcome and next follow-up.</li>
      <li><b>WhatsApp</b> opens a chat with a ready message. You review and press Send yourself.</li>
      <li>Move leads through stages. When payment is done, mark <b>Won</b> and add the policy - renewals and commission are tracked automatically.</li>
      <li>Check <b>Follow-ups</b> every morning. Back up weekly.</li></ol>
      <h3>Install on Android</h3><p>Open the app link in Chrome → ⋮ menu → <b>Add to Home screen</b> / <b>Install app</b>. It then works offline.</p>
      <h3>Compliance - please read</h3><ul>
      <li><b>Consent first:</b> only call or message people who agreed to be contacted. Record the consent and date on each lead. The app warns you when consent is missing.</li>
      <li><b>Promotional calls (TRAI TCCCPR):</b> businesses making promotional / telemarketing calls in India must use a DLT-registered <b>140-series</b> number. Calls from a personal 10-digit mobile should be limited to people who consented or existing customers you service. Service and transactional calls by financial entities are moving to the <b>1600-series</b>.</li>
      <li><b>Respect DND:</b> if a number is on the National Customer Preference Register (DND) or the person asked not to be called, tick the DND flag. The app warns before calling.</li>
      <li><b>WhatsApp:</b> message only opted-in contacts, one at a time. Do not send bulk or automated messages from a personal account - it can get your number banned and breaks WhatsApp's rules.</li>
      <li><b>IRDAI:</b> only licensed agents / POSPs may solicit insurance. Do not mis-sell; share official brochures and benefit illustrations from the insurer.</li>
      <li><b>Privacy (DPDP Act 2023):</b> all data stays on this device. Nothing is uploaded to any server by this app. Collect only what you need, delete data when a person asks, protect the phone with a PIN, and keep backup files private.</li></ul>
      <h3>Notes</h3><ul><li>Reminders pop up only while the app is open (no server push).</li><li>All times are Indian Standard Time (IST).</li><li>This tool does not give legal advice; check current TRAI/IRDAI rules with your insurer.</li></ul></div>`;
  }

  /* ---------------- forms ---------------- */
  function leadForm(id) {
    const l = id ? leadById(id) : { stage: 'New', product: 'Term', source: 'Referral', consent: false, dnd: false, tags: [] };
    const field = (name, label, type, val, extra) => `<div class="field"><label for="f_${name}">${label}</label><input id="f_${name}" name="${name}" type="${type || 'text'}" value="${esc(val || '')}" ${extra || ''}><span class="err" data-err="${name}"></span></div>`;
    openModal(id ? 'Edit lead' : 'New lead', `<form id="leadForm" novalidate>
      ${field('name', 'Full name *', 'text', l.name, 'autocomplete="off" required')}
      ${field('phone', 'Mobile (+91) *', 'tel', l.phone, 'inputmode="tel" placeholder="10-digit mobile" required')}
      <p class="warn-text" id="dupWarn"></p>
      <div class="row2">${field('altPhone', 'Alt phone', 'tel', l.altPhone, 'inputmode="tel"')}${field('city', 'City', 'text', l.city)}</div>
      ${field('email', 'Email', 'email', l.email, 'inputmode="email"')}
      <div class="row2">${field('dob', 'Date of birth', 'date', l.dob)}${field('age', 'Age (if DOB unknown)', 'number', l.age, 'min="0" max="120" inputmode="numeric"')}</div>
      <div class="row2"><div class="field"><label>Product interest</label><select name="product">${opts(C.PRODUCTS, l.product)}</select></div>
      <div class="field"><label>Source</label><select name="source">${opts(C.SOURCES, l.source)}</select></div></div>
      <div class="row2">${field('amount', 'Sum assured / budget (₹)', 'number', l.amount, 'min="0" inputmode="numeric"')}<div class="field"><label>Stage</label><select name="stage">${opts(C.STAGES, l.stage, C.stageLabel)}</select></div></div>
      ${field('tags', 'Tags (comma separated)', 'text', (l.tags || []).join(', '), 'placeholder="hot, family, NRI"')}
      <div class="field"><label for="f_notes">Notes</label><textarea id="f_notes" name="notes">${esc(l.notes || '')}</textarea></div>
      <label class="check"><input type="checkbox" name="consent" id="f_consent" ${l.consent ? 'checked' : ''}><span><b>Lead agreed to be contacted by call/WhatsApp</b></span></label>
      ${field('consentDate', 'Consent date', 'date', l.consentDate || (l.consent ? '' : C.todayIST()))}
      <label class="check"><input type="checkbox" name="dnd" ${l.dnd ? 'checked' : ''}><span><b>DND</b> - number is on DND / asked not to be called</span></label>
      <button class="btn primary block" type="submit" id="leadSave">Save lead</button></form>`, body => {
      const form = $('#leadForm', body); let confirmedDup = false;
      const checkDup = () => { const v = C.validateLead({ ...formData(form), id: l.id }, S.leads); $('#dupWarn', body).textContent = v.warnings.join(' '); confirmedDup = false; $('#leadSave', body).textContent = 'Save lead'; };
      $('#f_phone', body).addEventListener('input', checkDup);
      $('#f_dob', body).addEventListener('change', e => { const a = C.ageFromDob(e.target.value); if (a !== null) $('#f_age', body).value = a; });
      form.addEventListener('submit', async e => {
        e.preventDefault(); const d = formData(form);
        d.consentDate = d.consent ? (d.consentDate || C.todayIST()) : ''; const v = C.validateLead({ ...d, id: l.id }, S.leads);
        $$('[data-err]', body).forEach(x => { x.textContent = v.errors[x.dataset.err] || ''; });
        if (!v.ok) { toast('Please fix the highlighted fields'); return; }
        if (v.warnings.length && !confirmedDup) { $('#dupWarn', body).textContent = v.warnings.join(' ') + ' - tap Save again to keep both.'; confirmedDup = true; $('#leadSave', body).textContent = 'Save anyway (duplicate)'; return; }
        const isNew = !l.id; const oldStage = l.stage;
        const lead = { ...l, ...d, phone: v.phone, altPhone: C.normalizePhone(d.altPhone) || '', name: d.name.trim(), email: d.email.trim(), city: d.city.trim(),
          amount: Number(d.amount) || 0, age: d.dob ? C.ageFromDob(d.dob) : (Number(d.age) || null), tags: C.parseTags(d.tags) };
        if (isNew) { lead.id = C.uid('lead'); lead.createdAt = new Date().toISOString(); lead.stage = 'New'; }
        await saveLead(lead);
        if (isNew) { await addActivity(lead.id, 'created', `Lead created (source: ${lead.source})`); if (d.stage !== 'New') await setStage(lead, d.stage); }
        else { await addActivity(lead.id, 'edit', 'Details updated'); if (oldStage !== d.stage) { lead.stage = oldStage; await setStage(lead, d.stage); } }
        closeModal(); toast(isNew ? 'Lead added' : 'Lead saved');
        if (isNew) location.hash = '#/lead/' + lead.id; else rerender();
      });
    });
  }

  function contactWarnings(l, kind) {
    const w = [];
    if (!l.consent) w.push('No consent recorded for this lead. Contact only people who agreed to be contacted.');
    if (l.dnd && kind === 'call') w.push('This number is marked DND. Promotional calls to DND numbers are not allowed.');
    if (l.dnd && kind === 'wa') w.push('This lead is marked DND / asked not to be contacted.');
    return w;
  }
  function startCall(id, skipWarn) {
    const l = leadById(id); if (!l) return;
    const w = contactWarnings(l, 'call');
    if (w.length && !skipWarn) {
      openModal('Before you call', `<div class="banner">${w.map(esc).join('<br>')}</div><p class="small muted">Promotional calls must come from a DLT-registered 140-series number. Service calls to existing customers are fine.</p>
        <div class="btn-row"><button class="btn" data-close>Cancel</button><a class="btn danger" id="callAnyway" href="${C.telLink(l.phone)}">Call anyway</a></div>`, b => {
        $('#callAnyway', b).addEventListener('click', () => { addActivity(id, 'call', 'Call placed despite warning: ' + w.join(' '), { warning: true }); setTimeout(() => logCallForm(id), 300); });
      });
      return;
    }
    const a = document.createElement('a'); a.href = C.telLink(l.phone); a.style.display = 'none'; document.body.appendChild(a);
    try { a.click(); } catch (e) { /* ignore */ } a.remove();
    setTimeout(() => logCallForm(id), 300);
  }
  function logCallForm(id) {
    const l = leadById(id); if (!l) return;
    const tom = C.addDays(C.todayIST(), 1) + 'T11:00';
    openModal('Log call - ' + l.name, `<form id="callForm"><div class="field"><label>Outcome</label><div class="list">${C.CALL_OUTCOMES.map((o, i) => `<label class="check" style="margin:0"><input type="radio" name="outcome" value="${o}" ${i === 0 ? 'checked' : ''}><span>${o}</span></label>`).join('')}</div></div>
      <div class="field"><label>Notes</label><textarea name="notes" placeholder="What did they say?"></textarea></div>
      <div class="field"><label>Next follow-up (IST, optional)</label><input type="datetime-local" name="next" id="callNext" value=""></div>
      <div class="btn-row"><button type="button" class="btn sm" data-quick="1">Tomorrow 11 AM</button><button type="button" class="btn sm" data-quick="3">In 3 days</button><button type="button" class="btn sm" data-quick="7">Next week</button></div>
      <button class="btn primary block" type="submit">Save call log</button></form>`, b => {
      $$('[data-quick]', b).forEach(btn => btn.onclick = () => { $('#callNext', b).value = C.addDays(C.todayIST(), Number(btn.dataset.quick)) + 'T11:00'; });
      $$('input[name=outcome]', b).forEach(r => r.onchange = () => { if (['No answer', 'Busy', 'Call back'].includes(r.value) && !$('#callNext', b).value) $('#callNext', b).value = tom; });
      $('#callForm', b).addEventListener('submit', async e => {
        e.preventDefault(); const outcome = ($('input[name=outcome]:checked', b) || {}).value; const notes = $('textarea[name=notes]', b).value.trim(); const next = $('#callNext', b).value;
        await addActivity(id, 'call', `Call: ${outcome}${notes ? ' - ' + notes : ''}`, { outcome, notes });
        if (next) { await saveTask({ id: C.uid('task'), leadId: id, title: outcome === 'Call back' ? 'Call back' : 'Follow-up call', due: next, note: notes, done: false, createdAt: new Date().toISOString() }); await addActivity(id, 'task', 'Follow-up set for ' + C.fmtDateTime(next)); }
        if (outcome === 'Connected' && l.stage === 'New') await setStage(l, 'Contacted');
        if (outcome === 'Not interested' && !['Won', 'Lost'].includes(l.stage)) { closeModal(); if (await confirmBox('Mark as Lost?', `${esc(l.name)} is not interested. Move to Lost?`, 'Mark Lost')) await setStage(l, 'Lost'); rerender(); toast('Call logged'); return; }
        closeModal(); rerender(); toast('Call logged');
      });
    });
  }

  function waContext(l, tplId, policyId) {
    const pol = policyId ? S.policies.find(p => p.id === policyId) : S.policies.filter(p => p.leadId === l.id).sort((a, b) => a.renewalDate.localeCompare(b.renewalDate))[0];
    const nextTask = S.tasks.filter(t => t.leadId === l.id && !t.done).sort((a, b) => a.due.localeCompare(b.due))[0];
    const agent = kv('signAgency') && kv('agencyName') ? agentName() + ', ' + kv('agencyName') : agentName();
    const isRenewal = tplId === 'tpl_renewal' && pol;
    return { name: l.name.split(' ')[0], product: isRenewal ? (pol.plan || l.product) : l.product, amount: isRenewal ? pol.premium : l.amount, date: isRenewal ? pol.renewalDate : (nextTask ? nextTask.due.slice(0, 10) : C.todayIST()), agent };
  }
  function waForm(id, tplId, policyId) {
    const l = leadById(id); if (!l) return;
    tplId = tplId || (S.templates[0] || {}).id; const w = contactWarnings(l, 'wa');
    const tpl = S.templates.find(t => t.id === tplId) || S.templates[0] || { body: '' };
    openModal('WhatsApp - ' + l.name, `${w.length ? `<div class="banner">${w.map(esc).join('<br>')}</div><label class="check"><input type="checkbox" id="waAck"><span>I confirm this person opted in to WhatsApp messages from me</span></label>` : ''}
      <div class="field"><label>Template</label><select id="waTpl">${S.templates.map(t => `<option value="${t.id}" ${t.id === tpl.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Message (edit before sending)</label><textarea id="waText" rows="6">${esc(C.fillTemplate(tpl.body, waContext(l, tpl.id, policyId)))}</textarea></div>
      <a class="btn green block" id="waGo" target="_blank" rel="noopener" href="#">💬 Open WhatsApp</a>
      <p class="muted small">Opens WhatsApp with this message for ${C.displayPhone(l.phone)}. You press Send in WhatsApp.</p>`, b => {
      const go = $('#waGo', b), txt = $('#waText', b), ack = $('#waAck', b);
      const upd = () => { go.href = C.waLink(l.phone, txt.value); go.classList.toggle('disabled', !!ack && !ack.checked); go.style.opacity = ack && !ack.checked ? .5 : 1; };
      $('#waTpl', b).onchange = e => { const t = S.templates.find(x => x.id === e.target.value); txt.value = C.fillTemplate(t.body, waContext(l, t.id, policyId)); upd(); };
      txt.oninput = upd; if (ack) ack.onchange = upd; upd();
      go.addEventListener('click', async e => {
        if (ack && !ack.checked) { e.preventDefault(); toast('Tick the opt-in confirmation first'); return; }
        const t = S.templates.find(x => x.id === $('#waTpl', b).value);
        await addActivity(id, 'whatsapp', `WhatsApp sent (${t ? t.name : 'custom'}): ${txt.value.slice(0, 120)}${txt.value.length > 120 ? '…' : ''}`, { template: t && t.id, text: txt.value });
        if (l.stage === 'New') await setStage(l, 'Contacted');
        setTimeout(() => { closeModal(); rerender(); toast('WhatsApp logged'); }, 200);
      });
    });
  }

  function taskForm(leadId, taskId) {
    const t = taskId ? S.tasks.find(x => x.id === taskId) : { leadId, title: 'Follow-up call', due: C.addDays(C.todayIST(), 1) + 'T11:00', note: '' };
    const leadSel = !t.leadId ? `<div class="field"><label>Lead</label><select name="leadId" required><option value="">Choose lead…</option>${S.leads.slice().sort((a, b) => a.name.localeCompare(b.name)).map(l => `<option value="${l.id}">${esc(l.name)} (${l.phone})</option>`).join('')}</select></div>` : '';
    openModal(taskId ? 'Edit follow-up' : 'New follow-up', `<form id="taskForm">${leadSel}
      <div class="field"><label>Task</label><input name="title" value="${esc(t.title)}" list="taskTitles" required><datalist id="taskTitles"><option>Follow-up call</option><option>Send quote</option><option>Collect documents</option><option>Payment follow-up</option><option>Renewal call</option><option>Meeting</option></datalist></div>
      <div class="field"><label>Due (IST)</label><input type="datetime-local" name="due" value="${esc(t.due)}" required></div>
      <div class="field"><label>Note</label><textarea name="note">${esc(t.note || '')}</textarea></div>
      <button class="btn primary block" type="submit">Save follow-up</button>${taskId ? `<button type="button" class="btn danger block" style="margin-top:8px" id="taskDel">Delete</button>` : ''}</form>`, b => {
      $('#taskForm', b).addEventListener('submit', async e => {
        e.preventDefault(); const d = formData(e.target); const lid = t.leadId || d.leadId;
        if (!lid) { toast('Choose a lead'); return; } if (!d.due) { toast('Choose a due date'); return; }
        const task = { ...t, id: t.id || C.uid('task'), leadId: lid, title: d.title.trim() || 'Follow-up', due: d.due, note: d.note.trim(), done: !!t.done, notified: t.due === d.due ? t.notified : false, createdAt: t.createdAt || new Date().toISOString() };
        await saveTask(task); await addActivity(lid, 'task', `${taskId ? 'Follow-up updated' : 'Follow-up added'}: ${task.title} on ${C.fmtDateTime(task.due)}`);
        closeModal(); rerender(); toast('Follow-up saved');
      });
      const del = $('#taskDel', b); if (del) del.onclick = async () => { S.tasks = S.tasks.filter(x => x.id !== taskId); await DB.del('tasks', taskId); closeModal(); rerender(); toast('Deleted'); };
    });
  }

  function policyForm(leadId, policyId) {
    const p = policyId ? S.policies.find(x => x.id === policyId) : { leadId, insurer: '', plan: '', policyNo: '', premium: '', mode: 'yearly', startDate: C.todayIST(), renewalDate: C.defaultRenewalDate(C.todayIST(), 'yearly'), commissionPct: '', commissionReceived: false };
    const l = leadById(p.leadId);
    openModal(policyId ? 'Edit policy' : 'Add policy - ' + (l ? l.name : ''), `<form id="polForm">
      ${!policyId && l && !l.isCustomer ? '<div class="banner info">Saving a policy converts this lead to a customer (stage: Payment Done / Won).</div>' : ''}
      <div class="field"><label>Insurer *</label><input name="insurer" value="${esc(p.insurer)}" list="insurers" required><datalist id="insurers">${['LIC', 'HDFC Life', 'ICICI Prudential Life', 'SBI Life', 'Max Life (Axis Max Life)', 'Tata AIA', 'Bajaj Allianz', 'Star Health', 'Niva Bupa', 'Care Health', 'ICICI Lombard', 'HDFC ERGO', 'New India Assurance', 'Digit'].map(x => `<option>${x}</option>`).join('')}</datalist></div>
      <div class="row2"><div class="field"><label>Plan</label><input name="plan" value="${esc(p.plan)}"></div><div class="field"><label>Policy no.</label><input name="policyNo" value="${esc(p.policyNo)}"></div></div>
      <div class="row2"><div class="field"><label>Premium (₹) *</label><input name="premium" type="number" min="0" inputmode="numeric" value="${esc(p.premium)}" required></div><div class="field"><label>Mode</label><select name="mode" id="polMode">${opts(Object.keys(C.MODES), p.mode, m => C.MODE_LABEL[m])}</select></div></div>
      <div class="row2"><div class="field"><label>Start date</label><input type="date" name="startDate" id="polStart" value="${esc(p.startDate)}" required></div><div class="field"><label>Next renewal / due date</label><input type="date" name="renewalDate" id="polRen" value="${esc(p.renewalDate)}" required></div></div>
      <div class="row2"><div class="field"><label>Commission %</label><input name="commissionPct" type="number" min="0" max="100" step="0.01" inputmode="decimal" value="${esc(p.commissionPct)}"></div><div class="field"><label>Commission</label><input id="polComm" disabled value=""></div></div>
      <label class="check"><input type="checkbox" name="commissionReceived" ${p.commissionReceived ? 'checked' : ''}><span>Commission received</span></label>
      <button class="btn primary block" type="submit">Save policy</button>${policyId ? '<button type="button" class="btn danger block" style="margin-top:8px" id="polDel">Delete policy</button>' : ''}</form>`, b => {
      const f = $('#polForm', b); let renTouched = !!policyId;
      const calc = () => { const d = formData(f); $('#polComm', b).value = C.formatINR(C.commissionAmount(d)); };
      const ren = () => { if (!renTouched) $('#polRen', b).value = C.defaultRenewalDate($('#polStart', b).value, $('#polMode', b).value); };
      $('#polRen', b).addEventListener('change', () => { renTouched = true; });
      $('#polStart', b).addEventListener('change', ren); $('#polMode', b).addEventListener('change', ren); f.addEventListener('input', calc); calc();
      f.addEventListener('submit', async e => {
        e.preventDefault(); const d = formData(f);
        if (!d.insurer.trim() || !(Number(d.premium) > 0)) { toast('Insurer and premium are required'); return; }
        const pol = { ...p, ...d, id: p.id || C.uid('pol'), insurer: d.insurer.trim(), premium: Number(d.premium), commissionPct: Number(d.commissionPct) || 0, updatedAt: new Date().toISOString() };
        await savePolicy(pol);
        await addActivity(pol.leadId, 'policy', `${policyId ? 'Policy updated' : 'Policy added'}: ${pol.insurer} ${pol.plan || ''} ${C.formatINR(pol.premium)} (${C.MODE_LABEL[pol.mode]}), renewal ${C.fmtDate(pol.renewalDate)}`);
        const lead = leadById(pol.leadId); if (lead && lead.stage !== 'Won') await setStage(lead, 'Won'); else if (lead && !lead.isCustomer) { lead.isCustomer = true; await saveLead(lead); }
        closeModal(); rerender(); toast('Policy saved');
      });
      const del = $('#polDel', b); if (del) del.onclick = async () => { if (!(await confirmBox('Delete policy?', 'This removes the policy and its commission record.', 'Delete', true))) return; S.policies = S.policies.filter(x => x.id !== policyId); await DB.del('policies', policyId); rerender(); toast('Policy deleted'); };
    });
  }

  function tplForm(id) {
    const t = id ? S.templates.find(x => x.id === id) : { name: '', body: '' };
    openModal(id ? 'Edit template' : 'New template', `<form id="tplForm"><div class="field"><label>Name</label><input name="name" value="${esc(t.name)}" required></div>
      <div class="field"><label>Message</label><textarea name="body" rows="7" required>${esc(t.body)}</textarea></div>
      <p class="muted small">Use {name} {product} {amount} {date} {agent}</p><p class="small"><b>Preview:</b></p><div class="preview-msg" id="tplPrev"></div>
      <button class="btn primary block" style="margin-top:12px" type="submit">Save template</button>${id ? '<button type="button" class="btn danger block" style="margin-top:8px" id="tplDel">Delete</button>' : ''}</form>`, b => {
      const f = $('#tplForm', b); const prev = () => { $('#tplPrev', b).textContent = C.fillTemplate(f.body.value, { name: 'Priya', product: 'Health', amount: 500000, date: C.todayIST(), agent: agentName() }); };
      f.addEventListener('input', prev); prev();
      f.addEventListener('submit', async e => { e.preventDefault(); const d = formData(f); if (!d.name.trim() || !d.body.trim()) return; const nt = { id: t.id || C.uid('tpl'), name: d.name.trim(), body: d.body }; const i = S.templates.findIndex(x => x.id === nt.id); if (i >= 0) S.templates[i] = nt; else S.templates.push(nt); await DB.put('templates', nt); closeModal(); rerender(); toast('Template saved'); });
      const del = $('#tplDel', b); if (del) del.onclick = async () => { S.templates = S.templates.filter(x => x.id !== id); await DB.del('templates', id); closeModal(); rerender(); toast('Template deleted'); };
    });
  }

  /* ---------------- PIN lock ---------------- */
  let pinBuf = '';
  function showLock() { pinBuf = ''; drawPin(); $('#pinErr').textContent = ''; $('#lock').classList.remove('hidden'); }
  function drawPin() { $$('#pinDots span').forEach((s, i) => s.classList.toggle('on', i < pinBuf.length)); }
  function buildKeypad() {
    $('#keypad').innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map(k => k ? `<button type="button" data-k="${k}" aria-label="${k === '⌫' ? 'Delete' : k}">${k}</button>` : '<span></span>').join('');
    $('#keypad').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) pinKey(b.dataset.k); });
    document.addEventListener('keydown', e => { if ($('#lock').classList.contains('hidden')) return; if (/^\d$/.test(e.key)) pinKey(e.key); else if (e.key === 'Backspace') pinKey('⌫'); });
  }
  function pinKey(k) {
    if (k === '⌫') pinBuf = pinBuf.slice(0, -1); else if (pinBuf.length < 4) pinBuf += k;
    drawPin();
    if (pinBuf.length === 4) {
      if (C.hashPin(pinBuf, kv('pinSalt')) === kv('pinHash')) { $('#lock').classList.add('hidden'); pinBuf = ''; UI.unlocked = true; onUnlocked(); }
      else { $('#pinErr').textContent = 'Wrong PIN, try again'; pinBuf = ''; setTimeout(drawPin, 150); }
    }
  }
  function pinForm() {
    openModal(kv('pinHash') ? 'Change PIN' : 'Set PIN', `<form id="pinForm">${kv('pinHash') ? '<div class="field"><label>Current PIN</label><input name="cur" type="password" inputmode="numeric" maxlength="4" autocomplete="off"></div>' : ''}
      <div class="field"><label>New 4-digit PIN</label><input name="p1" type="password" inputmode="numeric" maxlength="4" autocomplete="off"></div>
      <div class="field"><label>Confirm PIN</label><input name="p2" type="password" inputmode="numeric" maxlength="4" autocomplete="off"></div><p class="err" id="pinFormErr"></p>
      <p class="muted small">If you forget the PIN you will need to clear the app's site data in Chrome (and restore from backup). The PIN is stored as a salted hash.</p>
      <button class="btn primary block" type="submit">Save PIN</button></form>`, b => {
      $('#pinForm', b).addEventListener('submit', async e => {
        e.preventDefault(); const d = formData(e.target); const err = $('#pinFormErr', b);
        if (kv('pinHash') && C.hashPin(d.cur, kv('pinSalt')) !== kv('pinHash')) { err.textContent = 'Current PIN is wrong'; return; }
        if (!C.validPin(d.p1)) { err.textContent = 'PIN must be exactly 4 digits'; return; }
        if (d.p1 !== d.p2) { err.textContent = 'PINs do not match'; return; }
        const salt = C.uid('s'); await setKV('pinSalt', salt); await setKV('pinHash', C.hashPin(d.p1, salt));
        closeModal(); rerender(); toast('PIN set. App will ask for it when opened.');
      });
    });
  }

  /* ---------------- import / export ---------------- */
  let xlsxP = null;
  function ensureXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    if (!xlsxP) xlsxP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = () => res(window.XLSX); s.onerror = () => { xlsxP = null; rej(new Error('Could not load Excel library')); }; document.head.appendChild(s); });
    return xlsxP;
  }
  async function readWorkbook(file) {
    await ensureXLSX();
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => { try { const wb = XLSX.read(new Uint8Array(r.result), { type: 'array', cellDates: true }); res(wb); } catch (e) { rej(e); } };
      r.onerror = () => rej(r.error); r.readAsArrayBuffer(file);
    });
  }
  async function onImportFile(file) {
    try {
      const wb = await readWorkbook(file); const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { defval: '', raw: false, dateNF: 'dd-mm-yyyy' });
      if (!rows.length) { toast('No rows found in the file'); return; }
      const headers = Object.keys(rows[0]);
      UI.importState = { fileName: file.name, rows, headers, mapping: C.guessMapping(headers) };
      $('#importArea').innerHTML = importMappingHTML();
    } catch (e) { toast('Could not read file: ' + e.message, 4000); }
  }
  async function doImport() {
    const st = UI.importState; if (!st) return;
    const incDup = $('#impDup') && $('#impDup').checked, allConsent = $('#impConsent') && $('#impConsent').checked;
    const pv = importPreview(); let n = 0, skipped = 0; const today = C.todayIST(); const newLeads = [], acts = [];
    for (const p of pv) {
      if (!p.ok || (p.dup && !incDup)) { skipped++; continue; }
      const lead = { ...p.lead, id: C.uid('lead'), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), stage: p.lead.stage || 'New' };
      if (allConsent && !lead.consent) { lead.consent = true; lead.consentDate = today; }
      if (lead.stage === 'Won') { lead.isCustomer = true; lead.wonAt = today; }
      newLeads.push(lead); acts.push({ id: C.uid('act'), leadId: lead.id, type: 'import', text: 'Imported from ' + st.fileName, meta: {}, at: C.nowISTLocal() }); n++;
    }
    await DB.bulkPut('leads', newLeads); await DB.bulkPut('activities', acts);
    S.leads.push(...newLeads); S.activities.push(...acts); UI.importState = null;
    rerender(); toast(`Imported ${n} leads, skipped ${skipped}`, 4000);
  }
  function leadsRows() { return S.leads.map(l => ({ Name: l.name, Phone: l.phone, 'Alt Phone': l.altPhone || '', Email: l.email || '', City: l.city || '', DOB: C.fmtDate(l.dob), Age: l.dob ? C.ageFromDob(l.dob) : (l.age || ''), Product: l.product, 'Sum Assured': l.amount || '', Source: l.source, Stage: C.stageLabel(l.stage), Tags: (l.tags || []).join(', '), Notes: l.notes || '', Consent: l.consent ? 'Yes' : 'No', 'Consent Date': C.fmtDate(l.consentDate), DND: l.dnd ? 'Yes' : 'No', Created: C.fmtDate(C.isoToISTLocal(l.createdAt)) })); }
  async function exportXlsx() {
    try { await ensureXLSX(); } catch (e) { toast(e.message); return; }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(leadsRows().length ? leadsRows() : [{ Name: '' }]), 'Leads');
    const pol = S.policies.map(p => { const l = leadById(p.leadId) || {}; return { Customer: l.name || '', Phone: l.phone || '', Insurer: p.insurer, Plan: p.plan || '', 'Policy No': p.policyNo || '', Premium: Number(p.premium), Mode: C.MODE_LABEL[p.mode], 'Annual Premium': C.annualPremium(p), 'Start Date': C.fmtDate(p.startDate), 'Renewal Date': C.fmtDate(p.renewalDate), 'Commission %': p.commissionPct, Commission: C.commissionAmount(p), 'Commission Received': p.commissionReceived ? 'Yes' : 'No' }; });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(pol.length ? pol : [{ Customer: '' }]), 'Policies');
    const tasks = S.tasks.map(t => ({ Lead: (leadById(t.leadId) || {}).name || '', Task: t.title, Due: C.fmtDateTime(t.due), Done: t.done ? 'Yes' : 'No', Note: t.note || '' }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tasks.length ? tasks : [{ Lead: '' }]), 'Follow-ups');
    XLSX.writeFile(wb, `leadmitra-export-${C.fmtDate(C.todayIST())}.xlsx`); toast('Excel exported');
  }
  async function backup() {
    const data = await DB.dump(); const payload = { app: 'LeadMitra CRM', version: APP_VERSION, exportedAt: new Date().toISOString(), data };
    download(`leadmitra-backup-${C.fmtDate(C.todayIST())}.json`, JSON.stringify(payload, null, 1), 'application/json');
    await setKV('lastBackup', C.todayIST()); rerender(); toast('Backup downloaded. Keep it safe (Drive / email to yourself).', 4000);
  }
  async function restore(file) {
    try {
      const j = JSON.parse(await file.text()); const data = j.data || j;
      if (!Array.isArray(data.leads)) throw new Error('Not a LeadMitra backup');
      if (!(await confirmBox('Restore backup?', `This replaces ALL current data with ${data.leads.length} leads, ${(data.policies || []).length} policies from the file. Continue?`, 'Restore', true))) return;
      await DB.restore(data); await loadAll(); applyTheme(); rerender(); toast('Backup restored');
    } catch (e) { toast('Restore failed: ' + e.message, 4000); }
  }

  /* ---------------- demo data ---------------- */
  async function loadDemo() {
    const today = C.todayIST(); const d = n => C.addDays(today, n);
    const people = [
      ['Aarav Mehta (Demo)', '9000000101', 'Pune', 'Term', 10000000, 'Referral', 'Interested', '1990-04-12'],
      ['Diya Sharma (Demo)', '9000000102', 'Delhi', 'Health', 1000000, 'Instagram', 'Quote Sent', '1988-' + today.slice(5, 10)],
      ['Kabir Iyer (Demo)', '9000000103', 'Chennai', 'Motor', 25000, 'Walk-in', 'New', ''],
      ['Meera Nair (Demo)', '9000000104', 'Kochi', 'Life/Endowment', 2500000, 'Event', 'Documents', '1979-11-02'],
      ['Rohan Gupta (Demo)', '9000000105', 'Jaipur', 'ULIP', 500000, 'Facebook', 'Contacted', '1995-07-21'],
      ['Ananya Reddy (Demo)', '9000000106', 'Hyderabad', 'Health', 500000, 'Website', 'Won', '1985-01-30'],
      ['Vikram Singh (Demo)', '9000000107', 'Lucknow', 'Term', 15000000, 'Referral', 'Won', '1982-09-09'],
      ['Ishita Das (Demo)', '9000000108', 'Kolkata', 'Travel', 50000, 'Cold', 'Lost', ''],
      ['Arjun Patel (Demo)', '9000000109', 'Ahmedabad', 'Motor', 30000, 'Referral', 'Won', '1992-03-15'],
      ['Sneha Kulkarni (Demo)', '9000000110', 'Nagpur', 'Health', 1500000, 'Facebook', 'New', '1998-12-05'],
      ['Farhan Qureshi (Demo)', '9000000111', 'Bhopal', 'Term', 5000000, 'Instagram', 'Interested', ''],
      ['Lakshmi Pillai (Demo)', '9000000112', 'Coimbatore', 'Life/Endowment', 1000000, 'Walk-in', 'Contacted', '1975-06-18']
    ];
    const leads = [], acts = [], tasks = [], pols = []; const now = Date.now();
    people.forEach((p, i) => {
      const id = C.uid('lead'); const created = new Date(now - (40 - i * 3) * 86400000).toISOString();
      const l = { id, name: p[0], phone: p[1], altPhone: '', email: '', city: p[2], product: p[3], amount: p[4], source: p[5], stage: p[6], dob: p[7], age: p[7] ? C.ageFromDob(p[7]) : 30 + i, tags: ['demo'].concat(i % 3 === 0 ? ['hot'] : []), notes: 'Fictional demo lead.', consent: i !== 10, consentDate: i !== 10 ? d(-20) : '', dnd: i === 7, createdAt: created, updatedAt: created, demo: true };
      if (l.stage === 'Won') { l.isCustomer = true; l.wonAt = i === 5 ? d(-60) : today.slice(0, 8) + '01'; }
      leads.push(l);
      acts.push({ id: C.uid('act'), leadId: id, type: 'created', text: 'Lead created (source: ' + l.source + ')', meta: {}, at: C.isoToISTLocal(created), demo: true });
      if (i % 2 === 0) acts.push({ id: C.uid('act'), leadId: id, type: 'call', text: 'Call: Connected - discussed needs', meta: { outcome: 'Connected', notes: 'discussed needs' }, at: d(-3) + 'T10:30', demo: true });
    });
    const T = (li, title, due, done) => tasks.push({ id: C.uid('task'), leadId: leads[li].id, title, due, note: '', done: !!done, createdAt: new Date().toISOString(), demo: true });
    T(0, 'Send term quote comparison', today + 'T18:00'); T(1, 'Quote follow-up call', d(-1) + 'T11:00'); T(2, 'First call', today + 'T12:30');
    T(3, 'Collect documents', d(2) + 'T16:00'); T(4, 'Follow-up call', d(-2) + 'T15:00'); T(9, 'Intro call', d(1) + 'T11:00'); T(10, 'Meeting at office', d(4) + 'T17:00'); T(11, 'Call back', d(-5) + 'T10:00', true);
    const P = (li, insurer, plan, premium, mode, start, ren, pct, rec) => pols.push({ id: C.uid('pol'), leadId: leads[li].id, insurer, plan, policyNo: 'DEMO' + (1000 + pols.length), premium, mode, startDate: start, renewalDate: ren, commissionPct: pct, commissionReceived: rec, demo: true });
    P(5, 'Star Health', 'Family Health Optima', 18500, 'yearly', C.addMonths(d(25), -12), d(25), 15, true);
    P(6, 'HDFC Life', 'Click 2 Protect Super', 2100, 'monthly', today.slice(0, 8) + '01', d(5), 30, false);
    P(8, 'ICICI Lombard', 'Car Comprehensive', 14200, 'yearly', today.slice(0, 8) + '03', C.addMonths(today.slice(0, 8) + '03', 12), 15, false);
    P(8, 'Digit', 'Two-wheeler', 1800, 'yearly', C.addMonths(d(-4), -12), d(-4), 15, true);
    pols.forEach(p => acts.push({ id: C.uid('act'), leadId: p.leadId, type: 'policy', text: `Policy added: ${p.insurer} ${p.plan}`, meta: {}, at: p.startDate + 'T12:00', demo: true }));
    await DB.bulkPut('leads', leads); await DB.bulkPut('activities', acts); await DB.bulkPut('tasks', tasks); await DB.bulkPut('policies', pols);
    await loadAll(); rerender(); toast('Demo data loaded (12 fictional leads)');
  }
  async function clearDemo() {
    const ids = new Set(S.leads.filter(l => l.demo).map(l => l.id));
    for (const s of ['activities', 'tasks', 'policies']) { const del = S[s].filter(x => x.demo || ids.has(x.leadId)).map(x => x.id); await DB.bulkDel(s, del); }
    await DB.bulkDel('leads', [...ids]); await loadAll(); rerender(); toast('Demo data cleared');
  }

  /* ---------------- reminders ---------------- */
  async function checkReminders() {
    const now = C.nowISTLocal(); const due = S.tasks.filter(t => !t.done && !t.notified && t.due <= now);
    if (!due.length) return;
    for (const t of due) {
      const l = leadById(t.leadId); const body = `${l ? l.name : ''} · ${C.fmtDateTime(t.due)}`;
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg && reg.showNotification) reg.showNotification('Follow-up due: ' + t.title, { body, icon: 'icons/icon-192.png', tag: t.id }); else new Notification('Follow-up due: ' + t.title, { body }); } catch (e) { /* ignore */ }
      }
      t.notified = true; await DB.put('tasks', t);
    }
    toast(`⏰ ${due.length} follow-up${due.length > 1 ? 's' : ''} due now`, 4000);
    if (route().name === 'home' || route().name === 'tasks') rerender();
  }

  /* ---------------- theme ---------------- */
  function applyTheme() { document.body.classList.toggle('dark', !!kv('dark')); $('meta[name=theme-color]').setAttribute('content', kv('dark') ? '#0f1c36' : '#0b2a5b'); }

  /* ---------------- events ---------------- */
  const ACTIONS = {
    'open-lead': el => { location.hash = '#/lead/' + el.dataset.id; },
    call: el => startCall(el.dataset.id), 'log-call': el => logCallForm(el.dataset.id),
    wa: el => waForm(el.dataset.id, el.dataset.tpl, el.dataset.policy),
    'lead-edit': el => leadForm(el.dataset.id),
    'lead-delete': async el => { const l = leadById(el.dataset.id); if (await confirmBox('Delete lead?', `Delete ${esc(l.name)} with all calls, follow-ups and policies? This cannot be undone.`, 'Delete', true)) { await deleteLead(l.id); location.hash = '#/leads'; toast('Lead deleted'); } },
    move: async el => { const l = leadById(el.dataset.id); const i = C.STAGES.indexOf(l.stage) + Number(el.dataset.dir); if (i < 0 || i >= C.STAGES.length) return; await setStage(l, C.STAGES[i]); afterStage(l); },
    'pipe-view': el => { UI.pipeView = el.dataset.v; render(); },
    'task-tab': el => { UI.taskTab = el.dataset.v; render(); },
    'task-new': el => taskForm(el.dataset.id), 'task-edit': el => taskForm(null, el.dataset.id),
    'task-done': async el => { const t = S.tasks.find(x => x.id === el.dataset.id); t.done = true; t.doneAt = new Date().toISOString(); await saveTask(t); await addActivity(t.leadId, 'task', 'Follow-up done: ' + t.title); rerender(); toast('Marked done'); },
    'task-undo': async el => { const t = S.tasks.find(x => x.id === el.dataset.id); t.done = false; await saveTask(t); rerender(); },
    'policy-new': el => policyForm(el.dataset.id), 'policy-edit': el => policyForm(null, el.dataset.id),
    renewed: async el => { const p = S.policies.find(x => x.id === el.dataset.id); const old = p.renewalDate; p.renewalDate = C.nextRenewal(p); await savePolicy(p); await addActivity(p.leadId, 'policy', `Renewed ${p.insurer} ${p.plan || ''}: due ${C.fmtDate(old)} → next ${C.fmtDate(p.renewalDate)}`); rerender(); toast('Renewal recorded, next due ' + C.fmtDate(p.renewalDate)); },
    'note-add': async el => { const inp = $('#noteInput'); const v = inp.value.trim(); if (!v) return; await addActivity(el.dataset.id, 'note', 'Note: ' + v); rerender(); toast('Note added'); },
    'tpl-edit': el => tplForm(el.dataset.id), 'tpl-reset': async () => { if (!(await confirmBox('Restore default templates?', 'Default templates will be restored (your custom templates stay).', 'Restore'))) return; for (const t of C.DEFAULT_TEMPLATES) { const i = S.templates.findIndex(x => x.id === t.id); if (i >= 0) S.templates[i] = { ...t }; else S.templates.push({ ...t }); await DB.put('templates', t); } rerender(); toast('Defaults restored'); },
    backup, 'export-xlsx': exportXlsx,
    'export-csv': () => { download(`leadmitra-leads-${C.fmtDate(C.todayIST())}.csv`, '\ufeff' + C.toCSV(leadsRows()), 'text/csv'); toast('CSV exported'); },
    'sample-csv': () => download('leadmitra-sample.csv', 'Name,Mobile,City,Product,Sum Assured,Source,DOB,Consent,Notes\nSample Person,9000000199,Chennai,Health,500000,Referral,15-08-1990,Yes,Fictional sample row\n', 'text/csv'),
    'import-cancel': () => { UI.importState = null; rerender(); }, 'import-go': doImport,
    'demo-load': async () => { if (S.leads.some(l => l.demo)) { toast('Demo data already loaded'); return; } await loadDemo(); },
    'demo-clear': async () => { await clearDemo(); },
    'pin-set': pinForm, 'pin-remove': async () => { if (!(await confirmBox('Remove PIN?', 'The app will open without a PIN.', 'Remove', true))) return; await setKV('pinHash', ''); rerender(); toast('PIN removed'); },
    'notify-perm': async () => { try { const r = await Notification.requestPermission(); toast(r === 'granted' ? 'Reminders enabled' : 'Reminders not allowed'); } catch (e) { toast('Notifications not supported'); } rerender(); },
    install: async () => { if (!UI.installEvt) return; UI.installEvt.prompt(); await UI.installEvt.userChoice; UI.installEvt = null; rerender(); },
    wipe: async () => { if (!(await confirmBox('Delete ALL data?', 'Every lead, policy, follow-up and setting on this phone will be deleted. Take a backup first. This cannot be undone.', 'Delete everything', true))) return; for (const s of DB.STORES) await DB.clear(s); await loadAll(); applyTheme(); location.hash = '#/home'; rerender(); toast('All data deleted'); }
  };
  function bindEvents() {
    document.addEventListener('click', e => {
      if (e.target.closest('[data-close]') || e.target.id === 'modal') { closeModal(); return; }
      const el = e.target.closest('[data-act]'); if (!el || el.tagName === 'INPUT' || el.tagName === 'SELECT') return;
      if (el.disabled) return;
      const fn = ACTIONS[el.dataset.act]; if (!fn) return;
      if (el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault();
      if (el.tagName === 'BUTTON' || el.tagName === 'A') e.stopPropagation();
      fn(el);
    });
    document.addEventListener('change', async e => {
      const el = e.target;
      if (el.dataset.filter) { UI.leadFilter[el.dataset.filter] = el.value; render(); return; }
      if (el.id === 'stageSel') { const l = leadById(el.dataset.id); await setStage(l, el.value); afterStage(l); return; }
      if (el.dataset.act === 'comm-toggle') { const p = S.policies.find(x => x.id === el.dataset.id); p.commissionReceived = el.checked; await savePolicy(p); rerender(); toast(el.checked ? 'Marked received' : 'Marked pending'); return; }
      if (el.dataset.act === 'dark-toggle') { await setKV('dark', el.checked); applyTheme(); return; }
      if (el.dataset.map !== undefined && UI.importState) { UI.importState.mapping[el.dataset.map] = el.value; $('#importArea').innerHTML = importMappingHTML(); return; }
      if (el.id === 'importFile' && el.files[0]) { onImportFile(el.files[0]); return; }
      if (el.id === 'restoreFile' && el.files[0]) { restore(el.files[0]); el.value = ''; }
    });
    document.addEventListener('input', e => {
      if (e.target.id === 'leadSearch') {
        UI.leadFilter.q = e.target.value; const list = C.filterSortLeads(S.leads, UI.leadFilter);
        $('#leadList').innerHTML = list.map(leadItem).join('') || '<div class="empty">No leads match.</div>'; $('#leadCount').textContent = `${list.length} of ${S.leads.length} leads`;
      }
    });
    document.addEventListener('submit', async e => {
      if (e.target.id === 'settingsForm') { e.preventDefault(); const d = formData(e.target); for (const k of ['agentName', 'agencyName', 'agentPhone', 'licence', 'signAgency']) await setKV(k, typeof d[k] === 'string' ? d[k].trim() : d[k]); toast('Profile saved'); }
    });
    $('#fab').onclick = () => leadForm();
    $('#backBtn').onclick = () => { if (history.length > 1) history.back(); else location.hash = '#/home'; };
    $('#themeBtn').onclick = async () => { await setKV('dark', !kv('dark')); applyTheme(); if (route().name === 'settings') rerender(); };
    $('#lockBtn').onclick = () => { if (kv('pinHash')) showLock(); };
    window.addEventListener('hashchange', () => { closeModal(); render(); window.scrollTo(0, 0); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').classList.contains('hidden')) closeModal(); });
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hiddenAt = Date.now();
      else { if (kv('pinHash') && hiddenAt && Date.now() - hiddenAt > 120000) showLock(); checkReminders(); }
    });
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); UI.installEvt = e; if (['home', 'more'].includes(route().name)) rerender(); });
  }

  function onUnlocked() {
    const now = C.nowISTLocal(); const od = S.tasks.filter(t => !t.done && C.taskBucket(t, now) === 'overdue').length;
    if (od) toast(`You have ${od} overdue follow-up${od > 1 ? 's' : ''}`);
  }

  async function init() {
    try { await loadAll(); } catch (e) { $('#view').innerHTML = `<div class="banner">Could not open the on-device database: ${esc(e.message)}. Private/incognito mode may block storage.</div>`; return; }
    applyTheme(); buildKeypad(); bindEvents(); render();
    if (kv('pinHash')) showLock(); else onUnlocked();
    setInterval(checkReminders, 30000); setTimeout(checkReminders, 3000);
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => { });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
  }
  window.LeadMitra = { S, C, reload: loadAll, render };
  init();
})();
