/* Suivi Heures & Revenus — données en localStorage, aucun backend */
'use strict';
const KEY = 'suiviHeuresEcole';
const MOIS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
const JOURS = ['Dimanche','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi'];
const $ = s => document.querySelector(s);
const now = new Date();
let page = 'dashboard', Y = now.getFullYear(), M = now.getMonth(), charts = [];

/* ---------- Données ---------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
/* Convertit l'ancien format (une seule école) vers le format multi-écoles */
function migrate(d) {
  if (!d || !Array.isArray(d.sessions)) return null;
  if (!Array.isArray(d.schools)) {
    const o = d.settings || {};
    d.schools = [{ id: 's1', name: o.school || 'Mon École', rate: +o.rate || 100, notes: o.notes || '' }];
    d.settings = { fy: o.fy || now.getFullYear() };
  }
  if (!d.schools.length) d.schools.push({ id: uid(), name: 'Mon École', rate: 100, notes: '' });
  d.settings = d.settings || { fy: now.getFullYear() };
  d.off = Array.isArray(d.off) ? d.off : [];            // jours fériés / absences
  d.pay = d.pay && typeof d.pay === 'object' ? d.pay : {}; // paiements par école et par mois
  d.sessions.forEach(s => { if (!s.school) s.school = d.schools[0].id; });
  if (!d.schools.some(s => s.id === d.current)) d.current = d.schools[0].id;
  return d;
}
function load() {
  try { const d = migrate(JSON.parse(localStorage.getItem(KEY))); if (d) return d; } catch (e) { console.warn('Données illisibles', e); }
  const id = uid();
  return migrate({ settings: { fy: now.getFullYear() }, schools: [{ id, name: 'Mon École', rate: 100, notes: '' }], current: id, sessions: [] }); // ajoute off / pay
}
const sch = () => db.schools.find(s => s.id === db.current) || db.schools[0]; // école sélectionnée
const mine = () => db.sessions.filter(s => s.school === sch().id);          // séances de l'école sélectionnée
let db = load();
const save = localOnly => {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) { toast('Erreur de sauvegarde'); }
  clearTimeout(ghTimer);
  if (gh.auto && gh.synced && gh.token) ghTimer = setTimeout(() => ghPush(true), 5000); // envoi auto 5 s après le dernier changement
  const changed = stampChanges();                  // synchro : repère ce qui a changé
  if (!localOnly && changed) scheduleSync();
};
function toast(t, ms = 2500) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); setTimeout(() => el.classList.remove('show'), ms); }

/* ---------- Utilitaires ---------- */
const pad = n => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const dim = (y, m) => new Date(y, m + 1, 0).getDate(); // gère les années bissextiles
const wd = s => JOURS[new Date(s + 'T00:00:00').getDay()];
const inc = s => s.hours * s.rate;
const fmt = n => n ? n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-';
const fmtH = n => n ? String(+n.toFixed(2)) : '-';
const fmtP = n => fmt(n).replace(/[\u202f\u00a0]/g, ' '); // pour les PDF : la police de jsPDF ne sait pas écrire l'espace spécial entre les milliers
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byMonth = (y, m) => mine().filter(s => s.date.startsWith(`${y}-${pad(m + 1)}`)).sort((a, b) => a.date.localeCompare(b.date));
const sum = l => ({ h: l.reduce((a, s) => a + s.hours, 0), i: l.reduce((a, s) => a + inc(s), 0), d: l.length });
const monthTotals = y => MOIS.map((_, m) => sum(byMonth(y, m)));
const yearOf = s => +s.date.slice(0, 4);

/* ---------- Mutations ---------- */
function setSession(date, hours, notes, rate) {
  const i = db.sessions.findIndex(s => s.school === db.current && s.date === date);
  hours = parseFloat(hours);
  if (hours > 0 && hours <= 24) db.off = db.off.filter(o => !(o.school === db.current && o.date === date)); // un jour travaillé n'est plus férié/absent
  if (!(hours > 0)) { if (i >= 0) db.sessions.splice(i, 1); }
  else if (hours > 24) return toast('Maximum 24 heures par jour');
  else if (i >= 0) { db.sessions[i].hours = hours; if (notes !== undefined) db.sessions[i].notes = notes; if (rate) db.sessions[i].rate = rate; }
  else db.sessions.push({ school: db.current, date, hours, rate: rate || sch().rate, notes: notes || '' }); // taux figé à la saisie
  save(); render();
}

/* ---------- Navigation ---------- */
function render() {
  charts.forEach(c => c.destroy()); charts = [];
  document.querySelectorAll('#nav a, #bottomBar button').forEach(a => a.classList.toggle('active', a.dataset.p === page));
  $('#brandName').textContent = sch().name;
  $('#schoolSel').innerHTML = db.schools.map(s => `<option value="${s.id}" ${s.id === db.current ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
  const ys = new Set([Y, now.getFullYear(), db.settings.fy, ...db.sessions.map(yearOf)]);
  $('#yearSel').innerHTML = [...ys].sort().map(y => `<option ${y === Y ? 'selected' : ''}>${y}</option>`).join('');
  $('#today').textContent = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('#view').innerHTML = ({ dashboard, monthly, daily, annual, settings, backup })[page]();
  if (page === 'dashboard' || page === 'annual') drawCharts();
}
function go(p) {
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // valide la saisie en cours avant de changer de page
  page = p; $('#sidebar').classList.remove('open'); render(); window.scrollTo(0, 0);
}
/* Android : la barre du bas se cache pendant la saisie (clavier ouvert), sinon elle flotte au-dessus du clavier et masque les champs */
const isField = e => e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
document.addEventListener('focusin', e => { if (isField(e)) document.body.classList.add('kb'); });
document.addEventListener('focusout', () => setTimeout(() => { if (!document.activeElement || !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) document.body.classList.remove('kb'); }, 150));
$('#schoolSel').onchange = e => switchSchool(e.target.value);
$('#yearSel').onchange = e => { Y = +e.target.value; render(); };
$('#menuBtn').onclick = () => $('#sidebar').classList.toggle('open');
function moveMonth(d) { M += d; if (M < 0) { M = 11; Y--; } if (M > 11) { M = 0; Y++; } render(); }

/* ---------- Pages ---------- */
const kpi2 = (l, v, d, c = '') => `<div class="col-6 col-lg-4"><div class="cardx kpi ${c}"><small>${l}</small><b>${v}</b><small>${d}</small></div></div>`;
const kpi = (l, v, c = '') => `<div class="col-6 col-lg-4"><div class="cardx kpi ${c}"><small>${l}</small><b>${v}</b></div></div>`;
const recentRows = l => l.map(s => `<tr><td>${s.date.split('-').reverse().join('/')}</td><td>${wd(s.date)}</td><td>${fmtH(s.hours)}</td><td>${fmt(inc(s))} DH</td></tr>`).join('');

function dashboard() {
  const cur = sum(byMonth(Y, M)), yr = sum(mine().filter(s => yearOf(s) === Y));
  const recent = [...mine()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  return `<h4 class="mb-3">Tableau de bord — ${Y}</h4>${missingCard()}${todayCard()}<div class="row g-3 mb-3">
    ${kpi('Revenu du mois (' + MOIS[M] + ')', fmt(cur.i) + ' DH', 'tq')}${kpi('Heures du mois', fmtH(cur.h))}
    ${kpi('Moyenne d\'heures / jour', fmtH(cur.d ? cur.h / cur.d : 0))}${kpi('Jours travaillés', cur.d || '-')}
    ${kpi('Revenu annuel', fmt(yr.i) + ' DH', 'gold')}${kpi('Reste à encaisser', fmt(due(Y)) + ' DH', 'tq')}
    ${offKpi('Jours non comptés (' + MOIS[M] + ')', Y + '-' + pad(M + 1))}${offKpi('Jours non comptés (' + Y + ')', String(Y))}</div>
    <div class="row g-3 mb-3"><div class="col-lg-6"><div class="cardx"><canvas id="c1"></canvas></div></div>
    <div class="col-lg-6"><div class="cardx"><canvas id="c2"></canvas></div></div></div>
    <div class="cardx"><h6>Séances récentes</h6><div class="table-responsive"><table class="table table-striped"><thead><tr><th>Date</th><th>Jour</th><th>Heures</th><th>Revenu</th></tr></thead><tbody>${recentRows(recent) || '<tr><td colspan="4" class="text-muted">Aucune séance enregistrée.</td></tr>'}</tbody></table></div></div>`;
}

function monthly() {
  const l = byMonth(Y, M), t = sum(l), n = dim(Y, M), p = db.pay[payKey(Y, M)]; let rows = ''; const miss = new Set(missingDays(db.current).map(x => x.date)); // jours prévus mais non saisis
  for (let d = 1; d <= n; d++) {
    const dt = iso(Y, M, d), s = mine().find(x => x.date === dt), w = wd(dt), o = offOf(dt), plan = planOf(dt);
    rows += `<tr class="${w === 'Dimanche' || w === 'Samedi' ? 'we' : ''} ${miss.has(dt) ? 'table-warning' : ''}"><td>${pad(d)}${miss.has(dt) ? ' <i class="fa-solid fa-bell text-warning" title="Prévu à l\'emploi du temps, non saisi"></i>' : ''}</td><td>${w}</td>
      <td><input type="number" min="0" max="24" step="0.25" class="form-control form-control-sm w-auto" value="${s ? s.hours : ''}" placeholder="${plan || ''}" ${o ? 'disabled' : ''} onchange="setSession('${dt}',this.value)"></td>
      <td><select class="form-select form-select-sm w-auto" onchange="setOff('${dt}',this.value)"><option value="">Travail</option><option value="ferie" ${o && o.type === 'ferie' ? 'selected' : ''}>Férié</option>${isEcole(sch()) || (o && o.type === 'vacances') ? `<option value="vacances" ${o && o.type === 'vacances' ? 'selected' : ''}>Vacances</option>` : ''}<option value="absent" ${o && o.type === 'absent' ? 'selected' : ''}>Absent</option></select></td>
      <td>${s ? fmt(s.rate) : '-'}</td><td>${s ? fmt(inc(s)) : '-'}</td></tr>`;
  }
  const pay = p && p.paid
    ? `<span class="badge bg-success">Payé le ${p.date.split('-').reverse().join('/')} — ${fmt(p.amount)} DH</span><button class="btn btn-sm btn-outline-secondary" onclick="setPay(false)">Annuler</button>`
    : `<span class="badge bg-warning text-dark">Non payé</span><button class="btn btn-sm btn-tq" onclick="setPay(true)" ${t.i ? '' : 'disabled'}>Marquer comme payé</button>`;
  return `<div class="d-flex align-items-center gap-2 mb-3 flex-wrap"><button class="btn btn-light" onclick="moveMonth(-1)"><i class="fa-solid fa-chevron-left"></i></button>
    <h4 class="m-0">${MOIS[M]} ${Y}</h4><button class="btn btn-light" onclick="moveMonth(1)"><i class="fa-solid fa-chevron-right"></i></button>
    <div class="ms-auto d-flex gap-2 flex-wrap"><button class="btn btn-gold btn-sm" onclick="fillMonth()"><i class="fa-solid fa-wand-magic-sparkles"></i> Remplir le mois</button><button class="btn btn-tq btn-sm" onclick="xlsMonth()"><i class="fa-solid fa-file-excel"></i> Excel</button><button class="btn btn-outline-secondary btn-sm" onclick="pdfMonth()"><i class="fa-solid fa-file-pdf"></i> PDF</button></div></div>
    <div class="row g-3 mb-3">${kpi('Heures totales', fmtH(t.h))}${kpi('Revenu mensuel', fmt(t.i) + ' DH', 'tq')}${kpi('Jours travaillés', t.d || '-')}${kpi('Revenu moyen / jour', fmt(t.d ? t.i / t.d : 0) + ' DH', 'gold')}${offKpi('Jours non comptés', Y + '-' + pad(M + 1))}</div>
    <div class="cardx mb-3 d-flex flex-wrap align-items-center gap-2"><b>Paiement de ${MOIS[M]}</b>${pay}</div>
    <div class="cardx"><div class="table-responsive"><table class="table table-striped align-middle"><thead><tr><th>N°</th><th>Jour</th><th>Heures</th><th>Statut</th><th>Taux (DH)</th><th>Revenu (DH)</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}

function daily() {
  const l = byMonth(Y, M);
  const rows = l.map(s => `<tr><td>${s.date.split('-').reverse().join('/')}</td><td>${wd(s.date)}</td>
    <td><input type="number" min="0" max="24" step="0.25" class="form-control form-control-sm" value="${s.hours}" onchange="setSession('${s.date}',this.value)"></td>
    <td><input type="number" min="0" step="0.5" class="form-control form-control-sm" value="${s.rate}" onchange="setSession('${s.date}',${s.hours},undefined,parseFloat(this.value)||${s.rate})"></td>
    <td>${fmt(inc(s))}</td><td><input class="form-control form-control-sm" value="${esc(s.notes)}" onchange="setSession('${s.date}',${s.hours},this.value)"></td>
    <td><button class="btn btn-sm btn-outline-danger" onclick="delS('${s.date}')"><i class="fa-solid fa-trash"></i></button></td></tr>`).join('');
  const opts = Array.from({ length: dim(Y, M) }, (_, i) => `<option value="${iso(Y, M, i + 1)}">${wd(iso(Y, M, i + 1))} ${i + 1}</option>`).join('');
  return `<div class="d-flex align-items-center gap-2 mb-3"><button class="btn btn-light" onclick="moveMonth(-1)"><i class="fa-solid fa-chevron-left"></i></button><h4 class="m-0">Heures — ${MOIS[M]} ${Y}</h4><button class="btn btn-light" onclick="moveMonth(1)"><i class="fa-solid fa-chevron-right"></i></button></div>
    <div class="cardx mb-3"><div class="row g-2 align-items-end"><div class="col-6 col-md-3"><label class="small">Jour</label><select id="nd" class="form-select">${opts}</select></div>
    <div class="col-6 col-md-2"><label class="small">Heures</label><input id="nh" type="number" min="0" max="24" step="0.25" class="form-control"></div>
    <div class="col-12 col-md-5"><label class="small">Notes</label><input id="nn" class="form-control"></div>
    <div class="col-12 col-md-2"><button class="btn btn-tq w-100" onclick="addS()">Enregistrer</button></div></div>
    <small class="text-muted">Une seule séance par date : saisir une date existante met à jour ses heures. Taux appliqué : ${fmt(sch().rate)} DH/h.</small></div>
    <div class="cardx"><div class="table-responsive"><table class="table table-striped align-middle"><thead><tr><th>Date</th><th>Jour</th><th>Heures</th><th>Taux</th><th>Revenu</th><th>Notes</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="text-muted">Aucune séance ce mois-ci.</td></tr>'}</tbody></table></div></div>`;
}
function addS() { const h = $('#nh').value; if (!(parseFloat(h) > 0)) return toast('Saisissez un nombre d\'heures valide'); setSession($('#nd').value, h, $('#nn').value); toast('Séance enregistrée'); }
function delS(d) { if (confirm('Supprimer cette séance ?')) setSession(d, 0); }

function annual() {
  const t = monthTotals(Y), tot = sum(mine().filter(s => yearOf(s) === Y)), act = t.map((x, i) => ({ ...x, m: i })).filter(x => x.i > 0);
  const hi = act.length ? act.reduce((a, b) => b.i > a.i ? b : a) : null, lo = act.length ? act.reduce((a, b) => b.i < a.i ? b : a) : null;
  return `<div class="d-flex align-items-center mb-3"><h4 class="m-0">Rapport annuel ${Y}</h4><div class="ms-auto d-flex gap-2"><button class="btn btn-tq btn-sm" onclick="xlsYear()"><i class="fa-solid fa-file-excel"></i> Excel</button><button class="btn btn-gold btn-sm" onclick="pdfYear()"><i class="fa-solid fa-file-pdf"></i> PDF</button></div></div>
    <div class="row g-3 mb-3">${kpi('Revenu annuel', fmt(tot.i) + ' DH', 'gold')}${kpi('Heures annuelles', fmtH(tot.h))}${kpi('Revenu mensuel moyen', fmt(act.length ? tot.i / act.length : 0) + ' DH')}
    ${kpi('Meilleur mois', hi ? MOIS[hi.m] + ' (' + fmt(hi.i) + ')' : '-', 'tq')}${kpi('Mois le plus faible', lo ? MOIS[lo.m] + ' (' + fmt(lo.i) + ')' : '-')}${kpi('Reste à encaisser', fmt(due(Y)) + ' DH', 'gold')}${offKpi('Jours non comptés (' + Y + ')', String(Y))}</div>
    <div class="cardx mb-3"><canvas id="c1"></canvas></div>
    <div class="cardx"><div class="table-responsive"><table class="table table-striped"><thead><tr><th>Mois</th><th>Jours</th><th>Heures</th><th>Revenu (DH)</th><th>Paiement</th><th>Non comptés</th></tr></thead><tbody>${t.map((x, i) => `<tr><td>${MOIS[i]}</td><td>${x.d || '-'}</td><td>${fmtH(x.h)}</td><td>${fmt(x.i)}</td><td>${x.i ? (paidOf(Y, i) ? '<span class="badge bg-success">Payé</span>' : '<span class="badge bg-warning text-dark">Non payé</span>') : '-'}</td><td>${offCell(Y + '-' + pad(i + 1))}</td></tr>`).join('')}
    <tr class="fw-bold"><td>Total</td><td>${tot.d || '-'}</td><td>${fmtH(tot.h)}</td><td>${fmt(tot.i)}</td><td>Reste : ${fmt(due(Y))}</td><td>${offCell(String(Y))}</td></tr></tbody></table></div></div>`;
}

function settings() {
  const s = sch();
  return `<h4 class="mb-3">Paramètres</h4>
    <div class="cardx mb-3"><h6>Mes écoles</h6><div class="d-flex flex-wrap gap-2 mb-2">${db.schools.map(x => `<button class="btn btn-sm ${x.id === db.current ? 'btn-tq' : 'btn-outline-secondary'}" onclick="switchSchool('${x.id}')">${esc(x.name)}</button>`).join('')}
    <button class="btn btn-sm btn-gold" onclick="addSchool()"><i class="fa-solid fa-plus"></i> Ajouter une école</button></div>
    <small class="text-muted">Chaque école a ses propres séances, son taux horaire et ses rapports. Changez d'école avec la liste en haut de l'écran.</small></div>
    <div class="cardx"><h6>École sélectionnée</h6><div class="row g-3">
    <div class="col-md-6"><label>Nom de l'école</label><input id="sn" class="form-control" value="${esc(s.name)}"></div>
    <div class="col-md-3"><label>Taux horaire (DH)</label><input id="sr" type="number" min="0" step="0.5" class="form-control" value="${s.rate}"></div>
    <div class="col-md-3"><label>Année financière</label><input id="sf" type="number" class="form-control" value="${db.settings.fy}"></div>
    <div class="col-md-6"><label>Type</label><select id="sk" class="form-select"><option value="ecole" ${isEcole(s) ? 'selected' : ''}>École (accepte les vacances)</option><option value="cours" ${isEcole(s) ? '' : 'selected'}>Cours particulier (pas de vacances)</option></select></div>
    <div class="col-md-6"><label>Logo (PDF et Excel)</label><div class="d-flex align-items-center gap-2 flex-wrap"><img id="logoPrev" ${s.logo ? `src="${s.logo}"` : 'style="display:none"'} style="max-height:44px;max-width:120px" alt="logo">
      <label class="btn btn-outline-secondary btn-sm m-0"><i class="fa-solid fa-image"></i> Choisir une image<input type="file" accept="image/*" hidden onchange="setLogo(this.files[0]);this.value=''"></label>
      <button id="logoDel" class="btn btn-sm btn-outline-danger" ${s.logo ? '' : 'style="display:none"'} onclick="delLogo()">Retirer</button></div></div>
    <div class="col-12"><label>Emploi du temps (heures par jour de la semaine)</label><div class="row g-2">${[1, 2, 3, 4, 5, 6, 0].map(i => `<div class="col-3 col-md"><small>${JOURS[i].slice(0, 3)}</small><input type="number" min="0" max="24" step="0.25" class="form-control form-control-sm sch" data-d="${i}" value="${(s.sched || {})[i] || ''}"></div>`).join('')}</div></div>
    <div class="col-12"><label>Notes</label><textarea id="sx" class="form-control">${esc(s.notes)}</textarea></div>
    <div class="col-12 d-flex gap-2 flex-wrap"><button class="btn btn-tq" onclick="saveSet(false)">Enregistrer</button>
    <button class="btn btn-gold" onclick="saveSet(true)">Enregistrer et appliquer le taux aux séances passées</button>
    <button class="btn btn-outline-danger ms-auto" onclick="delSchool()">Supprimer cette école</button></div></div>
    <small class="text-muted d-block mt-2">Quand vous changez le taux, l'application demande s'il s'applique aussi aux séances déjà saisies ou seulement aux nouvelles (l'historique garde alors son taux d'origine).</small></div>${vacancesCard()}${rappelCard()}`;
}
// Question posée quand le taux change alors que des séances existent déjà : nouvelles seulement / aussi les anciennes / annuler
function askRate(oldR, newR, n) {
  return new Promise(res => {
    const el = document.createElement('div');
    el.className = 'modal fade'; el.tabIndex = -1;
    el.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content">
      <div class="modal-header"><h6 class="modal-title m-0">Nouveau taux horaire</h6></div>
      <div class="modal-body">Le taux passe de <b>${esc(String(oldR))}</b> à <b>${esc(String(newR))}</b> DH.<br>Faut-il l'appliquer aussi aux <b>${n}</b> séance(s) déjà saisie(s) ?</div>
      <div class="modal-footer flex-column align-items-stretch gap-2 m-0">
        <button type="button" class="btn btn-tq" data-a="new">Seulement les nouvelles séances</button>
        <button type="button" class="btn btn-gold" data-a="all">Aussi les séances déjà saisies</button>
        <button type="button" class="btn btn-outline-secondary" data-a="cancel">Annuler</button></div></div></div>`;
    document.body.appendChild(el);
    const m = new bootstrap.Modal(el, { backdrop: 'static', keyboard: false });
    let ans = 'cancel';
    el.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) { ans = b.dataset.a; m.hide(); } });
    el.addEventListener('hidden.bs.modal', () => { el.remove(); res(ans); });
    m.show();
  });
}
async function saveSet(all) {
  const r = parseFloat($('#sr').value), f = parseInt($('#sf').value);
  if (!(r >= 0) || !(f > 1990)) return toast('Valeurs invalides');
  if (all && !confirm('Modifier le taux de TOUTES les séances de cette école ?')) return;
  const s = sch();
  if (!all && r !== s.rate) { // le taux change : on demande ce qu'il faut faire des séances déjà saisies
    const n = mine().filter(x => x.rate !== r).length;
    if (n) { const a = await askRate(s.rate, r, n); if (a === 'cancel') return; all = a === 'all'; }
  }
  const kind = $('#sk') && $('#sk').value === 'cours' ? 'cours' : 'ecole'; // un cours particulier n'a pas de vacances
  if (kind === 'cours' && db.off.some(o => o.school === s.id && o.type === 'vacances')) {
    if (!confirm("Un cours particulier n'a pas de vacances : supprimer les jours « Vacances » déjà enregistrés pour cette école ?")) return;
    db.off = db.off.filter(o => !(o.school === s.id && o.type === 'vacances'));
  }
  s.kind = kind;
  s.name = $('#sn').value.trim() || s.name; s.rate = r; s.notes = $('#sx').value; db.settings.fy = f;
  s.sched = {}; document.querySelectorAll('.sch').forEach(i => { const h = parseFloat(i.value); if (h > 0) s.sched[i.dataset.d] = h; });
  if (all) mine().forEach(x => x.rate = r);
  save(); render(); toast('Paramètres enregistrés');
}
function switchSchool(id) { db.current = id; save(); render(); toast('École : ' + sch().name); }
function addSchool() {
  const name = (prompt('Nom de la nouvelle école :') || '').trim(); if (!name) return;
  const rate = parseFloat(prompt('Taux horaire (DH) :', sch().rate));
  db.schools.push({ id: uid(), name, rate: rate >= 0 ? rate : 100, notes: '' });
  db.current = db.schools[db.schools.length - 1].id; save(); render(); toast('École ajoutée : ' + name);
}
function delSchool() {
  if (db.schools.length < 2) return toast('Il faut garder au moins une école');
  const s = sch(), n = mine().length;
  if (!confirm(`Supprimer « ${s.name} » et ses ${n} séance(s) ?`)) return;
  if (n && !confirm('Dernière confirmation : ces séances seront perdues (pensez à une sauvegarde JSON).')) return;
  db.sessions = db.sessions.filter(x => x.school !== s.id); db.schools = db.schools.filter(x => x.id !== s.id);
  db.off = db.off.filter(x => x.school !== s.id); Object.keys(db.pay).forEach(k => { if (k.startsWith(s.id + '|')) delete db.pay[k]; });
  db.current = db.schools[0].id; save(); render(); toast('École supprimée');
}

function backup() {
  return `<h4 class="mb-3">Sauvegarde et restauration</h4><div class="row g-3"><div class="col-md-6"><div class="cardx"><h6>Exporter (JSON)</h6><button class="btn btn-tq" onclick="exportJSON()">Télécharger la sauvegarde</button></div></div>
    <div class="col-md-6"><div class="cardx"><h6>Restaurer (fusion)</h6><input type="file" class="form-control mb-2" onchange="importJSON(this.files[0]);this.value=''"><small class="text-muted">Les dates déjà existantes ne sont jamais écrasées ; seules les nouvelles séances sont ajoutées.</small></div></div>
    <div class="col-12"><div class="cardx"><h6><i class="fa-brands fa-github"></i> Sauvegarde GitHub</h6><div class="row g-2">
    <div class="col-md-3"><input id="gho" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" class="form-control" placeholder="Utilisateur GitHub" value="${esc(gh.owner)}" onchange="ghCfg()"></div>
    <div class="col-md-3"><input id="ghr" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" class="form-control" placeholder="Dépôt (privé)" value="${esc(gh.repo)}" onchange="ghCfg()"></div>
    <div class="col-md-3"><input id="ghp" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" class="form-control" placeholder="Dossier (sauvegardes)" value="${esc(gh.path)}" onchange="ghCfg()"></div>
    <div class="col-md-3"><input id="ght" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" type="password" class="form-control" placeholder="Jeton d'accès" value="${esc(gh.token)}" onchange="ghCfg()"></div>
    <div class="col-12 d-flex gap-2 flex-wrap align-items-center"><button class="btn btn-tq" onclick="ghCfg();ghPush()">Envoyer vers GitHub</button><button class="btn btn-gold" onclick="ghCfg();ghPull()">Restaurer depuis GitHub</button>
    <label class="ms-2"><input type="checkbox" id="gha" ${gh.auto ? 'checked' : ''} onchange="ghCfg()"> Envoi automatique (1 fichier par jour)</label></div>
    <div class="col-12"><hr class="my-1"><label class="fw-semibold"><input type="checkbox" id="ghs" ${gh.sync ? 'checked' : ''} onchange="ghCfg()"> Synchronisation automatique entre appareils</label>
    <button class="btn btn-sm btn-tq ms-2" onclick="ghCfg();syncNow()">Synchroniser maintenant</button> <small class="text-muted ms-2" id="syncInfo">${syncInfo()}</small>
    <small class="text-muted d-block mt-1">Sur chaque téléphone : mêmes identifiants GitHub puis cochez cette case. Les modifications faites hors ligne sont envoyées dès le retour d'internet. Si deux appareils modifient la même chose, la dernière modification est conservée.</small></div>
    <div class="col-12 d-flex gap-2 flex-wrap align-items-center"><small class="text-muted">Supprimer les sauvegardes de plus de :</small>
    <button class="btn btn-sm btn-outline-danger" onclick="ghClean(30)">30 jours</button><button class="btn btn-sm btn-outline-danger" onclick="ghClean(60)">60 jours</button><button class="btn btn-sm btn-outline-danger" onclick="ghClean(90)">90 jours</button></div></div>
    <small class="text-muted d-block mt-2">Chaque envoi crée un nouveau fichier daté ; les anciennes sauvegardes ne sont jamais écrasées. Utilisez un dépôt <b>privé</b> et un jeton à portée limitée à ce dépôt (Contents : lecture/écriture). Le jeton reste sur cet appareil et n'est jamais inclus dans la sauvegarde.</small></div></div>
    <div class="col-12"><div class="cardx"><h6><i class="fa-solid fa-cloud"></i> Connexion et synchronisation</h6><div class="row g-2 align-items-end">
    <div class="col-md-5"><label class="form-label">Adresse e-mail</label><input id="sbe" type="email" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="username" class="form-control" placeholder="Votre adresse e-mail" value="${esc(sb.email || '')}" onchange="sbCfg()"></div>
    <div class="col-md-4"><label class="form-label">Mot de passe</label><input id="sbp" type="password" autocomplete="current-password" class="form-control" placeholder="Votre mot de passe"></div>
    <div class="col-md-3 d-flex gap-2"><button class="btn btn-tq" onclick="sbLogin()">Se connecter</button>${sb.refresh ? '<button class="btn btn-outline-danger" onclick="sbLogout()">Déconnexion</button>' : ''}</div>
    <div class="col-12"><label class="fw-semibold"><input type="checkbox" id="sbs" ${sb.sync ? 'checked' : ''} onchange="sbCfg()"> Synchronisation automatique entre mes appareils</label>
    <button class="btn btn-sm btn-tq ms-2" onclick="sbCfg();syncNow()">Synchroniser maintenant</button> <small class="text-muted ms-2">${sb.refresh ? 'Connecté : ' + esc(sb.email || '') : 'Non connecté'}</small> <small class="text-muted ms-2" id="rtst">${rtLabel()}</small>
    <small class="text-muted d-block mt-1">Utilisez le même compte e-mail sur tous vos appareils. Vos données locales et distantes sont fusionnées, sans écraser les séances existantes.</small></div></div></div></div>
    <div class="col-12"><div class="cardx"><h6 class="text-danger">Zone dangereuse</h6><button class="btn btn-outline-danger" onclick="wipe()">Effacer toutes les données</button></div></div></div>`;
}
/* Enregistre un fichier : feuille de partage sur iPhone/iPad (le téléchargement direct n'y marche pas), téléchargement classique ailleurs */
async function saveBlob(blob, name) {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  try {
    const file = new File([blob], name, { type: blob.type });
    if (ios && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function exportJSON() {
  const d = new Date();
  saveBlob(new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' }), `sauvegarde-heures-${iso(d.getFullYear(), d.getMonth(), d.getDate())}.json`);
}
function mergeData(d) {
  d = migrate(d); if (!d) throw new Error('Fichier de sauvegarde invalide');
  if (!d.sessions.length && !d.off.length && !Object.keys(d.pay).length) return toast('Cette sauvegarde est vide (0 séance) : choisissez un autre fichier', 7000);
  let add = 0, same = 0, bad = 0; const diff = [];
  const s0 = db.schools[0]; // appareil neuf : on remplace l'école vide par défaut par celles de la sauvegarde
  if (!db.sessions.length && db.schools.length === 1 && s0.name === 'Mon École' && !s0.notes && !Object.keys(s0.sched || {}).length) { db.schools = []; db.current = d.current; }
  d.schools.forEach(s => { if (!db.schools.some(x => x.id === s.id)) db.schools.push({ id: String(s.id), name: String(s.name || 'École'), rate: +s.rate || 0, notes: String(s.notes || ''), sched: s.sched || {}, kind: s.kind === 'cours' ? 'cours' : 'ecole', ...(typeof s.logo === 'string' && /^data:image\/(png|jpeg);base64,/.test(s.logo) ? { logo: s.logo, logoAR: +s.logoAR || 1 } : {}) }); });
  d.sessions.forEach(s => {
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(s.date) && s.hours > 0 && s.hours <= 24 && s.rate >= 0 && db.schools.some(x => x.id === s.school);
    if (!ok) return bad++;
    const cur = db.sessions.find(x => x.school === s.school && x.date === s.date);
    if (!cur) { db.sessions.push({ school: s.school, date: s.date, hours: +s.hours, rate: +s.rate, notes: String(s.notes || '') }); return add++; }
    if (cur.hours === +s.hours && cur.rate === +s.rate) same++; else diff.push([cur, s]); // jamais d'écrasement silencieux
  });
  let upd = 0;
  if (diff.length && confirm(`${diff.length} séance(s) existent déjà avec des valeurs différentes (heures ou taux).\nLes remplacer par celles de la sauvegarde ?`)) {
    diff.forEach(([c, s]) => { c.hours = +s.hours; c.rate = +s.rate; c.notes = String(s.notes || ''); }); upd = diff.length;
  }
  (d.off || []).forEach(o => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(o.date) && ['ferie', 'absent', 'vacances'].includes(o.type) && db.schools.some(x => x.id === o.school) &&
        !db.off.some(x => x.school === o.school && x.date === o.date) && !db.sessions.some(x => x.school === o.school && x.date === o.date)) db.off.push({ school: o.school, date: o.date, type: o.type });
  });
  Object.entries(d.pay || {}).forEach(([k, p]) => { if (!db.pay[k] && p && p.paid) db.pay[k] = { paid: true, date: String(p.date || ''), amount: +p.amount || 0 }; });
  if (!db.schools.some(s => s.id === db.current)) db.current = db.schools[0].id;
  if (!mine().length) { const s = db.schools.find(x => db.sessions.some(y => y.school === x.id)); if (s) db.current = s.id; } // affiche l'école qui contient des données
  save(); render();
  toast(`✅ Restauration effectuée : ${add} ajoutée(s), ${upd} remplacée(s), ${same} déjà présente(s) à l'identique, ${diff.length - upd} conservée(s), ${bad} invalide(s)`, 8000);
}
function importJSON(f) {
  if (!f) return; const r = new FileReader();
  r.onload = () => { try { mergeData(JSON.parse(r.result)); } catch (e) { toast('Fichier de sauvegarde invalide'); } };
  r.readAsText(f);
}

/* ---------- Sauvegarde GitHub (API Contents) ---------- */
const GHK = 'suiviHeuresGH'; // config + jeton stockés à part : jamais inclus dans la sauvegarde JSON
let gh = (() => { try { return JSON.parse(localStorage.getItem(GHK)) || {}; } catch (e) { return {}; } })(), ghTimer;
function ghCfg() {
  const was = gh.sync;
  gh = { ...gh, owner: $('#gho').value.trim(), repo: $('#ghr').value.trim(), path: $('#ghp').value.trim() || 'sauvegardes', token: $('#ght').value.replace(/\s+/g, ''), auto: $('#gha').checked, sync: $('#ghs') ? $('#ghs').checked : gh.sync };
  localStorage.setItem(GHK, JSON.stringify(gh));
  if (gh.sync && !was) syncNow(); else if (!gh.sync) setSync('idle');
}
async function ghApi(method, body, sub = '') {
  if (!gh.owner || !gh.repo || !gh.token) throw new Error('configuration incomplète');
  const folder = gh.path && !gh.path.endsWith('.json') ? gh.path : 'sauvegardes';
  const r = await fetch(`https://api.github.com/repos/${gh.owner}/${gh.repo}/contents/${folder}${sub}`, {
    method, cache: 'no-store', headers: { Authorization: 'Bearer ' + gh.token, Accept: 'application/vnd.github+json' }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 404 && method === 'GET') return null;
  if (!r.ok) { const e = new Error(r.status === 401 || r.status === 403 ? 'jeton refusé (' + r.status + ')' : 'erreur ' + r.status); e.status = r.status; throw e; }
  return r.json();
}
/* Chaque envoi manuel crée un NOUVEAU fichier daté : les anciennes sauvegardes restent intactes.
   L'envoi automatique crée au plus un fichier par jour (mis à jour dans la journée). */
async function ghPush(silent) {
  try {
    if (!db.sessions.length) { if (silent || !confirm('Aucune séance sur cet appareil : la sauvegarde sera vide et pourrait apparaître comme la plus récente. Continuer ?')) return; }
    const d = new Date(), day = iso(d.getFullYear(), d.getMonth(), d.getDate());
    const name = silent ? `sauvegarde-${day}.json` : `sauvegarde-${day}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}.json`;
    const cur = silent ? await ghApi('GET', null, '/' + name) : null;
    await ghApi('PUT', { message: 'Sauvegarde ' + name, content: btoa(unescape(encodeURIComponent(JSON.stringify(db, null, 2)))), sha: cur ? cur.sha : undefined }, '/' + name);
    gh.synced = true; localStorage.setItem(GHK, JSON.stringify(gh));
    if (!silent) toast('Nouvelle sauvegarde créée : ' + name);
  } catch (e) { toast('Échec GitHub : ' + e.message); }
}
async function ghPull() {
  try {
    const list = await ghApi('GET');
    const files = (Array.isArray(list) ? list : []).filter(f => f.name.endsWith('.json')).sort((a, b) => b.name.localeCompare(a.name)).slice(0, 10);
    if (!files.length) return toast('Aucune sauvegarde trouvée sur GitHub');
    const n = parseInt(prompt('Quelle sauvegarde restaurer ? (numéro)\n(une taille proche de 0 Ko = sauvegarde vide)\n' + files.map((f, i) => `${i + 1}. ${f.name} — ${(f.size / 1024).toFixed(1)} Ko`).join('\n'), '1'));
    if (!(n >= 1 && n <= files.length)) return;
    const cur = await ghApi('GET', null, '/' + files[n - 1].name);
    mergeData(JSON.parse(decodeURIComponent(escape(atob(cur.content.replace(/\n/g, ''))))));
    gh.synced = true; localStorage.setItem(GHK, JSON.stringify(gh));
  } catch (e) { toast('Échec GitHub : ' + e.message); }
}
function wipe() { if (confirm('Supprimer définitivement toutes les données ?') && confirm('Dernière confirmation : action irréversible.')) { localStorage.removeItem(KEY); db = load(); resetMeta(); render(); } }

/* Supprime sur GitHub les sauvegardes plus vieilles que N jours (la plus récente est toujours conservée) */
async function ghClean(days) {
  let n = 0;
  try {
    ghCfg();
    const list = await ghApi('GET');
    const files = (Array.isArray(list) ? list : []).filter(f => /^sauvegarde-\d{4}-\d{2}-\d{2}.*\.json$/.test(f.name)).sort((a, b) => b.name.localeCompare(a.name));
    if (!files.length) return toast('Aucune sauvegarde sur GitHub');
    const limit = new Date(); limit.setHours(0, 0, 0, 0); limit.setDate(limit.getDate() - days);
    const old = files.slice(1).filter(f => new Date(f.name.slice(11, 21) + 'T00:00:00') < limit);
    if (!old.length) return toast(`Aucune sauvegarde de plus de ${days} jours à supprimer`);
    if (!confirm(`Supprimer ${old.length} sauvegarde(s) de plus de ${days} jours sur GitHub ?\n(La plus récente est toujours conservée.)\n\nLes plus anciennes :\n` + old.slice(-5).map(f => f.name).join('\n'))) return;
    for (const f of old) { await ghApi('DELETE', { message: 'Suppression ' + f.name, sha: f.sha }, '/' + f.name); n++; } // un par un (l'API GitHub n'aime pas les suppressions simultanées)
    toast(`${n} sauvegarde(s) supprimée(s)`, 5000);
  } catch (e) { toast(`Échec GitHub après ${n} suppression(s) : ${e.message}`, 6000); }
}

/* ---------- Jours fériés / absences, emploi du temps, paiements ---------- */
const offOf = date => db.off.find(o => o.school === db.current && o.date === date);
const wdi = date => new Date(date + 'T00:00:00').getDay();
const planOf = date => +(sch().sched || {})[wdi(date)] || 0; // heures prévues par l'emploi du temps
function setOff(date, type) { // type vide = retirer le statut
  if (type === 'vacances' && !isEcole(sch())) return toast('Pas de vacances pour un cours particulier'), render();
  db.off = db.off.filter(o => !(o.school === db.current && o.date === date));
  if (type) { db.sessions = db.sessions.filter(s => !(s.school === db.current && s.date === date)); db.off.push({ school: db.current, date, type }); }
  save(); render();
}
function fillMonth() { // remplit uniquement les jours vides, sans écraser ni toucher aux fériés/absences
  if (!Object.values(sch().sched || {}).some(h => h > 0)) return toast("Définissez d'abord l'emploi du temps (Paramètres)");
  let n = 0;
  for (let d = 1; d <= dim(Y, M); d++) {
    const dt = iso(Y, M, d), h = planOf(dt);
    if (h > 0 && !offOf(dt) && !mine().some(s => s.date === dt)) { db.sessions.push({ school: db.current, date: dt, hours: h, rate: sch().rate, notes: '' }); n++; }
  }
  save(); render(); toast(n + ' jour(s) rempli(s)');
}
const askToday = dt => { const h = parseFloat(prompt("Nombre d'heures :")); if (h > 0) setSession(dt, h); };
function clearDay(dt) { setOff(dt, ''); setSession(dt, 0); }

/* ---------- Rappel : jours prévus à l'emploi du temps mais non saisis ---------- */
const MISS_DAYS = 45, RMK = 'suiviHeuresRemind', RML = 'suiviHeuresRemindLast'; // réglage et dernier rappel : propres à l'appareil
const remindCfg = () => { try { const c = JSON.parse(localStorage.getItem(RMK)); if (c && typeof c === 'object') return { on: c.on !== false, time: /^\d{2}:\d{2}$/.test(c.time) ? c.time : '18:00' }; } catch (e) {} return { on: true, time: '18:00' }; };
const timePassed = () => { const [h, m] = remindCfg().time.split(':').map(Number), d = new Date(); return d.getHours() * 60 + d.getMinutes() >= h * 60 + m; };
// aujourd'hui compte seulement une fois l'heure de rappel passée
const missingDays = (sid, withToday = timePassed()) => { const t = isoToday(); return gapDays(sid, addDays(t, -MISS_DAYS), withToday ? t : addDays(t, -1)); };
const missingAll = withToday => db.schools.map(x => ({ id: x.id, name: x.name, days: missingDays(x.id, withToday) })).filter(x => x.days.length);
const dm = l => l.slice(0, 6).map(d => frDate(d.date).slice(0, 5)).join(', ') + (l.length > 6 ? '…' : '');
function missingCard() {
  if (!remindCfg().on) return '';
  const list = missingAll(); if (!list.length) return '';
  const total = list.reduce((a, x) => a + x.days.length, 0);
  return `<div class="alert alert-warning mb-3"><div class="d-flex align-items-center gap-2"><i class="fa-solid fa-bell"></i><b>${total} jour(s) prévu(s) à l'emploi du temps non saisi(s)</b></div>${list.map(x => `<div class="mt-2"><div class="small"><b>${esc(x.name)}</b> : ${dm(x.days)} (${x.days.length})</div>
    <div class="d-flex gap-2 flex-wrap mt-1"><button class="btn btn-sm btn-tq" onclick="fillMissing('${x.id}')">Ajouter avec les heures prévues</button><button class="btn btn-sm btn-outline-secondary" onclick="absentMissing('${x.id}')">Marquer absent</button><button class="btn btn-sm btn-outline-secondary" onclick="goMissing('${x.id}')">Voir / saisir</button></div></div>`).join('')}</div>`;
}
function fillMissing(sid) {
  const sc = db.schools.find(x => x.id === sid), days = missingDays(sid); if (!sc || !days.length) return;
  if (!confirm(`Ajouter ${days.length} jour(s) pour « ${sc.name} » avec les heures de l'emploi du temps ?\n${dm(days)}`)) return;
  days.forEach(d => db.sessions.push({ school: sid, date: d.date, hours: d.h, rate: sc.rate, notes: '' }));
  save(); render(); toast(days.length + ' jour(s) ajouté(s)');
}
function absentMissing(sid) {
  const sc = db.schools.find(x => x.id === sid), days = missingDays(sid); if (!sc || !days.length) return;
  if (!confirm(`Marquer ${days.length} jour(s) « Absent » pour « ${sc.name} » (ils ne seront pas comptés) ?\n${dm(days)}`)) return;
  days.forEach(d => db.off.push({ school: sid, date: d.date, type: 'absent' }));
  save(); render(); toast(days.length + ' jour(s) marqué(s) absent');
}
function goMissing(sid) { // ouvre le mois du premier jour oublié
  const d = missingDays(sid)[0]; db.current = sid; if (d) { Y = +d.date.slice(0, 4); M = +d.date.slice(5, 7) - 1; }
  save(true); go('monthly');
}
async function notify(title, body) { // notification du téléphone (via le service worker si possible)
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    const reg = navigator.serviceWorker && navigator.serviceWorker.getRegistration ? await navigator.serviceWorker.getRegistration() : null;
    if (reg && reg.showNotification) await reg.showNotification(title, { body, tag: 'jours-oublies', icon: 'icon-192.png', badge: 'icon-192.png' });
    else new Notification(title, { body, tag: 'jours-oublies', icon: 'icon-192.png' });
    return true;
  } catch (e) { console.warn(e); return false; }
}
async function checkReminder() { // au plus un rappel par demi-journée (avant / après l'heure choisie)
  if (!remindCfg().on) return;
  const w = timePassed(), key = isoToday() + '|' + (w ? 1 : 0);
  if (localStorage.getItem(RML) === key) return;
  const list = missingAll(w); if (!list.length) return;
  const total = list.reduce((a, x) => a + x.days.length, 0), body = list.map(x => `${x.name} : ${x.days.length} jour(s) (${dm(x.days)})`).join('\n');
  if (await notify(`${total} jour(s) non saisi(s)`, body)) localStorage.setItem(RML, key);
  else if (!document.hidden) { toast(`${total} jour(s) prévus à l'emploi du temps ne sont pas saisis`); localStorage.setItem(RML, key); }
}
async function enableNotif() {
  if (!('Notification' in window)) return toast("Notifications indisponibles ici (sur iPhone, ajoutez d'abord l'application à l'écran d'accueil)");
  const p = await Notification.requestPermission();
  toast(p === 'granted' ? 'Notifications activées' : 'Notifications refusées : autorisez-les dans les réglages du téléphone'); render();
}
async function testNotif() { if (!(await notify('Test', 'Les rappels de jours oubliés apparaîtront ainsi.'))) toast("Activez d'abord les notifications"); }
function saveRemind() { localStorage.setItem(RMK, JSON.stringify({ on: $('#rmOn').checked, time: $('#rmTime').value || '18:00' })); localStorage.removeItem(RML); render(); toast('Rappel enregistré'); }
function rappelCard() {
  const c = remindCfg(), perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const st = perm === 'granted' ? '<span class="badge bg-success">Notifications activées</span>' : perm === 'denied' ? '<span class="badge bg-danger">Notifications refusées (réglages du téléphone)</span>' : perm === 'unsupported' ? '<span class="badge bg-secondary">Notifications indisponibles ici</span>' : '<span class="badge bg-warning text-dark">Notifications non activées</span>';
  return `<div class="cardx mt-3"><h6>Rappel des jours oubliés</h6>
    <small class="text-muted d-block mb-2">Prévient quand un jour prévu à l'emploi du temps n'a été ni saisi ni marqué férié / vacances / absent (les ${MISS_DAYS} derniers jours, après la première saisie de l'école).</small>
    <div class="d-flex align-items-center gap-3 flex-wrap"><label class="m-0"><input type="checkbox" id="rmOn" ${c.on ? 'checked' : ''} onchange="saveRemind()"> Activer le rappel</label>
    <label class="m-0">Compter aujourd'hui à partir de <input type="time" id="rmTime" value="${c.time}" class="form-control form-control-sm d-inline-block w-auto" onchange="saveRemind()"></label></div>
    <div class="d-flex align-items-center gap-2 flex-wrap mt-2">${st}<button class="btn btn-sm btn-outline-secondary" onclick="enableNotif()">Activer les notifications</button><button class="btn btn-sm btn-outline-secondary" onclick="testNotif()">Tester</button></div>
    <small class="text-muted d-block mt-2">Le rappel s'affiche sur le tableau de bord, dans le suivi mensuel (jour jaune avec cloche) et par notification quand l'application est ouverte ou en arrière-plan. Application fermée : pas de notification (il n'y a pas de serveur).</small></div>`;
}

/* ---------- Type d'établissement et logo ---------- */
const isEcole = x => (x && x.kind) !== 'cours'; // « École » accepte les vacances ; « Cours particulier » non
function setLogo(file) { // image réduite (160 px max) et stockée avec l'école : elle suit la synchro
  if (!file) return;
  if (!/^image\//i.test(file.type || '')) return toast('Choisissez une image (PNG ou JPG)');
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => {
    const k = Math.min(1, 160 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(url);
    const s = sch(); s.logo = c.toDataURL('image/png'); s.logoAR = +(w / h).toFixed(3); save();
    const pv = $('#logoPrev'), del = $('#logoDel'); if (pv) { pv.src = s.logo; pv.style.display = ''; } if (del) del.style.display = '';
    toast('Logo enregistré');
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast('Image illisible'); };
  img.src = url;
}
function delLogo() {
  const s = sch(); delete s.logo; delete s.logoAR; save();
  const pv = $('#logoPrev'), del = $('#logoDel'); if (pv) pv.style.display = 'none'; if (del) del.style.display = 'none';
  toast('Logo retiré');
}
const EXCELJS = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
const loadScript = src => new Promise((res, rej) => { if (window.ExcelJS) return res(); const t = document.createElement('script'); t.src = src; t.onload = res; t.onerror = () => rej(new Error('chargement impossible')); document.head.appendChild(t); });
async function xlsLogo(sheets, file) { // Excel avec le logo (SheetJS ne sait pas mettre d'image : on utilise ExcelJS, chargé seulement ici)
  const sc = sch(), m = /^data:image\/(png|jpeg);base64,/.exec(sc.logo || ''); if (!m) return false;
  try { await loadScript(EXCELJS); } catch (e) { toast('Logo non inclus dans Excel (bibliothèque indisponible : connexion ?)'); return false; }
  try {
    const wb = new ExcelJS.Workbook(), img = wb.addImage({ base64: sc.logo, extension: m[1] }), h = 64, w = Math.min(180, Math.round(h * (sc.logoAR || 1)));
    sheets.forEach(sh => {
      const ws = wb.addWorksheet(sh.name.replace(/[\\/*?:\[\]]/g, ' ').slice(0, 31));
      ws.columns = sh.cols.map(c => ({ width: c }));
      for (let r = 1; r <= 3; r++) ws.getRow(r).height = 22;
      ws.addImage(img, { tl: { col: 0, row: 0 }, ext: { width: w, height: h } });
      let tc = 1, px = 0; while (px < w + 8 && tc <= sh.cols.length) { px += sh.cols[tc - 1] * 7 + 5; tc++; } // colonne où commence le texte, à droite du logo
      const c1 = ws.getRow(1).getCell(tc), c2 = ws.getRow(2).getCell(tc);
      c1.value = sc.name; c1.font = { bold: true, size: 16, color: { argb: 'FF1E2A52' } };
      c2.value = sh.title; c2.font = { size: 12, color: { argb: 'FF1E2A52' } };
      sh.rows.forEach((r, i) => {
        const row = ws.getRow(5 + i);
        r.forEach((v, c) => {
          const cell = row.getCell(c + 1); cell.value = v;
          if (i === 0) { cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E2A52' } }; }
          else {
            if ((sh.num || []).includes(c) && typeof v === 'number' && (sh.total == null || i <= sh.total)) cell.numFmt = '#,##0.00';
            if (sh.total === i) cell.font = { bold: true };
            if (sh.grey && sh.grey.has(i)) cell.font = { italic: true, color: { argb: 'FF8A92A8' } }; // jour non compté
            if (sh.hors && sh.hors.has(i)) { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFECCD' } }; cell.font = { bold: true, color: { argb: 'FFA05A00' } }; } // hors emploi du temps
          }
        });
      });
    });
    const buf = await wb.xlsx.writeBuffer();
    await saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), file);
    return true;
  } catch (e) { console.warn(e); toast('Excel avec logo impossible : export standard'); return false; }
}

/* ---------- Vacances / jours non travaillés : périodes et import CSV / Excel ---------- */
const OFFLBL = { ferie: 'Férié', absent: 'Absent', vacances: 'Vacances' };
const dow = d => new Date(d + 'T00:00:00').getDay();
const dateRange = (a, b) => { const out = [], d = new Date(a + 'T00:00:00'), e = new Date(b + 'T00:00:00'); for (; d <= e; d.setDate(d.getDate() + 1)) out.push(iso(d.getFullYear(), d.getMonth(), d.getDate())); return out; };
function contiguous(a, b) { // b suit a, éventuellement après un week-end
  const d = new Date(a + 'T00:00:00');
  for (;;) { d.setDate(d.getDate() + 1); const x = iso(d.getFullYear(), d.getMonth(), d.getDate()); if (x === b) return true; if (x > b || ![0, 6].includes(d.getDay())) return false; }
}
function offPeriods() { // jours off de l'école et de l'année affichées, regroupés en périodes
  const l = db.off.filter(o => o.school === db.current && o.date.startsWith(Y + '-')).sort((a, b) => a.date.localeCompare(b.date)), out = [];
  l.forEach(o => { const last = out[out.length - 1]; if (last && last.type === o.type && contiguous(last.to, o.date)) { last.to = o.date; last.n++; } else out.push({ type: o.type, from: o.date, to: o.date, n: 1 }); });
  return out;
}
function applyOff(items, label, extra) { // items : [{school, date, type}]
  const key = i => i.school + '|' + i.date, uniq = new Map(items.map(i => [key(i), i]));
  if (!uniq.size) return toast('Aucun jour à enregistrer'), false;
  const clash = [...uniq.values()].filter(i => db.sessions.some(x => x.school === i.school && x.date === i.date)).length;
  if (!confirm(`${uniq.size} jour(s) : ${label}.` + (clash ? `\n${clash} séance(s) déjà saisie(s) ces jours-là seront supprimées.` : '') + (extra ? '\n' + extra : '') + '\n\nContinuer ?')) return false;
  db.off = db.off.filter(o => !uniq.has(key(o)));
  db.sessions = db.sessions.filter(x => !uniq.has(key(x)));
  uniq.forEach(i => db.off.push({ school: i.school, date: i.date, type: i.type }));
  save(); render(); toast(uniq.size + ' jour(s) enregistré(s)'); return true;
}
function addPeriod() {
  const a = $('#vf').value, b = $('#vt').value || a, type = $('#vtype').value, skip = $('#vwe').checked;
  if (type === 'vacances' && !isEcole(sch())) return toast('Pas de vacances pour un cours particulier');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b) || b < a) return toast('Dates invalides');
  const days = dateRange(a, b); if (days.length > 366) return toast('Période trop longue (366 jours maximum)');
  applyOff(days.filter(d => !(skip && days.length > 1 && [0, 6].includes(dow(d)))).map(date => ({ school: db.current, date, type })), `${OFFLBL[type]} du ${frDate(a)} au ${frDate(b)}`);
}
function delPeriod(from, to, type) {
  if (!confirm(`Supprimer cette période (${OFFLBL[type]}) ?`)) return;
  db.off = db.off.filter(o => !(o.school === db.current && o.type === type && o.date >= from && o.date <= to));
  save(); render();
}
// --- lecture des fichiers
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0] || '', cnt = c => first.split(c).length - 1;
  const delim = [';', '\t', ','].map(c => [c, cnt(c)]).sort((a, b) => b[1] - a[1])[0][0], rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
}
const validDay = (y, mo, d) => { const t = new Date(y, mo - 1, d); return t.getFullYear() === y && t.getMonth() === mo - 1 && t.getDate() === d ? iso(y, mo - 1, d) : null; };
function toISODate(v) { // date Excel (numéro de série), texte AAAA-MM-JJ ou JJ/MM/AAAA
  if (v instanceof Date) return iso(v.getFullYear(), v.getMonth(), v.getDate());
  if (typeof v === 'number') { if (v < 20000 || v > 80000) return null; const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5); return iso(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); }
  const t = String(v == null ? '' : v).trim(); let m;
  if ((m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return validDay(+m[1], +m[2], +m[3]);
  if ((m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) return validDay(+m[3] < 100 ? +m[3] + 2000 : +m[3], +m[2], +m[1]);
  return null;
}
const normH = t => String(t == null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const normS = t => String(t == null ? '' : t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
function rowsToOff(rows, skipWe = true) { // -> { items, errors, lines }
  const idx = { s: 0, e: 1, t: 2, c: 3 }, errors = [], items = []; let start = 0, lines = 0;
  if (rows.length && !rows[0].some(c => toISODate(c))) { // 1re ligne = en-têtes
    start = 1; const h = rows[0].map(normH), find = names => h.findIndex(x => names.includes(x));
    idx.s = find(['debut', 'datedebut', 'datededebut', 'du', 'from', 'start', 'date']); idx.e = find(['fin', 'datefin', 'datedefin', 'au', 'to', 'end']);
    idx.t = find(['type', 'statut', 'nature']); idx.c = find(['ecole', 'etablissement', 'school']);
    if (idx.s < 0) return { items, errors: ['colonne « Début » introuvable'], lines };
  }
  rows.slice(start).forEach((r, i) => {
    const n = i + start + 1, a = toISODate(r[idx.s]), eRaw = idx.e >= 0 ? r[idx.e] : '', b = String(eRaw == null ? '' : eRaw).trim() === '' ? a : toISODate(eRaw);
    if (!a || !b || b < a) return errors.push(`ligne ${n} : dates invalides`);
    const tr = idx.t >= 0 ? normH(r[idx.t]) : '', type = !tr || tr.includes('vac') || tr.includes('conge') ? 'vacances' : tr.includes('feri') ? 'ferie' : tr.includes('abs') ? 'absent' : null;
    if (!type) return errors.push(`ligne ${n} : type inconnu « ${r[idx.t]} »`);
    const sc = idx.c >= 0 ? normS(r[idx.c]) : '';
    let schools = !sc ? [db.current] : ['toutes', 'tous', 'all', '*'].includes(sc) ? db.schools.map(x => x.id) : db.schools.filter(x => normS(x.name) === sc).map(x => x.id);
    if (!schools.length) return errors.push(`ligne ${n} : école inconnue « ${r[idx.c]} »`);
    if (type === 'vacances') { const ok = schools.filter(id => isEcole(db.schools.find(x => x.id === id))); if (!ok.length) return errors.push(`ligne ${n} : pas de vacances pour un cours particulier`); schools = ok; }
    const days = dateRange(a, b); if (days.length > 366) return errors.push(`ligne ${n} : période trop longue`);
    lines++; days.filter(d => !(skipWe && days.length > 1 && [0, 6].includes(dow(d)))).forEach(date => schools.forEach(school => items.push({ school, date, type })));
  });
  return { items, errors, lines };
}
async function importOff(file) {
  if (!file) return;
  try {
    let rows;
    if (/\.(csv|txt)$/i.test(file.name)) {
      const buf = await file.arrayBuffer(); let t = new TextDecoder('utf-8').decode(buf);
      if (t.includes('\uFFFD')) t = new TextDecoder('windows-1252').decode(buf); // CSV Excel français
      rows = parseCSV(t);
    } else {
      if (typeof XLSX === 'undefined') return toast('Lecteur Excel indisponible (hors ligne ?)');
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' }).filter(r => r.some(x => String(x).trim() !== ''));
    }
    const { items, errors, lines } = rowsToOff(rows, $('#vwe') ? $('#vwe').checked : true);
    if (!items.length) return toast(errors.length ? 'Import impossible : ' + errors[0] : 'Fichier vide');
    applyOff(items, `${lines} ligne(s) importée(s) depuis ${file.name}`, errors.length ? `${errors.length} ligne(s) ignorée(s) : ${errors.slice(0, 3).join(' ; ')}` : '');
  } catch (e) { console.warn(e); toast('Fichier illisible'); }
}
function modeleVacances() {
  saveBlob(new Blob(['\uFEFF' + 'Début;Fin;Type;École\r\n2025-04-14;2025-04-25;Vacances;\r\n2025-05-01;;Férié;\r\n2025-06-19;2025-06-20;Absent;Toutes\r\n'], { type: 'text/csv;charset=utf-8' }), 'modele-vacances.csv');
}
function vacancesCard() {
  const ec = isEcole(sch()), per = offPeriods(), badge = t => t === 'vacances' ? 'bg-info text-dark' : t === 'ferie' ? 'bg-secondary' : 'bg-warning text-dark';
  const list = per.length ? `<ul class="list-unstyled mb-0 mt-3">${per.map(x => `<li class="d-flex align-items-center gap-2 py-1 border-top flex-wrap"><span class="badge ${badge(x.type)}">${OFFLBL[x.type]}</span><span>${x.from === x.to ? frDate(x.from) : frDate(x.from) + ' → ' + frDate(x.to)}</span><small class="text-muted">${x.n} jour(s)</small><button class="btn btn-sm btn-outline-danger ms-auto" onclick="delPeriod('${x.from}','${x.to}','${x.type}')"><i class="fa-solid fa-trash"></i></button></li>`).join('')}</ul>` : `<small class="text-muted d-block mt-3">Aucune période enregistrée pour ${Y}.</small>`;
  return `<div class="cardx mt-3"><h6>${ec ? 'Vacances et jours non travaillés' : 'Jours non travaillés (férié / absent)'} — ${esc(sch().name)}</h6>
    <small class="text-muted d-block mb-2">Ces jours ne sont pas comptés et « Remplir le mois » les saute.${ec ? '' : ' <b>Cours particulier : pas de vacances</b> (vous pouvez travailler pendant les vacances) ; changez le type de l\'école dans « École sélectionnée » si besoin.'}</small>
    <div class="row g-2 align-items-end"><div class="col-6 col-md-3"><label>Type</label><select id="vtype" class="form-select">${ec ? '<option value="vacances">Vacances</option>' : ''}<option value="ferie">Férié</option><option value="absent">Absent</option></select></div>
    <div class="col-6 col-md-3"><label>Du</label><input id="vf" type="date" class="form-control"></div>
    <div class="col-6 col-md-3"><label>Au</label><input id="vt" type="date" class="form-control"></div>
    <div class="col-6 col-md-3"><button class="btn btn-tq w-100" onclick="addPeriod()">Ajouter la période</button></div>
    <div class="col-12"><label class="small"><input type="checkbox" id="vwe" checked> Ignorer le samedi et le dimanche</label></div></div>
    <hr><div class="d-flex gap-2 flex-wrap align-items-center"><label class="btn btn-outline-secondary btn-sm m-0"><i class="fa-solid fa-file-import"></i> Importer CSV / Excel<input type="file" accept=".csv,.txt,.xlsx,.xls" hidden onchange="importOff(this.files[0]);this.value=''"></label>
    <button class="btn btn-outline-secondary btn-sm" onclick="modeleVacances()"><i class="fa-solid fa-download"></i> Modèle CSV</button></div>
    <small class="text-muted d-block mt-2">Colonnes : <b>Début</b>, <b>Fin</b> (facultative), <b>Type</b> (Vacances / Férié / Absent), <b>École</b> (facultative : vide = école sélectionnée, « Toutes » = toutes les écoles). Dates : AAAA-MM-JJ ou JJ/MM/AAAA.</small>${list}</div>`;
}

function todayCard() {
  const dt = iso(now.getFullYear(), now.getMonth(), now.getDate()), cs = mine().find(s => s.date === dt), o = offOf(dt), plan = planOf(dt);
  const st = o ? (OFFLBL[o.type] || 'Absent') : cs ? fmtH(cs.hours) + ' h — ' + fmt(inc(cs)) + ' DH' : 'Non renseigné';
  const b = h => `<button class="btn btn-sm btn-tq" onclick="setSession('${dt}',${h})">${h} h</button>`;
  return `<div class="cardx mb-3"><div class="d-flex flex-wrap align-items-center gap-2"><div class="me-auto"><small class="text-muted">Aujourd'hui · ${wd(dt)} ${now.getDate()} ${MOIS[now.getMonth()]}</small><div class="fw-semibold">${st}</div></div>
    ${plan ? `<button class="btn btn-sm btn-gold" onclick="setSession('${dt}',${plan})">Emploi du temps (${fmtH(plan)} h)</button>` : ''}${b(2)}${b(4)}
    <button class="btn btn-sm btn-outline-secondary" onclick="askToday('${dt}')">Autre</button>
    <button class="btn btn-sm btn-outline-secondary" onclick="setOff('${dt}','absent')">Absent</button><button class="btn btn-sm btn-outline-secondary" onclick="setOff('${dt}','ferie')">Férié</button>
    ${cs || o ? `<button class="btn btn-sm btn-outline-danger" onclick="clearDay('${dt}')"><i class="fa-solid fa-xmark"></i></button>` : ''}</div></div>`;
}
const payKey = (y, m) => `${db.current}|${y}-${pad(m + 1)}`;
const paidOf = (y, m) => { const p = db.pay[payKey(y, m)]; return p && p.paid ? +p.amount : 0; };
const due = y => monthTotals(y).reduce((a, t, m) => a + Math.max(0, t.i - paidOf(y, m)), 0); // reste à encaisser
// Fenêtre « Marquer comme payé » : montant + date choisie dans le calendrier du téléphone/navigateur (plus de saisie manuelle AAAA-MM-JJ)
function askPay(amount, dateISO, title) {
  return new Promise(res => {
    const el = document.createElement('div');
    el.className = 'modal fade'; el.tabIndex = -1;
    el.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content">
      <div class="modal-header"><h6 class="modal-title m-0">${esc(title)}</h6></div>
      <div class="modal-body">
        <label class="form-label fw-semibold" for="payAmt">Montant reçu (DH)</label>
        <input id="payAmt" type="number" inputmode="decimal" min="0" step="0.01" class="form-control mb-3" value="${esc(String(amount))}">
        <label class="form-label fw-semibold" for="payDate">Date de réception</label>
        <input id="payDate" type="date" class="form-control" value="${esc(dateISO)}">
        <div id="payErr" class="text-danger small mt-2" style="display:none"></div></div>
      <div class="modal-footer m-0">
        <button type="button" class="btn btn-outline-secondary" data-a="cancel">Annuler</button>
        <button type="button" class="btn btn-tq" data-a="ok">Enregistrer</button></div></div></div>`;
    document.body.appendChild(el);
    const m = new bootstrap.Modal(el, { backdrop: 'static', keyboard: false }), q = i => el.querySelector(i);
    let ans = null;
    const submit = () => {
      const amt = parseFloat(String(q('#payAmt').value).replace(',', '.')), date = q('#payDate').value, err = q('#payErr');
      const msg = !(amt >= 0) ? 'Montant invalide.' : !/^\d{4}-\d{2}-\d{2}$/.test(date) ? 'Choisissez une date.' : '';
      if (msg) { err.textContent = msg; err.style.display = ''; return; }
      ans = { amount: amt, date }; m.hide();
    };
    el.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return; if (b.dataset.a === 'ok') submit(); else m.hide(); });
    el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    el.addEventListener('shown.bs.modal', () => { const i = q('#payAmt'); i.focus(); i.select(); });
    el.addEventListener('hidden.bs.modal', () => { el.remove(); res(ans); });
    m.show();
  });
}
async function setPay(on) {
  const k = payKey(Y, M);
  if (!on) { delete db.pay[k]; save(); return render(); }
  const t = sum(byMonth(Y, M));
  const r = await askPay(t.i, iso(now.getFullYear(), now.getMonth(), now.getDate()), 'Paiement de ' + MOIS[M] + ' ' + Y + ' — ' + sch().name);
  if (!r) return;
  db.pay[k] = { paid: true, date: r.date, amount: r.amount }; save(); render(); toast('Paiement enregistré');
}

/* ---------- Synchronisation entre appareils (fichier partagé sur GitHub) ----------
   Vos données ne changent pas de forme : chaque élément (école, séance, jour férié/absence, paiement) est repéré par sa clé
   (ex. école + date) et reçoit une date de dernière modification, gardée à part (suiviHeuresSyncMeta).
   Fusion : pour chaque élément, la modification la plus récente gagne ; les suppressions sont propagées.
   Hors ligne : tout reste sur l'appareil et part au retour d'internet. */
const SYNC_FILE = '/sync/data.json', SMK = 'suiviHeuresSyncMeta';
let smeta = null, syncTimer, syncBusy = false, syncAgain = false, syncState = 'idle', pendingRender = false, lastTry = 0, syncLast = +localStorage.getItem('suiviHeuresLastSync') || 0;
const hhmm = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const enc = o => btoa(unescape(encodeURIComponent(JSON.stringify(o))));
const dec = c => JSON.parse(decodeURIComponent(escape(atob(c.replace(/\n/g, '')))));
const saveMeta = () => { try { localStorage.setItem(SMK, JSON.stringify(smeta)); } catch (e) {} };
const stableSched = o => Object.keys(o || {}).sort().map(k => [k, +o[k]]);
function records() { // tout ce qui se synchronise, sous forme clé -> valeur
  const m = new Map(), add = (k, v) => m.set(k, { v, sig: JSON.stringify(v) });
  db.schools.forEach(x => add('C|' + x.id, { id: x.id, name: x.name, rate: +x.rate || 0, notes: x.notes || '', sched: stableSched(x.sched), ...(x.kind === 'cours' ? { kind: 'cours' } : {}), ...(x.logo ? { logo: x.logo, logoAR: x.logoAR || 1 } : {}) }));
  db.sessions.forEach(x => add('S|' + x.school + '|' + x.date, { school: x.school, date: x.date, hours: +x.hours, rate: +x.rate, notes: x.notes || '' }));
  db.off.forEach(x => add('O|' + x.school + '|' + x.date, { school: x.school, date: x.date, type: x.type }));
  Object.entries(db.pay).forEach(([k, x]) => { if (x) add('P|' + k, { paid: !!x.paid, date: x.date || '', amount: +x.amount || 0 }); });
  return m;
}
function initMeta() {
  if (smeta) return;
  try { const m = JSON.parse(localStorage.getItem(SMK)); if (m && m.u && m.sig && m.tomb) { smeta = m; return; } } catch (e) {}
  smeta = { u: {}, sig: {}, tomb: {} }; // état de départ : les données existantes n'ont pas de date (0), la 1re modification leur en donne une
  records().forEach((r, k) => { smeta.sig[k] = r.sig; smeta.u[k] = 0; });
  saveMeta();
}
function resetMeta() { smeta = null; try { localStorage.removeItem(SMK); } catch (e) {} initMeta(); }
function stampChanges() { // compare les données à l'état connu : date les éléments modifiés, note les suppressions
  initMeta();
  const cur = records(), t = Date.now(); let ch = false;
  cur.forEach((r, k) => { if (smeta.sig[k] !== r.sig) { smeta.sig[k] = r.sig; smeta.u[k] = t; delete smeta.tomb[k]; ch = true; } });
  Object.keys(smeta.sig).forEach(k => { if (!cur.has(k)) { delete smeta.sig[k]; delete smeta.u[k]; smeta.tomb[k] = t; ch = true; } });
  if (ch) saveMeta();
  return ch;
}
function snapshot() { const rec = {}; records().forEach((r, k) => { rec[k] = { u: smeta.u[k] || 0, v: r.v }; }); return { v: 2, rec, tomb: { ...smeta.tomb } }; }
const canonS = x => JSON.stringify([Object.keys(x.rec || {}).sort().map(k => [k, +x.rec[k].u || 0, JSON.stringify(x.rec[k].v)]), Object.keys(x.tomb || {}).sort().map(k => [k, x.tomb[k]])]);
function validRemote(k, v) {
  if (!v || typeof v !== 'object') return false;
  const date = /^\d{4}-\d{2}-\d{2}$/;
  if (k[0] === 'C') return k === 'C|' + v.id && typeof v.name === 'string';
  if (k[0] === 'S') return date.test(v.date) && k === 'S|' + v.school + '|' + v.date && v.hours > 0 && v.hours <= 24 && v.rate >= 0;
  if (k[0] === 'O') return date.test(v.date) && k === 'O|' + v.school + '|' + v.date && (v.type === 'ferie' || v.type === 'absent' || v.type === 'vacances');
  if (k[0] === 'P') return /^P\|.+\|\d{4}-\d{2}$/.test(k) && typeof v.paid === 'boolean';
  return false;
}
function mergeSync(r) {
  initMeta();
  const loc = records(), R = {}, tomb = { ...((r && r.tomb) || {}) };
  Object.keys((r && r.rec) || {}).forEach(k => { const e = r.rec[k]; if (e && validRemote(k, e.v)) R[k] = { u: +e.u || 0, v: e.v, sig: JSON.stringify(e.v) }; });
  // appareil neuf : son école par défaut (jamais utilisée) est remplacée par celles du serveur
  const s0 = db.schools[0];
  if (db.schools.length === 1 && !db.sessions.length && !db.off.length && !Object.keys(db.pay).length && s0.name === 'Mon École' && !s0.notes
      && !Object.keys(s0.sched || {}).length && !(smeta.u['C|' + s0.id] > 0) && Object.keys(R).some(k => k[0] === 'C')) loc.delete('C|' + s0.id);
  Object.keys(smeta.tomb).forEach(k => { tomb[k] = Math.max(+tomb[k] || 0, smeta.tomb[k]); });
  const out = new Map();
  new Set([...loc.keys(), ...Object.keys(R)]).forEach(k => {
    const l = loc.get(k), x = R[k], lu = l ? (smeta.u[k] || 0) : 0;
    const w = l && x ? ((lu > x.u || (lu === x.u && l.sig >= x.sig)) ? { u: lu, v: l.v, sig: l.sig } : x) : l ? { u: lu, v: l.v, sig: l.sig } : x;
    if (w && !(k in tomb && tomb[k] >= w.u)) out.set(k, w); // supprimé plus récemment ailleurs : on le retire
  });
  const schoolOf = k => k[0] === 'P' ? k.slice(2, k.lastIndexOf('|')) : out.get(k).v.school;
  [...out.keys()].filter(k => k[0] !== 'C' && !out.has('C|' + schoolOf(k))).forEach(k => out.delete(k)); // éléments d'une école supprimée
  [...out.keys()].filter(k => k[0] === 'S').forEach(k => { // séance et férié/absence le même jour : le plus récent gagne
    const ok = 'O|' + k.slice(2);
    if (out.has(ok)) { if (out.get(ok).u > out.get(k).u) out.delete(k); else out.delete(ok); }
  });
  const yr = Date.now() - 365 * 864e5;
  Object.keys(tomb).forEach(k => { if (out.has(k) || tomb[k] < yr) delete tomb[k]; });
  // application aux données
  const prev = Object.fromEntries(db.schools.map(x => ['C|' + x.id, x]));
  const order = db.schools.map(x => 'C|' + x.id), sk = [...out.keys()].filter(k => k[0] === 'C');
  sk.sort((a, b) => { const ia = order.indexOf(a), ib = order.indexOf(b); return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || (a < b ? -1 : 1); });
  db.schools = sk.map(k => { const v = out.get(k).v; return { ...(prev[k] || {}), id: v.id, name: v.name, rate: v.rate, notes: v.notes, sched: Object.fromEntries(v.sched || []), kind: v.kind === 'cours' ? 'cours' : 'ecole', logo: v.logo || '', logoAR: v.logoAR || 0 }; });
  const of = t => [...out].filter(([k]) => k[0] === t);
  db.sessions = of('S').map(([, w]) => ({ school: w.v.school, date: w.v.date, hours: w.v.hours, rate: w.v.rate, notes: w.v.notes || '' }));
  db.off = of('O').map(([, w]) => ({ school: w.v.school, date: w.v.date, type: w.v.type }));
  db.pay = {}; of('P').forEach(([k, w]) => { db.pay[k.slice(2)] = { paid: w.v.paid, date: w.v.date, amount: w.v.amount }; });
  if (!db.schools.length) { const id = uid(); db.schools = [{ id, name: 'Mon École', rate: 100, notes: '' }]; }
  if (!db.schools.some(x => x.id === db.current)) db.current = db.schools[0].id;
  smeta = { u: {}, sig: {}, tomb };
  records().forEach((rec, k) => { smeta.sig[k] = rec.sig; smeta.u[k] = out.has(k) ? out.get(k).u : 0; });
  saveMeta();
}
/* ---------- Synchronisation Supabase (alternative à GitHub) ----------
   Même logique de fusion que ci-dessus ; seul le « stockage distant » change : une ligne par utilisateur (table sync_state, voir supabase.sql).
   Connexion e-mail + mot de passe (Supabase Auth) ; la sécurité repose sur la RLS : chaque utilisateur ne voit que sa ligne.
   La clé « anon » est publique par conception ; le mot de passe n'est jamais enregistré, seulement la session. */
const SBK = 'suiviHeuresSB'; // stocké à part : jamais inclus dans la sauvegarde JSON
// Configuration du projet intégrée : l'utilisateur n'a plus à saisir URL, clé ou nom de table.
const SB_URL = 'https://xziuvncznegzmlavgprs.supabase.co';
const SB_PUBLIC_KEY = 'sb_publishable_EHXpGaTevQPvl_Fz8jQe4A_dl6UHnm0';
let sb = (() => { try { return JSON.parse(localStorage.getItem(SBK)) || {}; } catch (e) { return {}; } })();
sb.url = SB_URL; sb.key = SB_PUBLIC_KEY; sb.table = 'sync_state';
if (typeof sb.sync !== 'boolean') sb.sync = true;
const sbSave = () => { sb.url = SB_URL; sb.key = SB_PUBLIC_KEY; sb.table = 'sync_state'; try { localStorage.setItem(SBK, JSON.stringify(sb)); } catch (e) {} };
let rtLastW = -1; // dernière version écrite par CET appareil (pour ignorer l'écho de nos propres écritures)
const sbReady = () => !!(sb.url && sb.key);
const sbTable = () => /^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(sb.table || '') ? sb.table : 'sync_state'; // une table par application : deux applications ne s'écrasent jamais
const hashS = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + t.length; };
const useSb = () => !!(sb.sync && sbReady());
const ghOn = () => !!(gh.sync && gh.owner && gh.repo && gh.token);   // GitHub prêt à synchroniser
const sbOn = () => !!(sb.sync && sbReady() && sb.refresh);            // Supabase prêt à synchroniser (connecté)
const syncOn = () => !!gh.sync || useSb();                            // au moins une synchro cochée (les deux peuvent l'être en même temps)
const canSync = () => ghOn() || sbOn();
function sbCfg() {
  const was = sb.sync;
  const emailInput = document.getElementById('sbe');
  const syncInput = document.getElementById('sbs');
  sb = { ...sb, url: SB_URL, key: SB_PUBLIC_KEY, email: emailInput ? emailInput.value.trim() : (sb.email || ''), table: 'sync_state', sync: syncInput ? syncInput.checked : sb.sync };
  sbSave();
  if (sb.sync && !was) { syncNow(); rtConnect(); } else if (!sb.sync) { setSync('idle'); rtStop(); }
}
const sbErr = async (r, fallback) => { let m = ''; try { const j = await r.json(); m = j.error_description || j.msg || j.message || j.error || ''; } catch (e) {} return Object.assign(new Error(m || fallback + ' (' + r.status + ')'), { status: r.status }); };
function sbSession(j) { sb.access = j.access_token; sb.refresh = j.refresh_token; sb.exp = Date.now() + (j.expires_in || 3600) * 1000; sbSave(); rtAuth(j.access_token); }
async function sbLogin() {
  try {
    sbCfg();
    const pw = $('#sbp').value;
    if (!sbReady() || !sb.email || !pw) return toast('Saisissez votre e-mail et votre mot de passe');
    const r = await fetch(sb.url + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: sb.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: sb.email, password: pw }) });
    if (!r.ok) throw await sbErr(r, 'connexion refusée');
    sbSession(await r.json()); $('#sbp').value = '';
    toast('Connecté à Supabase'); render(); if (sb.sync) { syncNow(); rtStop(); rtConnect(); }
  } catch (e) { toast('Supabase : ' + (e.status ? e.message : 'pas de connexion')); }
}
function sbLogout() { sb.access = sb.refresh = ''; sb.exp = 0; sbSave(); rtStop(); setSync('idle'); render(); toast('Déconnecté de Supabase'); }
async function sbToken() {
  if (!sb.refresh) throw Object.assign(new Error('non connecté à Supabase'), { status: 401 });
  if (sb.access && sb.exp - 60000 > Date.now()) return sb.access;
  const r = await fetch(sb.url + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: sb.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: sb.refresh }) });
  if (!r.ok) { if (r.status >= 400 && r.status < 500) { sb.access = sb.refresh = ''; sbSave(); } throw await sbErr(r, 'session expirée, reconnectez-vous'); }
  sbSession(await r.json()); return sb.access;
}
async function sbRest(method, query, body, prefer) {
  const h = { apikey: sb.key, Authorization: 'Bearer ' + await sbToken(), 'Content-Type': 'application/json' };
  if (prefer) h.Prefer = prefer;
  const r = await fetch(sb.url + '/rest/v1/' + sbTable() + query, { method, cache: 'no-store', headers: h, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw await sbErr(r, 'erreur');
  return method === 'GET' || prefer === 'return=representation' ? r.json() : null;
}
/* Un service worker ou un cache intermédiaire peut renvoyer une ancienne réponse GET (version périmée → faux conflits). Chaque lecture a donc une URL unique : filtre toujours vrai avec un identifiant aléatoire. */
const sbBust = () => '&user_id=neq.' + (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : r & 3 | 8).toString(16); }));
async function sbGet() { const a = await sbRest('GET', '?select=data,version&limit=1' + sbBust()); return a[0] ? { data: a[0].data, version: a[0].version } : null; }
async function sbVer() { const a = await sbRest('GET', '?select=version&limit=1' + sbBust()); return a[0] ? a[0].version : null; } // quelques octets seulement
const sbFail = (m) => Object.assign(new Error(m), { status: 403 }); // status défini : affiché comme erreur Supabase (pas « pas de connexion ») et non rejoué
async function sbPut(snap, cur) { // concurrence optimiste : n'écrit que si personne n'a écrit entre-temps (équivalent du « sha » GitHub). Renvoie la nouvelle version.
  if (!cur) {
    try { await sbRest('POST', '', { data: snap }); rtLastW = 1; return 1; }
    catch (e) {
      if (e.status !== 409) throw e;
      if (await sbVer() == null) throw sbFail('Supabase : une ligne existe déjà mais ce compte ne peut pas la lire (policy « select » manquante ?). Relancez le fichier SQL dans Supabase');
      throw Object.assign(new Error('conflit'), { status: 409 }); // vrai conflit : un autre appareil vient de créer la ligne
    }
  }
  const a = await sbRest('PATCH', '?version=eq.' + cur.version, { data: snap, version: cur.version + 1, updated_at: new Date().toISOString() }, 'return=representation');
  if (a.length) { rtLastW = cur.version + 1; return cur.version + 1; }
  const sv = await sbVer();
  if (sv === cur.version) throw sbFail('Supabase : écriture refusée alors que la version n\'a pas changé (policy « update » manquante ?). Relancez le fichier SQL dans Supabase');
  throw Object.assign(new Error('conflit'), { status: 409, sv }); // vrai conflit : la version a changé entre-temps
}

/* ---------- Temps réel Supabase (WebSocket, protocole Phoenix) ----------
   Supabase prévient l'application dès qu'un autre appareil modifie la ligne : on lance alors une synchro Supabase (qui ne télécharge
   que si la version a changé). La vérification périodique reste en filet de sécurité (appareil en veille, coupure réseau…).
   Prérequis : la table doit être dans la publication « supabase_realtime » (voir supabase.sql). */
let rtWs = null, rtHb = null, rtRetryT = null, rtSyncT = null, rtTokT = null, rtRef = 0, rtTries = 0, rtState = 'off', rtMsg = '', rtTopic = '', rtJoinRef = '';
const rtLabel = () => ({ on: 'Temps réel actif', connecting: 'Temps réel : connexion…', off: 'Temps réel inactif', error: 'Temps réel indisponible' + (rtMsg ? ' (' + rtMsg + ')' : '') }[rtState] || '');
function rtSet(st, msg) { rtState = st; rtMsg = msg || ''; const e = document.getElementById('rtst'); if (e) e.textContent = rtLabel(); }
function rtSend(ws, topic, event, payload, joinRef) { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ topic, event, payload, ref: String(++rtRef), join_ref: joinRef })); }
function rtKick(delay) { clearTimeout(rtSyncT); rtSyncT = setTimeout(() => syncNow(true, 'sb'), delay); }
function rtRetry(slow) {
  clearTimeout(rtRetryT); if (!sbOn()) return;
  const d = slow ? 60000 : Math.min(30000, 1000 * Math.pow(2, Math.min(rtTries++, 5))) + Math.random() * 500;
  rtRetryT = setTimeout(rtConnect, d);
}
function rtStop() {
  clearTimeout(rtRetryT); clearTimeout(rtSyncT); clearInterval(rtHb); clearInterval(rtTokT);
  if (rtWs) { const w = rtWs; rtWs = null; w.onclose = w.onerror = w.onmessage = null; try { w.close(); } catch (e) {} }
  rtTries = 0; rtSet('off');
}
function rtAuth(token) { if (rtWs && rtWs.readyState === 1 && rtTopic) rtSend(rtWs, rtTopic, 'access_token', { access_token: token }, rtJoinRef); }
async function rtConnect() {
  if (rtWs || !sbOn() || navigator.onLine === false || document.hidden || typeof WebSocket === 'undefined') return;
  rtSet('connecting');
  let token; try { token = await sbToken(); } catch (e) { return rtRetry(); }
  if (rtWs) return; // une autre connexion a démarré pendant l'attente
  let ws; try { ws = new WebSocket(sb.url.replace(/^http/i, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(sb.key) + '&vsn=1.0.0'); } catch (e) { return rtRetry(); }
  rtWs = ws; rtTopic = 'realtime:' + sbTable() + '-live';
  ws.onopen = () => {
    rtJoinRef = String(rtRef + 1);
    rtSend(ws, rtTopic, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: '' }, postgres_changes: [{ event: '*', schema: 'public', table: sbTable() }], private: false }, access_token: token }, rtJoinRef);
    clearInterval(rtHb); rtHb = setInterval(() => rtSend(ws, 'phoenix', 'heartbeat', {}), 25000);
    clearInterval(rtTokT); rtTokT = setInterval(() => { sbToken().catch(() => {}); }, 300000); // renouvelle le jeton avant son expiration (il est ensuite transmis au canal)
  };
  ws.onmessage = ev => {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.topic !== rtTopic) return;
    const pl = m.payload || {};
    if (m.event === 'phx_reply' && m.ref === rtJoinRef) {
      if (pl.status === 'ok') { rtTries = 0; rtSet('on'); rtKick(0); } // rattrapage de ce qui a pu arriver pendant la coupure
      else { rtSet('error', 'abonnement refusé'); ws.close(); rtRetry(true); }
    } else if (m.event === 'system' && pl.status === 'error') {
      rtSet('error', 'activez le temps réel sur la table : relancez supabase.sql'); try { ws.close(); } catch (e) {} rtRetry(true);
    } else if (m.event === 'postgres_changes') {
      const rec = pl.data && pl.data.record;
      if (rec && (rec.version === rtLastW || (sb.ver != null && rec.version <= sb.ver))) return; // écho de notre propre écriture
      rtKick(300);
    } else if (m.event === 'phx_error' || m.event === 'phx_close') { try { ws.close(); } catch (e) {} }
  };
  ws.onclose = () => { if (rtWs !== ws) return; rtWs = null; clearInterval(rtHb); clearInterval(rtTokT); if (rtState !== 'error') rtSet(sbOn() ? 'connecting' : 'off'); rtRetry(rtState === 'error'); };
  ws.onerror = () => { try { ws.close(); } catch (e) {} };
}

function syncInfo() {
  if (!syncOn()) return 'Désactivée';
  return ({ sync: 'Synchronisation…', pending: 'Modifications en attente…', offline: 'Hors ligne : envoi dès le retour d\'internet', error: 'Échec, nouvel essai automatique' }[syncState])
    || (syncLast ? 'Dernière synchro à ' + hhmm(syncLast) : 'Pas encore synchronisé');
}
function setSync(st) {
  syncState = st;
  const info = $('#syncInfo'); if (info) info.textContent = syncInfo();
  let b = $('#syncBadge');
  if (!syncOn()) { if (b) b.style.display = 'none'; return; }
  if (!b) {
    const bar = $('.topbar'); if (!bar) return;
    b = document.createElement('span'); b.id = 'syncBadge'; b.style.cursor = 'pointer'; b.onclick = () => syncNow();
    bar.insertBefore(b, bar.querySelector('.ms-auto'));
  }
  const m = { sync: ['fa-rotate fa-spin', 'bg-info', 'Synchro…'], pending: ['fa-cloud-arrow-up', 'bg-warning text-dark', 'En attente'], offline: ['fa-cloud-arrow-up', 'bg-warning text-dark', 'Hors ligne'], error: ['fa-triangle-exclamation', 'bg-danger', 'Erreur'] }[st]
    || ['fa-circle-check', 'bg-success', syncLast ? hhmm(syncLast) : 'OK'];
  b.style.display = ''; b.className = 'badge rounded-pill ' + m[1]; b.title = syncInfo();
  b.innerHTML = `<i class="fa-solid ${m[0]}"></i> <span class="d-none d-sm-inline">${m[2]}</span>`;
}
function scheduleSync(delay = 1200) {
  if (!canSync()) return;
  clearTimeout(syncTimer); setSync(navigator.onLine === false ? 'offline' : 'pending');
  syncTimer = setTimeout(() => syncNow(true), delay);
}
const typing = () => { const a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && $('#view').contains(a)); };
function softRender() { if (typing()) pendingRender = true; else render(); } // ne coupe pas une saisie en cours
/* Fusion + envoi vers UN stockage distant (GitHub ou Supabase). Renvoie true si les données locales ont changé. */
async function syncBackend(kind, quick) {
  const isSb = kind === 'sb';
  let done = false, changed = false, ver = null, lastSv = null;
  const view = () => JSON.stringify([db.schools, db.sessions, db.off, db.pay]);
  // Supabase, synchro automatique : si la version distante n'a pas bougé et qu'on n'a rien changé, on s'arrête (aucun téléchargement)
  if (isSb && quick && sb.ver != null && sb.h) { initMeta(); const v = await sbVer(); if (v != null && v === sb.ver && hashS(canonS(snapshot())) === sb.h) return false; }
  for (let i = 0; i < 3 && !done; i++) {
    const cur = isSb ? await sbGet() : await ghApi('GET', null, SYNC_FILE);
    let remote = null;
    if (isSb) ver = cur ? cur.version : null;
    if (cur) { if (isSb) remote = cur.data; else { if (!cur.content) throw new Error('fichier de synchronisation trop volumineux'); remote = dec(cur.content); } }
    if (remote) { const before = view(); mergeSync(remote); if (view() !== before) { changed = true; try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (e) {} } }
    initMeta();
    const snap = snapshot();
    if (remote && canonS(snap) === canonS(remote)) { done = true; break; } // rien à envoyer
    try { if (isSb) ver = await sbPut(snap, cur); else await ghApi('PUT', { message: 'sync ' + new Date().toISOString(), content: enc(snap), sha: cur ? cur.sha : undefined }, SYNC_FILE); done = true; }
    catch (e) { if (e.status === 409 || e.status === 422) { if (e.sv != null) lastSv = e.sv; continue; } throw e; } // un autre appareil a écrit entre-temps : on refusionne
  }
  if (!done) throw Object.assign(new Error(isSb ? 'conflit de version persistant' + (lastSv != null ? ' (serveur : ' + lastSv + ')' : '') + '. Fermez l\'application sur les autres appareils/onglets, mettez la page à jour puis réessayez' : 'conflit, nouvel essai plus tard'), { status: 409 });
  if (isSb) { initMeta(); sb.ver = ver; sb.h = hashS(canonS(snapshot())); sbSave(); }
  return changed;
}
async function syncNow(silent, only) {
  if (only && !(only === 'sb' ? sbOn() : ghOn())) return;
  if (!canSync()) { if (!silent) toast(sb.sync && !sb.refresh ? 'Connectez-vous à Supabase (e-mail + mot de passe)' : 'Cochez la synchronisation et remplissez les identifiants (GitHub ou Supabase)'); return; }
  if (syncBusy) { syncAgain = true; return; }
  clearTimeout(syncTimer);
  if (navigator.onLine === false) return setSync('offline');
  syncBusy = true; setSync('sync');
  const kinds = [ghOn() && 'gh', sbOn() && 'sb'].filter(Boolean).filter(k => !only || k === only), names = { gh: 'GitHub', sb: 'Supabase' }, errs = []; let changed = false, ok = 0;
  const cnt = () => ({ s: db.sessions.length, e: db.schools.length, o: db.off.length, p: Object.keys(db.pay).length }), c0 = cnt();
  try {
    // si l'un des deux stockages apporte du nouveau, on repasse sur l'autre pour qu'ils restent identiques
    for (let pass = 0; pass < (kinds.length > 1 ? 2 : 1); pass++) {
      let again = false;
      for (const k of kinds) {
        if (errs.some(e => e.k === k)) continue; // ce stockage a échoué : on ne réessaie pas dans cette synchro
        try { const c = await syncBackend(k, silent); if (pass === 0) ok++; if (c) { changed = true; again = true; } }
        catch (e) { errs.push({ k, e }); console.warn('Synchro ' + names[k], e); }
      }
      if (!again) break;
    }
    if (ok) { syncLast = Date.now(); localStorage.setItem('suiviHeuresLastSync', syncLast); }
    if (changed) {
      softRender();
      const c1 = cnt(), src = kinds.map(k => names[k]).join(' + '), d = c1.s - c0.s;
      if (!c0.s && !c0.o && !c0.p) { if (c1.s || c1.o || c1.p) toast(`✅ Restauration effectuée depuis ${src} : ${c1.s} séance(s), ${c1.e} école(s)`, 7000); } // appareil vide : les données viennent d'être récupérées (rien à signaler si seules les écoles par défaut ont été alignées)
      else toast('🔄 Données mises à jour depuis un autre appareil (' + src + ')' + (d ? ' : ' + (d > 0 ? '+' : '') + d + ' séance(s)' : ''), 4000);
    }
    if (errs.length) {
      const net = errs.every(x => !x.e.status);
      setSync(net ? 'offline' : 'error');
      if (!silent) toast('Synchronisation : ' + errs.map(x => names[x.k] + ' → ' + (x.e.status ? x.e.message : 'pas de connexion')).join(' ; '), 6000);
    } else { setSync('ok'); if (!silent && !changed) toast('Synchronisation terminée (' + kinds.map(k => names[k]).join(' + ') + ')'); }
  } finally { syncBusy = false; if (syncAgain) { syncAgain = false; scheduleSync(1000); } }
}
const autoSync = () => { if (syncOn() && Date.now() - lastTry > 10000) { lastTry = Date.now(); syncNow(true); } };

/* ---------- Graphiques ---------- */
function drawCharts() {
  Chart.defaults.color = dark ? '#cbd3ea' : '#22262E'; Chart.defaults.borderColor = dark ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.1)';
  const t = monthTotals(Y), mk = (id, label, data, color, type) => { const c = $('#' + id); if (c) charts.push(new Chart(c, { type, data: { labels: MOIS.map(m => m.slice(0, 3)), datasets: [{ label, data, backgroundColor: color, borderColor: color, tension: .35, fill: false }] }, options: { plugins: { legend: { position: 'bottom' } } } })); };
  mk('c1', 'Revenu (DH)', t.map(x => x.i), '#0E8FA0', page === 'annual' ? 'line' : 'bar');
  mk('c2', 'Heures', t.map(x => x.h), '#F2A33A', 'bar');
}

/* ---------- Exports ---------- */
const sl = () => sch().name.replace(/[^\w\u00C0-\u017F]+/g, '-'); // nom d'école utilisable dans un nom de fichier
function xlsSave(wb, name) { saveBlob(new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name); }
const dash = n => n ? n : '-';
// Jours non travaillés (fériés / vacances / absences) : jamais comptés dans les heures ni le revenu
const offsIn = prefix => db.off.filter(o => o.school === db.current && o.date.startsWith(prefix) && inPlan(o)).sort((a, b) => a.date.localeCompare(b.date)); // prefix : 'AAAA' ou 'AAAA-MM' ; un jour férié/absence/vacances tombant un jour NON prévu à l'emploi du temps n'est pas compté (ex. un dimanche sans cours)
const offStat = l => ({ ferie: l.filter(o => o.type === 'ferie').length, vacances: l.filter(o => o.type === 'vacances').length, absent: l.filter(o => o.type === 'absent').length, n: l.length });
const offTxt = st => [st.ferie && `${st.ferie} férié(s)`, st.vacances && `${st.vacances} vacances`, st.absent && `${st.absent} absence(s)`].filter(Boolean).join(', ');
const offCell = prefix => { const st = offStat(offsIn(prefix)); return st.n ? offTxt(st) : '-'; };
const offKpi = (label, prefix) => { const st = offStat(offsIn(prefix)); return kpi2(label, st.n || '-', st.n ? offTxt(st) : 'Aucun'); };
const offSummary = st => [['Jours non travaillés (non comptés)', st.n ? `${st.n} jour(s)` : 'Aucun'], ['Dont jours fériés', st.ferie], ...(isEcole(sch()) ? [['Dont jours de vacances', st.vacances]] : []), ['Dont jours d\'absence', st.absent]];
const hasPlan = sc => Object.values((sc || sch()).sched || {}).some(h => +h > 0);
const horsPlan = x => hasPlan() && (!planOf(x.date) || Math.abs(x.hours - planOf(x.date)) > 0.001); // travaillé hors emploi du temps : jour non prévu ou heures différentes
const minDate = (a, b) => (a < b ? a : b);
const inPlan = o => !hasPlan() || planOf(o.date) > 0; // jour non compté qui tombe un jour prévu à l'emploi du temps
const isoToday = () => { const d = new Date(); return iso(d.getFullYear(), d.getMonth(), d.getDate()); };
const addDays = (dt, n) => { const d = new Date(dt + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d.getFullYear(), d.getMonth(), d.getDate()); };
// Jours prévus à l'emploi du temps mais jamais saisis (ni séance, ni férié/vacances/absence), entre from et to ; rien avant la 1re saisie de l'école
function gapDays(sid, from, to) {
  const sc = db.schools.find(x => x.id === sid); if (!sc || !hasPlan(sc)) return [];
  const have = new Set(), out = []; let first = '';
  [...db.sessions, ...db.off].forEach(x => { if (x.school === sid) { have.add(x.date); if (!first || x.date < first) first = x.date; } });
  if (!first) return [];
  for (let d = first > from ? first : from; d <= to; d = addDays(d, 1)) { const h = +(sc.sched || {})[wdi(d)] || 0; if (h > 0 && !have.has(d)) out.push({ date: d, h }); }
  return out;
}
const dayLines = (prefix, rs, ro, keepOff = () => true) => [...mine().filter(x => x.date.startsWith(prefix)).map(x => ({ d: x.date, r: rs(x), hors: horsPlan(x) })), ...offsIn(prefix).filter(keepOff).map(o => ({ d: o.date, off: true, r: ro(o) }))].sort((a, b) => a.d.localeCompare(b.d));
async function xlsMonth() {
  const t = sum(byMonth(Y, M)), pre = `${Y}-${pad(M + 1)}`, st = offStat(offsIn(pre));
  const lines = dayLines(pre, x => [x.date, wd(x.date), horsPlan(x) ? 'Travaillé — hors emploi du temps' : 'Travaillé', x.hours, x.rate, inc(x), x.notes], o => [o.date, wd(o.date), `${OFFLBL[o.type]} — non compté`, '', '', '', ''], inPlan);
  const rows = [['Date', 'Jour', 'Statut', 'Heures', 'Taux (DH)', 'Revenu (DH)', 'Notes'], ...lines.map(x => x.r), ['Total', '', '', dash(t.h), '', dash(t.i), ''], [], ...offSummary(st).map(([a, b]) => [a, '', '', b]),
    ['Jours hors emploi du temps', '', '', lines.filter(x => x.hors).length], ['Jours prévus non saisis', '', '', gapDays(db.current, pre + '-01', minDate(pre + '-' + pad(dim(Y, M)), addDays(isoToday(), -1))).length]];
  const ti = lines.length + 1, file = `rapport-${sl()}-${MOIS[M]}-${Y}.xlsx`;
  if (await xlsLogo([{ name: MOIS[M], title: `Rapport mensuel — ${MOIS[M]} ${Y}`, rows, cols: [12, 12, 22, 10, 12, 14, 30], num: [3, 4, 5], total: ti, grey: new Set(lines.map((x, i) => x.off ? i + 1 : -1)), hors: new Set(lines.map((x, i) => x.hors ? i + 1 : -1)) }], file)) return;
  const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = [12, 12, 22, 10, 12, 14, 30].map(w => ({ wch: w }));
  Object.keys(ws).forEach(k => { if (k[0] !== '!' && typeof ws[k].v === 'number' && +k.replace(/[A-Z]+/, '') <= ti + 1) ws[k].z = '#,##0.00'; });
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, MOIS[M]); xlsSave(wb, file);
}
async function xlsYear() {
  const t = monthTotals(Y), tot = sum(mine().filter(x => yearOf(x) === Y)), stY = offStat(offsIn(String(Y))), mst = i => offStat(offsIn(`${Y}-${pad(i + 1)}`));
  const sRows = [['Mois', 'Jours', 'Heures', 'Revenu (DH)', 'Jours fériés', 'Jours vacances', 'Jours absence'],
    ...t.map((x, i) => { const o = mst(i); return [MOIS[i], dash(x.d), dash(x.h), dash(x.i), dash(o.ferie), dash(o.vacances), dash(o.absent)]; }),
    ['Total', dash(tot.d), dash(tot.h), dash(tot.i), dash(stY.ferie), dash(stY.vacances), dash(stY.absent)], [],
    ['Les jours fériés, vacances et absences ne sont pas comptés dans les heures ni dans le revenu.']];
  const lines = dayLines(String(Y), x => [x.date, wd(x.date), horsPlan(x) ? 'Travaillé — hors emploi du temps' : 'Travaillé', x.hours, x.rate, inc(x), x.notes], o => [o.date, wd(o.date), `${OFFLBL[o.type]} — non compté`, '', '', '', '']);
  const dRows = [['Date', 'Jour', 'Statut', 'Heures', 'Taux', 'Revenu', 'Notes'], ...lines.map(x => x.r)], file = `bilan-annuel-${sl()}-${Y}.xlsx`;
  if (await xlsLogo([{ name: 'Synthèse ' + Y, title: `Bilan annuel — ${Y}`, rows: sRows, cols: [14, 12, 12, 14, 14, 14, 14], num: [3], total: 13 },
    { name: 'Détails', title: `Détail des jours — ${Y}`, rows: dRows, cols: [14, 12, 22, 12, 12, 14, 30], num: [3, 4, 5], grey: new Set(lines.map((x, i) => x.off ? i + 1 : -1)), hors: new Set(lines.map((x, i) => x.hors ? i + 1 : -1)) }], file)) return;
  const ws = XLSX.utils.aoa_to_sheet(sRows), det = XLSX.utils.aoa_to_sheet(dRows);
  ws['!cols'] = [14, 12, 12, 14, 14, 14, 14].map(w => ({ wch: w })); det['!cols'] = [14, 12, 22, 12, 12, 14, 30].map(w => ({ wch: w }));
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Synthèse ' + Y); XLSX.utils.book_append_sheet(wb, det, 'Détails'); xlsSave(wb, file);
}
// Bilan général pour les PDF : ce qui est gagné, déjà encaissé, reste à encaisser, mois payés / non payés
const frDate = d => d.split('-').reverse().join('/');
const money = n => (n ? fmtP(n) : '0,00') + ' DH';
const payInfo = (y, m) => { const p = db.pay[payKey(y, m)]; return p && p.paid ? p : null; };
function paySummary(y) {
  const t = monthTotals(y), act = MOIS.map((_, m) => m).filter(m => t[m].i > 0 || payInfo(y, m));
  const paid = act.filter(m => payInfo(y, m)), unpaid = act.filter(m => !payInfo(y, m));
  return { paid, unpaid, enc: MOIS.reduce((a, _, m) => a + paidOf(y, m), 0), due: due(y) };
}
const listMois = l => l.length ? l.map(m => MOIS[m]).join(', ') : 'Aucun';
function pdfDoc(title, period, head, body, summary, grey, extra, hors) {
  const { jsPDF } = window.jspdf, p = new jsPDF(), navy = () => p.setTextColor(30, 42, 82), sc = sch();
  let tx = 14;
  if (sc.logo) { // logo de l'école, ratio conservé (18 mm de haut, 40 mm de large au maximum)
    try { const ar = sc.logoAR || 1; let hh = 18, ww = hh * ar; if (ww > 40) { ww = 40; hh = 40 / ar; } p.addImage(sc.logo, /^data:image\/jpeg/.test(sc.logo) ? 'JPEG' : 'PNG', 14, 8 + (18 - hh) / 2, ww, hh); tx = 14 + ww + 5; } catch (e) { console.warn(e); }
  }
  p.setFontSize(16); navy(); p.text(sc.name, tx, 18);
  p.setFontSize(12); navy(); p.text(`${title} — ${period}`, tx, 27);
  let y = 34;
  if (summary && summary.length) {
    p.setFontSize(11); navy(); p.text('Bilan général', 14, y + 2);
    p.autoTable({ startY: y + 5, body: summary, theme: 'grid', styles: { fontSize: 10 }, columnStyles: { 0: { fontStyle: 'bold', cellWidth: 70, fillColor: [241, 245, 251] } } });
    y = p.lastAutoTable.finalY + 9;
    p.setFontSize(11); navy(); p.text('Détail', 14, y); y += 3;
  }
  p.autoTable({
    startY: y, head: [head], body, headStyles: { fillColor: [30, 42, 82] }, alternateRowStyles: { fillColor: [241, 245, 251] },
    didParseCell: d => {
      if (d.section !== 'body') return;
      // jours non comptés (férié / vacances / absence) : gris italique
      if (grey && grey.has(d.row.index)) {
        d.cell.styles.textColor = [130, 138, 160];
        d.cell.styles.fontStyle = 'italic';
      }
      // jours travaillés hors emploi du temps : fond orange clair + texte orange foncé + gras
      if (hors && hors.has(d.row.index)) {
        d.cell.styles.fillColor = [255, 236, 205];   // fond orange très clair
        d.cell.styles.textColor = [160, 90, 0];      // texte orange foncé
        d.cell.styles.fontStyle = 'bold';
      }
    }
  });
  if (extra && extra.body.length) {
    let y2 = p.lastAutoTable.finalY + 9; if (y2 > 262) { p.addPage(); y2 = 20; }
    p.setFontSize(11); navy(); p.text(extra.title, 14, y2);
    p.autoTable({ startY: y2 + 3, head: [extra.head], body: extra.body, headStyles: { fillColor: [130, 138, 160] } });
  }
  return { save: name => saveBlob(p.output('blob'), name) };
}
function pdfMonth() {
  const t = sum(byMonth(Y, M)), ps = paySummary(Y), pi = payInfo(Y, M), pre = `${Y}-${pad(M + 1)}`, st = offStat(offsIn(pre));

  // jours travaillés du mois, triés par date
  const worked = mine().filter(x => x.date.startsWith(pre)).sort((a, b) => a.date.localeCompare(b.date));
  // jours off (férié / vacances / absence) du mois, triés par date
  const offs = offsIn(pre).filter(inPlan);   // Détail : seulement les jours non comptés prévus à l'emploi du temps

  // fusion chronologique des deux listes
  const merged = [
    ...worked.map(s => ({ d: s.date, s })),
    ...offs.map(o => ({ d: o.date, o }))
  ].sort((a, b) => a.d.localeCompare(b.d));

  const body = [], grey = new Set(), hors = new Set();

  merged.forEach((x, i) => {
    if (x.o) {
      // jour non compté : gris / italique
      body.push([x.o.date, wd(x.o.date), OFFLBL[x.o.type], '-', 'Non compté']);
      grey.add(i);
    } else {
      const s = x.s;
      body.push([s.date, wd(s.date), fmtH(s.hours), fmtP(s.rate), fmtP(inc(s))]);
      if (horsPlan(s)) hors.add(i);                    // hors emploi du temps : jour non prévu ou heures différentes (rien si l'emploi du temps n'est pas défini)
    }
  });

  body.push(['Total', '', fmtH(t.h), '', fmtP(t.i)]);

  const oublies = gapDays(db.current, pre + '-01', minDate(pre + '-' + pad(dim(Y, M)), addDays(isoToday(), -1)));
  pdfDoc('Rapport mensuel', `${MOIS[M]} ${Y}`, ['Date', 'Jour', 'Heures', 'Taux', 'Revenu (DH)'],
    body,
    [
      ['Heures travaillées', t.h ? fmtH(t.h) + ' h' : '-'],
      ...offSummary(st).map(([a, b]) => [a, String(b)]),
      ['Jours hors emploi du temps', !hasPlan() ? 'Emploi du temps non défini' : hors.size ? hors.size + ' jour(s) (fond orange)' : 'Aucun'],
      ...(hasPlan() ? [['Jours prévus non saisis', oublies.length ? oublies.length + ' jour(s) : ' + oublies.slice(0, 6).map(d => frDate(d.date).slice(0, 5)).join(', ') + (oublies.length > 6 ? '...' : '') : 'Aucun']] : []),
      ['Revenu du mois', money(t.i)],
      [`Paiement de ${MOIS[M]}`, pi ? `Payé le ${frDate(pi.date)} — ${money(pi.amount)}` : t.i ? 'Non payé' : '-'],
      ['Reste à encaisser (ce mois)', money(Math.max(0, t.i - paidOf(Y, M)))]

    ],
    grey,      // jours non comptés (gris)
    null,      // pas de tableau extra
    hors       // jours hors emploi du temps (orange)
  ).save(`rapport-${sl()}-${MOIS[M]}-${Y}.pdf`);
}
function pdfYear() {
  const t = monthTotals(Y), tot = sum(mine().filter(x => yearOf(x) === Y)), ps = paySummary(Y), stY = offStat(offsIn(String(Y)));
  pdfDoc('Bilan annuel', String(Y), ['Mois', 'Jours', 'Heures', 'Revenu (DH)', 'Paiement', 'Non comptés'],
    [...t.map((x, i) => { const pi = payInfo(Y, i); return [MOIS[i], x.d || '-', fmtH(x.h), fmtP(x.i), pi ? `Payé le ${frDate(pi.date)}` : x.i ? 'Non payé' : '-', offCell(`${Y}-${pad(i + 1)}`)]; }),
      ['Total', tot.d || '-', fmtH(tot.h), fmtP(tot.i), `Reste : ${money(ps.due)}`, offCell(String(Y))]], [
      ['Revenu annuel', money(tot.i)],
      ['Heures travaillées', tot.h ? fmtH(tot.h) + ' h' : '-'],
      ['Jours travaillés', String(tot.d || '-')],
      ...offSummary(stY).map(([a, b]) => [a, String(b)]),
      ...(hasPlan() ? [['Jours hors emploi du temps', String(mine().filter(x => yearOf(x) === Y && horsPlan(x)).length)], ['Jours prévus non saisis', String(gapDays(db.current, Y + '-01-01', minDate(Y + '-12-31', addDays(isoToday(), -1))).length)]] : []),
      ['Déjà encaissé', money(ps.enc)],
      ['Reste à encaisser', money(ps.due)],
      ['Mois payés', listMois(ps.paid)],
      ['Mois non payés', listMois(ps.unpaid)]], null,
    { title: 'Jours non comptés (fériés, vacances, absences)', head: ['Type', 'Période', 'Jours'],
      body: offPeriods().map(x => [OFFLBL[x.type], x.from === x.to ? frDate(x.from) : `${frDate(x.from)} au ${frDate(x.to)}`, String(x.n)]) }).save(`bilan-annuel-${sl()}-${Y}.pdf`);
}

/* ---------- Thème clair / sombre ---------- */
const THK = 'suiviTheme';
let dark = (localStorage.getItem(THK) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
function applyTheme() {
  document.documentElement.dataset.bsTheme = dark ? 'dark' : 'light';
  $('meta[name=theme-color]').content = dark ? '#0b1020' : '#1E2A52';
  $('#themeBtn').innerHTML = dark ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>';
}
$('#themeBtn').onclick = () => { dark = !dark; localStorage.setItem(THK, dark ? 'dark' : 'light'); applyTheme(); render(); };
applyTheme();

/* ---------- Démarrage ---------- */
initMeta(); // état de départ de la synchro (avant toute modification)
render();
document.addEventListener('focusout', () => { if (pendingRender) setTimeout(() => { if (pendingRender && !typing()) { pendingRender = false; render(); } }, 300); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) { autoSync(); rtConnect(); checkReminder(); } }); // retour dans l'app
window.addEventListener('online', () => { lastTry = 0; autoSync(); rtConnect(); });                          // retour d'internet
setInterval(() => { if (!document.hidden) autoSync(); }, 60000);                               // synchro : vérification toutes les minutes
setInterval(checkReminder, 300000);                                                            // rappel des jours oubliés : vérification toutes les 5 minutes
if (syncOn()) { lastTry = Date.now(); syncNow(true); }
rtConnect();
checkReminder();

/* ---------- PWA : enregistrement du service worker ---------- */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const had = !!navigator.serviceWorker.controller; // recharge une seule fois quand une nouvelle version prend la main
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !window.__reloaded) { window.__reloaded = true; location.reload(); } });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(e => console.warn('SW non enregistré', e)));
}
