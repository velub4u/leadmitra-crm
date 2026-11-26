/* LeadMitra CRM - core pure logic (no DOM). Works in browser (window.Core) and Node (module.exports). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STAGES = ['New', 'Contacted', 'Interested', 'Quote Sent', 'Documents', 'Won', 'Lost'];
  const STAGE_LABEL = { Won: 'Payment Done (Won)' };
  const PRODUCTS = ['Term', 'Health', 'Motor', 'Life/Endowment', 'ULIP', 'Travel', 'Other'];
  const SOURCES = ['Referral', 'Walk-in', 'Facebook', 'Instagram', 'Website', 'Event', 'Cold', 'Other'];
  const CALL_OUTCOMES = ['Connected', 'No answer', 'Busy', 'Call back', 'Not interested'];
  const MODES = { yearly: 12, half: 6, quarterly: 3, monthly: 1 };
  const MODE_LABEL = { yearly: 'Yearly', half: 'Half-yearly', quarterly: 'Quarterly', monthly: 'Monthly' };
  const TZ = 'Asia/Kolkata';

  const DEFAULT_TEMPLATES = [
    { id: 'tpl_intro', name: 'Intro', body: 'Namaste {name}, this is {agent}. Thank you for your interest in {product} insurance. When is a good time to talk for 5 minutes? I will share the best options for you.' },
    { id: 'tpl_quote', name: 'Quote follow-up', body: 'Hi {name}, following up on the {product} quote I shared for cover of {amount}. Do you have any questions? Happy to explain. - {agent}' },
    { id: 'tpl_docs', name: 'Document reminder', body: 'Hi {name}, gentle reminder to share the documents for your {product} policy (PAN, Aadhaar, photo, income proof if needed). - {agent}' },
    { id: 'tpl_payment', name: 'Payment link reminder', body: 'Hi {name}, your {product} policy payment link is active. Please complete the payment of {amount} by {date} so cover starts on time. - {agent}' },
    { id: 'tpl_renewal', name: 'Renewal reminder', body: 'Dear {name}, your {product} policy is due for renewal on {date}. Premium: {amount}. Renew on time to keep your cover and benefits. Reply here for help. - {agent}' },
    { id: 'tpl_bday', name: 'Birthday wish', body: 'Happy Birthday {name}! Wishing you a healthy and happy year ahead. - {agent}' }
  ];

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /* ---------- Phone ---------- */
  function normalizePhone(input) {
    if (input === null || input === undefined) return null;
    let d = String(input).replace(/[^\d]/g, '');
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    else if (d.length === 13 && d.startsWith('091')) d = d.slice(3);
    if (!/^[6-9]\d{9}$/.test(d)) return null;
    return d;
  }
  function displayPhone(p) { return p ? '+91 ' + p.slice(0, 5) + ' ' + p.slice(5) : ''; }
  function telLink(p) { return 'tel:+91' + p; }
  function waLink(p, text) { return 'https://wa.me/91' + p + '?text=' + encodeURIComponent(text || ''); }
  function validEmail(e) { return !e || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e); }

  /* ---------- Money ---------- */
  function formatINR(n) {
    const v = Number(n) || 0;
    try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(v); }
    catch (e) { return '₹' + Math.round(v).toString(); }
  }
  function shortINR(n) {
    const v = Number(n) || 0;
    if (v >= 1e7) return '₹' + (v / 1e7).toFixed(v % 1e7 ? 2 : 0).replace(/\.?0+$/, '') + ' Cr';
    if (v >= 1e5) return '₹' + (v / 1e5).toFixed(2).replace(/\.?0+$/, '') + ' L';
    return formatINR(v);
  }

  /* ---------- Dates (IST) ---------- */
  function pad(n) { return String(n).padStart(2, '0'); }
  function nowParts(date) {
    const d = date || new Date();
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    const p = {}; f.formatToParts(d).forEach(x => { p[x.type] = x.value; });
    if (p.hour === '24') p.hour = '00';
    return p;
  }
  function todayIST(date) { const p = nowParts(date); return p.year + '-' + p.month + '-' + p.day; }
  function nowISTLocal(date) { const p = nowParts(date); return p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute; }
  function ymdToUTC(ymd) { const [y, m, d] = ymd.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d); }
  function daysBetween(fromYmd, toYmd) { return Math.round((ymdToUTC(toYmd) - ymdToUTC(fromYmd)) / 86400000); }
  function addDays(ymd, n) { const t = new Date(ymdToUTC(ymd) + n * 86400000); return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate()); }
  function addMonths(ymd, n) {
    let [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
    m = m - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return y + '-' + pad(m + 1) + '-' + pad(Math.min(d, last));
  }
  function fmtDate(ymd) { if (!ymd) return ''; const s = String(ymd).slice(0, 10).split('-'); return s.length === 3 ? s[2] + '-' + s[1] + '-' + s[0] : ymd; }
  function fmtDateTime(v) {
    if (!v) return '';
    const s = String(v); const date = fmtDate(s.slice(0, 10));
    if (s.length < 16) return date;
    let h = Number(s.slice(11, 13)); const mi = s.slice(14, 16); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    return date + ' ' + h + ':' + mi + ' ' + ap;
  }
  function isoToISTLocal(iso) { return nowISTLocal(new Date(iso)); }
  function parseDateFlexible(v) {
    if (v === null || v === undefined || v === '') return '';
    if (v instanceof Date && !isNaN(v)) return v.getFullYear() + '-' + pad(v.getMonth() + 1) + '-' + pad(v.getDate());
    const s = String(v).trim();
    let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return m[1] + '-' + pad(m[2]) + '-' + pad(m[3]);
    m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
    if (m) { let y = m[3]; if (y.length === 2) y = (Number(y) > 30 ? '19' : '20') + y; return y + '-' + pad(m[2]) + '-' + pad(m[1]); }
    if (/^\d{5}$/.test(s)) { const t = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000); return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate()); }
    return '';
  }
  function ageFromDob(dob, today) {
    if (!dob) return null; const t = today || todayIST();
    let a = Number(t.slice(0, 4)) - Number(dob.slice(0, 4));
    if (t.slice(5) < dob.slice(5, 10)) a--;
    return a >= 0 && a < 130 ? a : null;
  }
  function monthKey(ymd) { return String(ymd || '').slice(0, 7); }
  function monthLabel(key) {
    const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const [y, m] = key.split('-'); return names[Number(m) - 1] + ' ' + y;
  }
  function isBirthdayToday(dob, today) { const t = today || todayIST(); return !!dob && dob.slice(5, 10) === t.slice(5, 10); }

  /* ---------- Templates ---------- */
  function fillTemplate(body, ctx) {
    ctx = ctx || {};
    const map = {
      name: ctx.name || '', product: ctx.product || 'insurance',
      amount: ctx.amount ? formatINR(ctx.amount) : '', date: ctx.date ? fmtDate(ctx.date) : '', agent: ctx.agent || ''
    };
    return String(body || '').replace(/\{(name|product|amount|date|agent)\}/g, (_, k) => map[k]);
  }

  /* ---------- Policies / commissions ---------- */
  function annualPremium(p) { return (Number(p.premium) || 0) * (12 / (MODES[p.mode] || 12)); }
  function commissionAmount(p) { return Math.round((Number(p.premium) || 0) * (Number(p.commissionPct) || 0)) / 100; }
  function nextRenewal(p) { return addMonths(p.renewalDate || p.startDate, MODES[p.mode] || 12); }
  function defaultRenewalDate(startDate, mode) { return startDate ? addMonths(startDate, MODES[mode] || 12) : ''; }
  function renewalBucket(renewalDate, today) {
    if (!renewalDate) return null;
    const d = daysBetween(today || todayIST(), renewalDate);
    if (d < 0) return 'overdue';
    if (d <= 7) return '7';
    if (d <= 30) return '30';
    if (d <= 60) return '60';
    return null;
  }
  function commissionByMonth(policies) {
    const out = {};
    policies.forEach(p => {
      const k = monthKey(p.commissionMonth || p.startDate); if (!k) return;
      out[k] = out[k] || { total: 0, received: 0, pending: 0, count: 0 };
      const c = commissionAmount(p); out[k].total += c; out[k].count++;
      if (p.commissionReceived) out[k].received += c; else out[k].pending += c;
    });
    return out;
  }

  /* ---------- Tasks ---------- */
  function taskBucket(task, nowLocal) {
    if (task.done) return 'done';
    const now = nowLocal || nowISTLocal();
    if (task.due < now) return 'overdue';
    if (task.due.slice(0, 10) === now.slice(0, 10)) return 'today';
    return 'upcoming';
  }

  /* ---------- Leads ---------- */
  function validateLead(l, existing) {
    const errors = {}; const warnings = [];
    if (!l.name || !String(l.name).trim()) errors.name = 'Name is required';
    const p = normalizePhone(l.phone);
    if (!p) errors.phone = 'Enter a valid 10-digit Indian mobile (starts 6-9)';
    if (l.altPhone && !normalizePhone(l.altPhone)) errors.altPhone = 'Alt phone is not a valid 10-digit mobile';
    if (!validEmail(l.email)) errors.email = 'Email looks invalid';
    if (l.consent && !l.consentDate) errors.consentDate = 'Consent date required when consent is ticked';
    if (p && existing) {
      const dup = existing.find(x => x.id !== l.id && (x.phone === p || x.altPhone === p));
      if (dup) warnings.push('Duplicate: ' + dup.name + ' already has this phone number');
    }
    return { ok: Object.keys(errors).length === 0, errors, warnings, phone: p };
  }
  function parseTags(s) {
    if (Array.isArray(s)) return s.map(x => String(x).trim()).filter(Boolean);
    return String(s || '').split(',').map(x => x.trim()).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
  }
  function matchLead(l, q) {
    if (!q) return true; q = q.toLowerCase().trim();
    const qd = q.replace(/[^\d]/g, '');
    return [l.name, l.city, l.email, l.notes, (l.tags || []).join(' ')].some(v => String(v || '').toLowerCase().includes(q)) ||
      (qd.length >= 3 && (String(l.phone || '').includes(qd) || String(l.altPhone || '').includes(qd)));
  }
  function filterSortLeads(leads, f) {
    f = f || {};
    let r = leads.filter(l => matchLead(l, f.q) && (!f.stage || l.stage === f.stage) && (!f.product || l.product === f.product) && (!f.source || l.source === f.source));
    const s = f.sort || 'updated';
    const cmp = {
      updated: (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)),
      created: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
      name: (a, b) => String(a.name).localeCompare(String(b.name)),
      amount: (a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0),
      stage: (a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage)
    }[s];
    return r.sort(cmp);
  }

  /* ---------- Import mapping ---------- */
  const FIELD_ALIASES = {
    name: ['name', 'full name', 'customer name', 'lead name', 'client', 'customer'],
    phone: ['phone', 'mobile', 'mobile no', 'mobile number', 'phone number', 'contact', 'contact no', 'whatsapp', 'number'],
    altPhone: ['alt phone', 'alternate phone', 'phone 2', 'alternate mobile', 'alt mobile'],
    email: ['email', 'e-mail', 'email id', 'mail'],
    city: ['city', 'location', 'town', 'place'],
    dob: ['dob', 'date of birth', 'birth date', 'birthday'],
    age: ['age'],
    product: ['product', 'product interest', 'interest', 'policy type', 'plan type'],
    amount: ['amount', 'sum assured', 'budget', 'cover', 'sum insured'],
    source: ['source', 'lead source'],
    stage: ['stage', 'status'],
    tags: ['tags', 'tag', 'labels'],
    notes: ['notes', 'note', 'remarks', 'comment', 'comments'],
    consent: ['consent', 'opt in', 'opt-in', 'optin']
  };
  function guessMapping(headers) {
    const map = {}; const norm = h => String(h).toLowerCase().replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
    Object.keys(FIELD_ALIASES).forEach(f => {
      const hit = headers.find(h => FIELD_ALIASES[f].includes(norm(h))) || headers.find(h => FIELD_ALIASES[f].some(a => a.length > 3 && norm(h).includes(a)));
      if (hit !== undefined && !Object.values(map).includes(hit)) map[f] = hit;
    });
    return map;
  }
  function pickOption(v, options, fallback) {
    const s = String(v || '').trim().toLowerCase(); if (!s) return fallback;
    const hit = options.find(o => o.toLowerCase() === s) || options.find(o => o.toLowerCase().startsWith(s) || s.startsWith(o.toLowerCase().split('/')[0]));
    return hit || fallback;
  }
  function mapRow(row, mapping, today) {
    const g = f => mapping[f] !== undefined && mapping[f] !== '' ? row[mapping[f]] : '';
    const consentRaw = String(g('consent')).trim().toLowerCase();
    const consent = ['yes', 'y', 'true', '1', 'agreed'].includes(consentRaw);
    const dob = parseDateFlexible(g('dob'));
    const lead = {
      name: String(g('name') || '').trim(), phone: normalizePhone(g('phone')) || String(g('phone') || '').trim(),
      altPhone: normalizePhone(g('altPhone')) || '', email: String(g('email') || '').trim(), city: String(g('city') || '').trim(),
      dob, age: g('age') ? Number(String(g('age')).replace(/[^\d]/g, '')) || null : (dob ? ageFromDob(dob, today) : null),
      product: pickOption(g('product'), PRODUCTS, 'Other'), amount: Number(String(g('amount') || '').replace(/[^\d.]/g, '')) || 0,
      source: pickOption(g('source'), SOURCES, 'Other'), stage: pickOption(g('stage'), STAGES, 'New'),
      tags: parseTags(g('tags')), notes: String(g('notes') || '').trim(), consent, consentDate: consent ? (today || todayIST()) : '', dnd: false
    };
    return lead;
  }

  /* ---------- CSV ---------- */
  function csvEscape(v) { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function toCSV(rows) { if (!rows.length) return ''; const h = Object.keys(rows[0]); return [h.join(',')].concat(rows.map(r => h.map(k => csvEscape(r[k])).join(','))).join('\n'); }

  /* ---------- Stats ---------- */
  function stageCounts(leads) { const c = {}; STAGES.forEach(s => c[s] = 0); leads.forEach(l => { if (c[l.stage] !== undefined) c[l.stage]++; }); return c; }
  function sourceCounts(leads) { const c = {}; SOURCES.forEach(s => c[s] = 0); leads.forEach(l => { c[l.source] = (c[l.source] || 0) + 1; }); return c; }

  /* ---------- SHA-256 (pure JS fallback) ---------- */
  function sha256(ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    const bytes = unescape(encodeURIComponent(ascii)); const words = []; const len = bytes.length * 8;
    const K = []; const H = []; let primeCount = 0; const isComposite = {};
    for (let c = 2; primeCount < 64; c++) { if (!isComposite[c]) { for (let i = 0; i < 313; i += c) isComposite[i] = c; H[primeCount] = (Math.pow(c, .5) * 4294967296) | 0; K[primeCount++] = (Math.pow(c, 1 / 3) * 4294967296) | 0; } }
    let hash = H.slice(0, 8); let str = bytes + '\x80';
    while (str.length % 64 - 56) str += '\x00';
    for (let i = 0; i < str.length; i++) { const j = str.charCodeAt(i); words[i >> 2] |= j << ((3 - i) % 4) * 8; }
    words[words.length] = ((len / 4294967296) | 0); words[words.length] = (len);
    for (let j = 0; j < words.length;) {
      const w = words.slice(j, j += 16); const old = hash; hash = hash.slice(0, 8);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2]; const a = hash[0], e = hash[4];
        const t1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + K[i] +
          (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        const t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(t1 + t2) | 0].concat(hash); hash[4] = (hash[4] + t1) | 0;
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + old[i]) | 0;
    }
    let out = ''; for (let i = 0; i < 8; i++) for (let j = 3; j + 1; j--) { const b = (hash[i] >> (j * 8)) & 255; out += (b < 16 ? '0' : '') + b.toString(16); }
    return out;
  }
  function hashPin(pin, salt) { return sha256('leadmitra:' + salt + ':' + pin); }
  function validPin(pin) { return /^\d{4}$/.test(String(pin)); }

  return {
    STAGES, STAGE_LABEL, PRODUCTS, SOURCES, CALL_OUTCOMES, MODES, MODE_LABEL, DEFAULT_TEMPLATES, TZ,
    uid, normalizePhone, displayPhone, telLink, waLink, validEmail, formatINR, shortINR,
    todayIST, nowISTLocal, isoToISTLocal, daysBetween, addDays, addMonths, fmtDate, fmtDateTime, parseDateFlexible, ageFromDob,
    monthKey, monthLabel, isBirthdayToday, fillTemplate, annualPremium, commissionAmount, nextRenewal, defaultRenewalDate,
    renewalBucket, commissionByMonth, taskBucket, validateLead, parseTags, matchLead, filterSortLeads, guessMapping, mapRow,
    toCSV, csvEscape, stageCounts, sourceCounts, sha256, hashPin, validPin, stageLabel: s => STAGE_LABEL[s] || s
  };
});
