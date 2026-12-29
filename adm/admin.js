import { supabase } from './supabase.js';

const $ = (selector) => document.querySelector(selector);
const loginView = $('#loginView');
const appView = $('#appView');
const loginForm = $('#loginForm');
const loginMessage = $('#loginMessage');
const submitButton = $('#submitButton');
const buttonLabel = $('.button-label');
const passwordInput = $('#password');
let currentProfile = null;
let currentUser = null;
let selectedPhoto = null;
let currentPhotoUrl = null;
let passwordChangeRequired = false;
let editingPatientId = null;
let selectedPatientPhoto = null;
let patientSearchTimer = null;
let editingAppointmentId = null;
let editingRecordId = null;
let selectedPatientForAppointment = null;
let selectedAppointmentForRecord = null;
let appointmentCache = [];

let patientCache = [];

function hasSocialIdentity(user) {
  const providers = user?.app_metadata?.providers || [];
  const identities = user?.identities?.map(identity => identity.provider) || [];
  return [...providers, ...identities].some(provider => ['google'].includes(provider));
}
function authErrorMessage(error, fallback = 'Não foi possível concluir a operação. Tente novamente.') {
  const code = error?.code || error?.name || '';
  const messages = {
    invalid_credentials: 'E-mail ou senha inválidos.',
    email_not_confirmed: 'Confirme seu e-mail antes de entrar.',
    user_banned: 'Esta conta está temporariamente bloqueada. Entre em contato com o administrador.',
    provider_disabled: 'Este método de acesso ainda não está habilitado. Entre em contato com o administrador.',
    oauth_provider_not_supported: 'Este método de acesso não está disponível.',
    same_password: 'A senha informada já é a senha atual. O Supabase não permite atualizar para a mesma senha.',
    weak_password: 'A senha não atende aos requisitos mínimos de segurança.',
    over_request_rate_limit: 'Muitas tentativas foram realizadas. Aguarde alguns minutos e tente novamente.',
    over_email_send_rate_limit: 'Muitas solicitações foram realizadas. Aguarde antes de tentar novamente.',
    identity_already_exists: 'Esta conta social já está vinculada a outro usuário.',
    '23503': 'Não é possível excluir este registro porque existem informações vinculadas a ele.',
    '23505': 'Já existe um cadastro com essas informações.',
    '42501': 'Seu perfil não possui permissão para realizar esta operação.',
    PGRST116: 'O registro solicitado não foi encontrado.',
    manual_linking_disabled: 'O vínculo manual de contas não está habilitado.'
  };
  if (code && messages[code]) return messages[code];
  if (error?.status === 429) return 'Muitas tentativas foram realizadas. Aguarde alguns minutos e tente novamente.';
  return fallback;
}
async function startSocialLogin(provider, button) {
  const googleButton = $('#googleLoginButton');
  googleButton.disabled = true;
  const original = button.innerHTML;
  button.textContent = 'Redirecionando...';
  try {
    const redirectTo = `${window.location.origin}${window.location.pathname}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo, queryParams: provider === 'google' ? { prompt: 'select_account' } : undefined }
    });
    if (error) throw error;
  } catch (error) {
    console.error(`Falha no acesso ${provider}:`, error);
    showLoginMessage(authErrorMessage(error, 'Não foi possível iniciar o acesso social. Verifique a configuração do provedor.'), 'error');
    googleButton.disabled = false;
    button.innerHTML = original;
  }
}

function showLoginMessage(text, type = '') {
  loginMessage.textContent = text;
  loginMessage.className = `message ${type}`.trim();
}
function setLoading(value) {
  submitButton.disabled = value;
  buttonLabel.textContent = value ? 'Verificando...' : 'Entrar';
}
function showFormMessage(selector, text, type = '') {
  const element = $(selector);
  element.textContent = text;
  element.className = `form-message ${type}`.trim();
}
async function validateAdministrator(user) {
  const { data: profile, error } = await supabase
    .from('profiles').select('user_id, nome, telefone, foto_path, role, ativo, must_change_password, social_profile_synced_at')
    .eq('user_id', user.id).maybeSingle();
  if (error) {
    console.error('Erro ao consultar perfil:', error);
    throw new Error('Não foi possível validar as permissões da conta. Verifique a conexão e tente novamente.');
  }
  if (!profile || profile.role !== 'administrador' || profile.ativo !== true) {
    await supabase.auth.signOut();
    throw new Error('Esta conta não possui autorização para acessar o painel.');
  }
  if (hasSocialIdentity(user) && !profile.social_profile_synced_at) {
    const metadata = user.user_metadata || {};
    const providerName = metadata.full_name || metadata.name ||
      [metadata.given_name, metadata.family_name].filter(Boolean).join(' ') || '';
    const { data: syncedProfile, error: syncError } = await supabase.from('profiles')
      .update({
        nome: providerName.trim() || profile.nome,
        social_profile_synced_at: new Date().toISOString()
      })
      .eq('user_id', user.id)
      .select('user_id, nome, telefone, foto_path, role, ativo, must_change_password, social_profile_synced_at')
      .single();
    if (syncError) {
      console.warn('Não foi possível sincronizar os dados sociais do perfil:', syncError);
    } else {
      Object.assign(profile, syncedProfile);
    }
  }
  return profile;
}
function initials(name) {
  return (name || 'A').trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'A';
}
async function refreshAvatar() {
  const image = $('#userAvatar');
  const fallback = $('#userAvatarFallback');
  const accountImage = $('#accountPhotoPreview');
  const accountFallback = $('#accountPhotoFallback');
  const initial = initials(currentProfile?.nome);
  fallback.textContent = initial;
  accountFallback.textContent = initial;
  image.hidden = true;
  fallback.hidden = false;
  accountImage.hidden = true;
  accountFallback.hidden = false;
  if (!currentProfile?.foto_path) return;
  const { data, error } = await supabase.storage.from('profiles-fotos')
    .createSignedUrl(currentProfile.foto_path, 3600);
  if (error || !data?.signedUrl) {
    console.warn('Não foi possível carregar a foto do perfil:', error);
    return;
  }
  currentPhotoUrl = data.signedUrl;
  image.src = data.signedUrl;
  image.hidden = false;
  fallback.hidden = true;
  accountImage.src = data.signedUrl;
  accountImage.hidden = false;
  accountFallback.hidden = true;
}
function openDashboard(profile, user) {
  currentProfile = profile;
  currentUser = user;
  passwordChangeRequired = profile.must_change_password !== false;
  loginView.hidden = true;
  appView.hidden = false;
  $('#userName').textContent = profile.nome || 'Administrador';
  $('#welcomeUserName').textContent = profile.nome || 'Administrador';
  $('#todayLabel').textContent = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric'
  }).format(new Date());
  if (passwordChangeRequired) {
    openPasswordModal(true);
    return;
  }
  refreshAvatar();
  loadOverview();
}
function openLogin(message = '') {
  appView.hidden = true;
  loginView.hidden = false;
  $('#userDropdown').hidden = true;
  if (message) showLoginMessage(message, 'error');
}
function localDayBounds(date = new Date()) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const end = new Date(start); end.setDate(end.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}
function weekBounds(date = new Date()) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const weekday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - weekday);
  const end = localDayBounds(date).end;
  return { start: start.toISOString(), end };
}
async function getOverviewCounts(start, end) {
  const patientQuery = supabase.from('pacientes').select('id', { count: 'exact', head: true })
    .gte('created_at', start).lt('created_at', end);
  const scheduledQuery = supabase.from('atendimentos').select('id', { count: 'exact', head: true })
    .gte('created_at', start).lt('created_at', end).eq('status', 'agendado');
  const completedQuery = supabase.from('atendimentos').select('id', { count: 'exact', head: true })
    .gte('created_at', start).lt('created_at', end).eq('status', 'realizado');
  const results = await Promise.all([patientQuery, scheduledQuery, completedQuery]);
  const failed = results.find(result => result.error);
  if (failed) throw failed.error;
  return results.map(result => result.count ?? 0);
}
function renderOverviewGroup(prefix, counts) {
  $(`#${prefix}Patients`).textContent = counts[0];
  $(`#${prefix}Scheduled`).textContent = counts[1];
  $(`#${prefix}Completed`).textContent = counts[2];
}
async function loadOverview() {
  $('#dataMessage').textContent = 'Atualizando indicadores...';
  try {
    const today = localDayBounds();
    const week = weekBounds();
    const [todayCounts, weekCounts] = await Promise.all([
      getOverviewCounts(today.start, today.end),
      getOverviewCounts(week.start, week.end)
    ]);
    renderOverviewGroup('today', todayCounts);
    renderOverviewGroup('week', weekCounts);
    $('#dataMessage').textContent = 'Indicadores calculados pela data de cadastro dos registros.';
  } catch (error) {
    console.error('Erro ao carregar indicadores:', error);
    $('#dataMessage').textContent = `Não foi possível carregar os indicadores. Verifique as permissões das tabelas.`;
  }
}
async function loadCustomOverview() {
  const from = $('#overviewDateFrom').value;
  const to = $('#overviewDateTo').value;
  if (!from || !to) {
    $('#customOverviewMessage').textContent = 'Informe a data inicial e a data final.';
    return;
  }
  if (from > to) {
    $('#customOverviewMessage').textContent = 'A data inicial não pode ser posterior à data final.';
    return;
  }
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`); end.setDate(end.getDate() + 1);
  $('#customOverviewMessage').textContent = 'Consultando período...';
  try {
    const counts = await getOverviewCounts(start.toISOString(), end.toISOString());
    renderOverviewGroup('custom', counts);
    $('#customOverviewMessage').textContent = `Resultados de ${new Intl.DateTimeFormat('pt-BR').format(start)} até ${new Intl.DateTimeFormat('pt-BR').format(new Date(`${to}T00:00:00`))}.`;
  } catch (error) {
    console.error('Erro ao consultar período:', error);
    $('#customOverviewMessage').textContent = `Não foi possível consultar o período. Verifique as permissões e tente novamente.`;
  }
}

const pages = {
  overview: { title: 'Visão geral', description: 'Acompanhe os principais dados do instituto.' },
  patients: { title: 'Pacientes', description: 'Cadastro e consulta de pacientes.', symbol: '♙' },
  appointments: { title: 'Atendimentos', description: 'Organização dos atendimentos do instituto.', symbol: '▦' },
  records: { title: 'Prontuários', description: 'Registros e histórico dos pacientes.', symbol: '▤' },
  audit: { title: 'Auditoria', description: 'Histórico de ações realizadas no sistema.', symbol: '◷' }
};
function navigate(page) {
  const item = pages[page] || pages.overview;
  document.querySelectorAll('.nav-item[data-page]').forEach(button => {
    button.classList.toggle('active', button.dataset.page === page);
  });
  $('#breadcrumbTitle').textContent = item.title;
  $('#pageTitle').textContent = item.title;
  $('#pageDescription').textContent = item.description;
  $('#overviewPage').hidden = page !== 'overview';
  $('#patientsPage').hidden = page !== 'patients';
  $('#appointmentsPage').hidden = page !== 'appointments';
  $('#recordsPage').hidden = page !== 'records';
  $('#placeholderPage').hidden = !['audit'].includes(page);
  if (page === 'patients') loadPatients();
  if (page === 'appointments') loadAppointments();
  if (page === 'records') loadRecords();
  if (page === 'audit') {
    $('#placeholderTitle').textContent = item.title;
    $('#placeholderText').textContent = 'Registros de auditoria do sistema.';
    $('#placeholderSymbol').textContent = item.symbol;
  }
  document.body.classList.remove('mobile-menu-open');
}
function openModal(id) {
  $(id).hidden = false;
  $('#userDropdown').hidden = true;
  $('#userMenuButton').setAttribute('aria-expanded', 'false');
}
function closeModal(id) {
  if (id === '#passwordModal' && passwordChangeRequired) return;
  $(id).hidden = true;
}
function passwordRules(value) {
  return {
    length: value.length >= 8,
    upper: /[A-Z]/.test(value),
    lower: /[a-z]/.test(value),
    number: /[0-9]/.test(value),
    special: /[\p{P}\p{S}]/u.test(value)
  };
}
function updatePasswordValidation() {
  const password = $('#newPassword').value;
  const confirmation = $('#confirmPassword').value;
  const rules = passwordRules(password);
  Object.entries(rules).forEach(([key, valid]) => {
    const item = $(`[data-password-rule="${key}"]`);
    if (item) {
      item.classList.toggle('valid', valid);
      item.querySelector('.rule-status').textContent = valid ? '✓' : '○';
    }
  });
  const matches = password.length > 0 && password === confirmation;
  $('#passwordMatch').textContent = confirmation.length === 0 ? 'Confirme a nova senha.' :
    (matches ? '✓ As senhas coincidem.' : '○ As senhas ainda não coincidem.');
  $('#passwordMatch').classList.toggle('valid', matches);
  const allValid = Object.values(rules).every(Boolean) && matches;
  $('#savePasswordButton').disabled = !allValid;
  return allValid;
}
function openPasswordModal(required = false) {
  passwordChangeRequired = required;
  $('#passwordForm').reset();
  showFormMessage('#passwordMessage', '');
  $('#passwordTitle').textContent = required ? 'Defina sua nova senha' : 'Alterar senha';
  $('#passwordModalIntro').textContent = required
    ? 'Por segurança, você precisa cadastrar uma nova senha antes de acessar o painel.'
    : 'Escolha uma nova senha para sua conta.';
  $('#passwordModalClose').hidden = required;
  $('#passwordCancelButton').hidden = required;
  $('#keepCurrentPasswordButton').hidden = !required || hasSocialIdentity(currentUser);
  $('#passwordModal').classList.toggle('password-required', required);
  updatePasswordValidation();
  openModal('#passwordModal');
}
function openAccountModal() {
  const parts = (currentProfile?.nome || '').trim().split(/\s+/).filter(Boolean);
  $('#accountFirstName').value = parts.shift() || '';
  $('#accountLastName').value = parts.join(' ');
  $('#accountPhone').value = currentProfile?.telefone || '';
  $('#accountEmail').value = currentUser?.email || '';
  $('#profilePhoto').value = '';
  selectedPhoto = null;
  showFormMessage('#accountMessage', '');
  refreshAvatar();
  openModal('#accountModal');
}
function validateImage(file) {
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) throw new Error('Escolha uma imagem JPG, PNG ou WEBP.');
  if (file.size > 5 * 1024 * 1024) throw new Error('A foto deve ter no máximo 5 MB.');
}
function digits(value) { return (value || '').replace(/\D/g, ''); }
function formatCpf(value) {
  const d = digits(value).slice(0, 11);
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
}
function validCpf(value) {
  const cpf = digits(value);
  if (!cpf) return true; // CPF é opcional.
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(cpf[i]) * (10 - i);
  let digit = (sum * 10) % 11; if (digit === 10) digit = 0;
  if (digit !== Number(cpf[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(cpf[i]) * (11 - i);
  digit = (sum * 10) % 11; if (digit === 10) digit = 0;
  return digit === Number(cpf[10]);
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function patientFormReset() {
  $('#patientForm').reset();
  $('#patientPhoto').value = '';
  $('#patientPhotoPreview').hidden = true;
  $('#patientPhotoFallback').hidden = false;
  $('#patientPhotoFallback').textContent = 'P';
  selectedPatientPhoto = null;
  editingPatientId = null;
  $('#patientHistory').hidden = true;
  $('#patientModalTitle').textContent = 'Novo paciente';
  $('#savePatientButton').textContent = 'Salvar paciente';
  showFormMessage('#patientFormMessage', '');
}
function openNewPatient() {
  patientFormReset();
  openModal('#patientModal');
}
function searchDateKey(value) {
  const term = (value || '').trim();
  let match = term.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  match = term.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) return term;
  return null;
}
function dateMatches(value, term) {
  if (!value || !term) return false;
  const key = searchDateKey(term);
  const iso = String(value).slice(0, 10);
  if (key) return iso === key;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const localized = new Intl.DateTimeFormat('pt-BR').format(date);
  return localized.toLowerCase().includes(term.toLowerCase()) || iso.includes(term);
}
function patientMatchesSearch(patient, term) {
  if (!term) return true;
  const normalized = term.toLowerCase();
  const cpf = digits(term);
  return [patient.nome, patient.cpf, patient.telefone, patient.email, patient.sexo]
    .some(value => String(value || '').toLowerCase().includes(normalized)) ||
    (cpf && digits(patient.cpf || '').includes(cpf)) ||
    dateMatches(patient.data_nascimento, term);
}
function dateTimeMatches(value, term) {
  if (!value || !term) return false;
  const iso = String(value).slice(0, 10);
  const key = searchDateKey(term);
  if (key) return iso === key;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const dateText = new Intl.DateTimeFormat('pt-BR').format(date);
  const dateTimeText = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
  return iso.includes(term) || dateText.includes(term) || dateTimeText.toLowerCase().includes(term.toLowerCase());
}
async function fetchAllRows(query) {
  const all = [];
  let offset = 0;
  const batchSize = 1000;
  while (true) {
    const { data, error } = await query.range(offset, offset + batchSize - 1);
    if (error) return { data: null, error };
    all.push(...(data || []));
    if (!data || data.length < batchSize) break;
    offset += batchSize;
  }
  return { data: all, error: null };
}
async function loadPatients() {
  const rows = $('#patientsRows');
  rows.innerHTML = '<tr><td colspan="5" class="table-empty">Carregando pacientes...</td></tr>';
  $('#patientsMessage').textContent = '';
  const search = $('#patientSearch').value.trim();
  let query = supabase.from('pacientes')
    .select('id,nome,cpf,sexo,data_nascimento,telefone,email,foto_path,created_at')
    .order('created_at', { ascending: false });
  const result = search ? await fetchAllRows(query) : await query.limit(10);
  const { data, error } = result;
  if (error) {
    console.error('Erro ao consultar pacientes:', error);
    rows.innerHTML = '<tr><td colspan="5" class="table-empty">Não foi possível carregar os pacientes. Verifique as permissões do Supabase.</td></tr>';
    $('#patientsMessage').textContent = authErrorMessage(error, 'Não foi possível carregar os pacientes.');
    return;
  }
  const filtered = (data || []).filter(patient => patientMatchesSearch(patient, search));
  if (!filtered.length) {
    rows.innerHTML = `<tr><td colspan="5" class="table-empty">${search ? 'Nenhum paciente encontrado para essa busca.' : 'Nenhum paciente cadastrado.'}</td></tr>`;
  } else {
    rows.innerHTML = filtered.map(patient => `<tr>
      <td><strong>${escapeHtml(patient.nome)}</strong></td>
      <td>${patient.cpf ? escapeHtml(formatCpf(patient.cpf)) : '—'}</td>
      <td>${escapeHtml(patient.telefone || '—')}</td>
      <td>${patient.data_nascimento ? new Intl.DateTimeFormat('pt-BR',{timeZone:'UTC'}).format(new Date(`${patient.data_nascimento}T00:00:00Z`)) : '—'}</td>
      <td><div class="table-actions"><button class="table-action" type="button" data-edit-patient="${patient.id}">Editar</button><button class="table-action danger" type="button" data-delete-patient="${patient.id}" data-patient-name="${escapeHtml(patient.nome)}">Excluir</button></div></td>
    </tr>`).join('');
  }
}

async function editPatient(id) {
  patientFormReset();
  const { data, error } = await supabase.from('pacientes').select('*').eq('id', id).single();
  if (error) return showPatientMessage(`Não foi possível abrir o cadastro. Tente novamente.`, 'error');
  editingPatientId = id;
  $('#patientModalTitle').textContent = 'Editar paciente';
  $('#savePatientButton').textContent = 'Salvar alterações';
  $('#patientName').value = data.nome || '';
  $('#patientCpf').value = data.cpf ? formatCpf(data.cpf) : '';
  $('#patientSex').value = data.sexo || '';
  $('#patientBirth').value = data.data_nascimento || '';
  $('#patientPhone').value = data.telefone || '';
  $('#patientEmail').value = data.email || '';
  $('#patientNotes').value = data.observacoes || '';
  $('#patientAnamnesis').value = data.anamnese || '';
  $('#patientHistory').hidden = false;
  loadPatientHistory(id);
  if (data.foto_path) {
    const { data: signed } = await supabase.storage.from('pacientes-fotos').createSignedUrl(data.foto_path, 3600);
    if (signed?.signedUrl) {
      $('#patientPhotoPreview').src = signed.signedUrl;
      $('#patientPhotoPreview').hidden = false;
      $('#patientPhotoFallback').hidden = true;
    }
  }
  openModal('#patientModal');
}
function showPatientMessage(text, type='') {
  showFormMessage('#patientFormMessage', text, type);
}
async function savePatient(event) {
  event.preventDefault();
  const name = $('#patientName').value.trim();
  const cpf = digits($('#patientCpf').value);
  if (!name) return showPatientMessage('Informe o nome completo.', 'error');
  if (cpf && !validCpf(cpf)) return showPatientMessage('O CPF informado não é válido. Corrija ou deixe o campo em branco.', 'error');
  const payload = {
    nome: name, cpf: cpf || null, sexo: $('#patientSex').value || null,
    data_nascimento: $('#patientBirth').value || null,
    telefone: $('#patientPhone').value.trim() || null,
    email: $('#patientEmail').value.trim() || null,
    observacoes: $('#patientNotes').value.trim() || null,
    anamnese: $('#patientAnamnesis').value.trim() || null,
    updated_at: new Date().toISOString()
  };
  const wasEditing = Boolean(editingPatientId);
  const button = $('#savePatientButton');
  button.disabled = true; button.textContent = 'Salvando...';
  try {
    let patientId = editingPatientId;
    if (editingPatientId) {
      const { error } = await supabase.from('pacientes').update(payload).eq('id', editingPatientId);
      if (error) throw error;
    } else {
      const { data, error } = await supabase.from('pacientes').insert({...payload, created_by: currentUser.id}).select('id').single();
      if (error) throw error;
      patientId = data.id;
    }
    if (selectedPatientPhoto) {
      const ext = selectedPatientPhoto.type === 'image/png' ? 'png' : selectedPatientPhoto.type === 'image/webp' ? 'webp' : 'jpg';
      const path = `${patientId}/foto.${ext}`;
      const { error: uploadError } = await supabase.storage.from('pacientes-fotos').upload(path, selectedPatientPhoto, {upsert:true,contentType:selectedPatientPhoto.type,cacheControl:'3600'});
      if (uploadError) throw uploadError;
      const { error: updatePhotoError } = await supabase.from('pacientes').update({foto_path:path,updated_at:new Date().toISOString()}).eq('id',patientId);
      if (updatePhotoError) throw updatePhotoError;
    }
    closeModal('#patientModal');
    patientFormReset();
    await loadPatients();
    loadOverview();
    $('#patientsMessage').textContent = wasEditing ? 'Paciente atualizado.' : 'Paciente cadastrado.';
  } catch (error) {
    console.error('Erro ao salvar paciente:', error);
    const message = error.code === '23505' ? 'Já existe um paciente cadastrado com esse CPF.' : authErrorMessage(error, 'Não foi possível salvar o paciente.');
    showPatientMessage(message, 'error');
  } finally {
    button.disabled = false; button.textContent = editingPatientId ? 'Salvar alterações' : 'Salvar paciente';
  }
}
async function deletePatient(id, name) {
  if (!confirm(`Deseja realmente excluir o cadastro de ${name}?`)) return;
  const { error } = await supabase.from('pacientes').delete().eq('id', id);
  if (error) {
    const linked = error.code === '23503' || /foreign key|violates/i.test(error.message || '');
    $('#patientsMessage').textContent = linked
      ? 'Não é possível excluir este paciente, pois existem atendimentos vinculados. Exclua primeiro todos os atendimentos relacionados.'
      : authErrorMessage(error, 'Não foi possível excluir o paciente.');
    return;
  }
  $('#patientsMessage').textContent = 'Paciente excluído.';
  await loadPatients(); loadOverview();
}

function localDateTime(value = new Date()) {
  const d = new Date(value);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function displayDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('pt-BR', {dateStyle:'short', timeStyle:'short'}).format(new Date(value));
}
function calculateAge(birth, at = new Date()) {
  if (!birth) return 'Não informada';
  const b = new Date(`${birth}T00:00:00`);
  const d = new Date(at);
  let age = d.getFullYear() - b.getFullYear();
  if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) age--;
  return age >= 0 ? `${age} anos` : 'Data inválida';
}
async function fetchPatientsForSelect() {
  const {data,error}=await supabase.from('pacientes').select('id,nome,data_nascimento').order('nome');
  if(error) throw error;
  patientCache=data||[];
  return patientCache;
}
async function loadPatientHistory(patientId) {
  const host=$('#patientHistoryRows');
  host.innerHTML='<p class="table-empty">Carregando histórico...</p>';
  const {data,error}=await supabase.from('atendimentos').select('id,tipo,status,data_hora').eq('paciente_id',patientId).order('data_hora',{ascending:false});
  if(error){host.textContent=`Não foi possível carregar o histórico do paciente.`;return;}
  if(!data?.length){host.innerHTML='<p class="table-empty">Nenhum atendimento cadastrado.</p>';return;}
  host.innerHTML=data.map(a=>`<button type="button" class="history-item" data-open-appointment="${a.id}"><strong>${escapeHtml(a.tipo)}</strong><span>${displayDate(a.data_hora)} · ${escapeHtml(a.status)}</span></button>`).join('');
}
async function loadAppointments() {
  const rows = $('#appointmentsRows');
  rows.innerHTML = '<tr><td colspan="5" class="table-empty">Carregando...</td></tr>';
  $('#appointmentsMessage').textContent = '';
  $('#appointmentsMessage').classList.remove('error');
  const term = $('#appointmentSearch').value.trim();
  let query = supabase.from('atendimentos')
    .select('id,paciente_id,tipo,status,data_hora,created_at,pacientes(nome,cpf,telefone,email,sexo,data_nascimento)')
    .order('created_at', { ascending: false });
  const result = term ? await fetchAllRows(query) : await query.limit(10);
  const { data, error } = result;
  if (error) { rows.innerHTML = '<tr><td colspan="5" class="table-empty">Não foi possível carregar os atendimentos. Verifique as permissões.</td></tr>'; return; }
  appointmentCache = data || [];
  const filtered = appointmentCache.filter(a => {
    const patient = a.pacientes || {};
    return !term || patientMatchesSearch(patient, term) ||
      [a.tipo, a.status].some(value => String(value || '').toLowerCase().includes(term.toLowerCase())) ||
      dateTimeMatches(a.data_hora, term) || dateTimeMatches(a.created_at, term);
  });
  rows.innerHTML = filtered.length ? filtered.map(a => `<tr><td><strong>${escapeHtml(a.pacientes?.nome || 'Paciente')}</strong></td><td>${displayDate(a.data_hora)}</td><td>${escapeHtml(a.tipo)}</td><td>${escapeHtml(a.status)}</td><td><div class="table-actions"><button class="table-action" data-edit-appointment="${a.id}" type="button">Abrir</button><button class="table-action danger" data-delete-appointment="${a.id}" type="button">Excluir</button></div></td></tr>`).join('') : '<tr><td colspan="5" class="table-empty">Nenhum atendimento encontrado.</td></tr>';
  $('#appointmentsMessage').textContent = term ? `${filtered.length} resultado(s) para a busca.` : 'Exibindo os 10 atendimentos cadastrados mais recentemente.';
}
async function loadRecords() {
  const rows = $('#recordsRows');
  rows.innerHTML = '<tr><td colspan="5" class="table-empty">Carregando...</td></tr>';
  $('#recordsMessage').textContent = '';
  const term = $('#recordSearch').value.trim();
  let query = supabase.from('prontuarios')
    .select('id,paciente_id,atendimento_id,data_registro,created_at,queixa,pacientes(nome,cpf,telefone,email,sexo,data_nascimento),atendimentos(tipo)')
    .order('created_at', { ascending: false });
  const result = term ? await fetchAllRows(query) : await query.limit(10);
  const { data, error } = result;
  if (error) { rows.innerHTML = '<tr><td colspan="5" class="table-empty">Não foi possível carregar os prontuários. Verifique a migração SQL.</td></tr>'; return; }
  const filtered = (data || []).filter(record => {
    const patient = record.pacientes || {};
    return !term || patientMatchesSearch(patient, term) ||
      String(record.queixa || '').toLowerCase().includes(term.toLowerCase()) ||
      String(record.atendimentos?.tipo || '').toLowerCase().includes(term.toLowerCase()) ||
      dateTimeMatches(record.data_registro, term) || dateTimeMatches(record.created_at, term);
  });
  rows.innerHTML = filtered.length ? filtered.map(r => `<tr><td><strong>${escapeHtml(r.pacientes?.nome || 'Paciente')}</strong></td><td>${escapeHtml(r.atendimentos?.tipo || 'Atendimento')}</td><td>${displayDate(r.data_registro)}</td><td>${escapeHtml((r.queixa || '').slice(0,90))}</td><td><div class="table-actions"><button class="table-action" data-edit-record="${r.id}" type="button">Abrir</button><button class="table-action danger" data-delete-record="${r.id}" type="button">Excluir</button></div></td></tr>`).join('') : '<tr><td colspan="5" class="table-empty">Nenhum prontuário encontrado.</td></tr>';
  $('#recordsMessage').textContent = term ? `${filtered.length} resultado(s) para a busca.` : 'Exibindo os 10 prontuários cadastrados mais recentemente.';
}

async function openAppointment(id=null, patientId=null) {
  editingAppointmentId=id; selectedPatientForAppointment=patientId;
  $('#appointmentForm').reset(); showFormMessage('#appointmentFormMessage','');
  const patients=await fetchPatientsForSelect();
  $('#appointmentPatient').innerHTML=patients.map(p=>`<option value="${p.id}">${escapeHtml(p.nome)}</option>`).join('');
  if(patientId) $('#appointmentPatient').value=patientId;
  $('#appointmentDate').value=localDateTime();
  $('#appointmentRecords').hidden=!id;
  $('#appointmentModalTitle').textContent=id?'Atendimento':'Novo atendimento';
  $('#saveAppointmentButton').textContent=id?'Salvar alterações':'Salvar atendimento';
  if(id){
    const {data,error}=await supabase.from('atendimentos').select('*').eq('id',id).single();
    if(error) return showFormMessage('#appointmentFormMessage',authErrorMessage(error, 'Não foi possível abrir o atendimento.'),'error');
    $('#appointmentPatient').value=data.paciente_id; $('#appointmentType').value=data.tipo;
    $('#appointmentStatus').value=data.status; $('#appointmentDate').value=localDateTime(data.data_hora);
    $('#appointmentNotes').value=data.observacoes||'';
    const {data:records}=await supabase.from('prontuarios').select('id,data_registro,queixa').eq('atendimento_id',id).order('data_registro',{ascending:false});
    $('#appointmentRecordsRows').innerHTML=records?.length?records.map(r=>`<button type="button" class="history-item" data-edit-record="${r.id}"><strong>${displayDate(r.data_registro)}</strong><span>${escapeHtml((r.queixa||'').slice(0,120))}</span></button>`).join(''):'<p class="table-empty">Nenhum prontuário vinculado.</p>';
  }
  openModal('#appointmentModal');
}
async function saveAppointment(event) {
  event.preventDefault();
  const payload={paciente_id:$('#appointmentPatient').value,tipo:$('#appointmentType').value.trim(),status:$('#appointmentStatus').value,data_hora:new Date($('#appointmentDate').value).toISOString(),observacoes:$('#appointmentNotes').value.trim()||null,updated_at:new Date().toISOString()};
  const btn=$('#saveAppointmentButton');btn.disabled=true;
  try{
    let result;
    if(editingAppointmentId) result=await supabase.from('atendimentos').update(payload).eq('id',editingAppointmentId);
    else result=await supabase.from('atendimentos').insert({...payload,created_by:currentUser.id});
    if(result.error) throw result.error;
    closeModal('#appointmentModal'); await loadAppointments(); await loadOverview();
    if(selectedPatientForAppointment) await loadPatientHistory(selectedPatientForAppointment);
  }catch(e){showFormMessage('#appointmentFormMessage',e.message||'Não foi possível salvar.','error');}
  finally{btn.disabled=false;}
}
async function deleteAppointment(id) {
  const {count,error:checkError}=await supabase.from('prontuarios').select('id',{count:'exact',head:true}).eq('atendimento_id',id);
  if(checkError){$('#appointmentsMessage').textContent=checkError.message;return;}
  if(count>0){$('#appointmentsMessage').textContent='Este atendimento possui prontuário(s) vinculado(s). Para excluí-lo, primeiro exclua o(s) prontuário(s) relacionado(s).';$('#appointmentsMessage').classList.add('error');return;}
  if(!confirm('Deseja realmente excluir este atendimento?'))return;
  const {error}=await supabase.from('atendimentos').delete().eq('id',id);
  if(error){$('#appointmentsMessage').textContent=authErrorMessage(error, 'Não foi possível carregar os atendimentos.');return;}
  await loadAppointments();await loadOverview();
}
async function openRecord(id=null, appointmentId=null) {
  editingRecordId=id; selectedAppointmentForRecord=appointmentId;
  $('#recordForm').reset();showFormMessage('#recordFormMessage','');
  const {data:appointments,error}=await supabase.from('atendimentos').select('id,paciente_id,tipo,data_hora,pacientes(nome,data_nascimento)').order('data_hora',{ascending:false});
  if(error) return showFormMessage('#recordFormMessage',authErrorMessage(error, 'Não foi possível abrir o prontuário.'),'error');
  $('#recordAppointment').innerHTML=(appointments||[]).map(a=>`<option value="${a.id}">${escapeHtml(a.pacientes?.nome||'Paciente')} — ${escapeHtml(a.tipo)} (${displayDate(a.data_hora)})</option>`).join('');
  if(appointmentId) $('#recordAppointment').value=appointmentId;
  $('#recordDate').value=localDateTime();
  const updateAge=()=>{const a=appointments.find(x=>x.id===$('#recordAppointment').value);$('#recordAge').value=calculateAge(a?.pacientes?.data_nascimento,$('#recordDate').value||new Date());};
  $('#recordAppointment').onchange=updateAge;$('#recordDate').oninput=updateAge;updateAge();
  $('#recordModalTitle').textContent=id?'Editar prontuário':'Novo prontuário';
  if(id){
    const {data,error:e}=await supabase.from('prontuarios').select('*').eq('id',id).single();
    if(e)return showFormMessage('#recordFormMessage',e.message,'error');
    $('#recordAppointment').value=data.atendimento_id;$('#recordDate').value=localDateTime(data.data_registro);
    $('#recordHeight').value=data.altura??'';$('#recordWeight').value=data.peso??'';$('#recordComplaint').value=data.queixa||data.registro||'';
    updateAge();
  }
  openModal('#recordModal');
}
async function saveRecord(event) {
  event.preventDefault();
  const appointmentId=$('#recordAppointment').value;
  const heightValue = $('#recordHeight').value;
  const weightValue = $('#recordWeight').value;
  if (!heightValue || Number(heightValue) <= 0) return showFormMessage('#recordFormMessage', 'Informe a altura do paciente.', 'error');
  if (!weightValue || Number(weightValue) <= 0) return showFormMessage('#recordFormMessage', 'Informe o peso do paciente.', 'error');
  const {data:appointment,error:appointmentError}=await supabase.from('atendimentos').select('paciente_id').eq('id',appointmentId).single();
  if(appointmentError)return showFormMessage('#recordFormMessage',appointmentError.message,'error');
  const payload={paciente_id:appointment.paciente_id,atendimento_id:appointmentId,data_registro:new Date($('#recordDate').value).toISOString(),altura:Number(heightValue),peso:Number(weightValue),queixa:$('#recordComplaint').value.trim(),registro:$('#recordComplaint').value.trim(),updated_at:new Date().toISOString()};
  const btn=$('#saveRecordButton');btn.disabled=true;
  try{
    let result=editingRecordId?await supabase.from('prontuarios').update(payload).eq('id',editingRecordId):await supabase.from('prontuarios').insert({...payload,created_by:currentUser.id});
    if(result.error)throw result.error;
    closeModal('#recordModal');await loadRecords();await loadAppointments();
    if(selectedAppointmentForRecord) await openAppointment(selectedAppointmentForRecord);
  }catch(e){showFormMessage('#recordFormMessage',e.message||'Não foi possível salvar.','error');}
  finally{btn.disabled=false;}
}
async function deleteRecord(id) {
  if(!confirm('Deseja realmente excluir este prontuário?'))return;
  const {error}=await supabase.from('prontuarios').delete().eq('id',id);
  if(error){$('#recordsMessage').textContent=authErrorMessage(error, 'Não foi possível carregar os prontuários.');return;}
  await loadRecords();await loadAppointments();
}

$('#newPatientButton').addEventListener('click', openNewPatient);
$('#newAppointmentButton').addEventListener('click',()=>openAppointment());
$('#newRecordButton').addEventListener('click',()=>openRecord());
$('#newAppointmentForPatient').addEventListener('click',()=>openAppointment(null,editingPatientId));
$('#newRecordForAppointment').addEventListener('click',()=>openRecord(null,editingAppointmentId));
$('#appointmentForm').addEventListener('submit',saveAppointment);
$('#recordForm').addEventListener('submit',saveRecord);
$('#appointmentSearch').addEventListener('input',loadAppointments);
$('#recordSearch').addEventListener('input',loadRecords);
$('#applyOverviewFilter').addEventListener('click', loadCustomOverview);
$('#appointmentsRows').addEventListener('click',e=>{
 const edit=e.target.closest('[data-edit-appointment]'),del=e.target.closest('[data-delete-appointment]');
 if(edit)openAppointment(edit.dataset.editAppointment);if(del)deleteAppointment(del.dataset.deleteAppointment);
});
$('#recordsRows').addEventListener('click',e=>{
 const edit=e.target.closest('[data-edit-record]'),del=e.target.closest('[data-delete-record]');
 if(edit)openRecord(edit.dataset.editRecord);if(del)deleteRecord(del.dataset.deleteRecord);
});
$('#patientHistoryRows').addEventListener('click',e=>{const b=e.target.closest('[data-open-appointment]');if(b)openAppointment(b.dataset.openAppointment,editingPatientId);});
$('#appointmentRecordsRows').addEventListener('click',e=>{const b=e.target.closest('[data-edit-record]');if(b)openRecord(b.dataset.editRecord,editingAppointmentId);});
$('#patientForm').addEventListener('submit', savePatient);
$('#patientCpf').addEventListener('input', event => { event.target.value = formatCpf(event.target.value); });
$('#patientPhoto').addEventListener('change', event => {
  const file = event.target.files?.[0]; if (!file) return;
  try {
    validateImage(file); selectedPatientPhoto = file;
    $('#patientPhotoPreview').src = URL.createObjectURL(file);
    $('#patientPhotoPreview').hidden = false; $('#patientPhotoFallback').hidden = true;
  } catch (error) { selectedPatientPhoto = null; event.target.value=''; showPatientMessage(authErrorMessage(error, 'Não foi possível processar a imagem.'),'error'); }
});
$('#patientSearch').addEventListener('input', () => {
  clearTimeout(patientSearchTimer);
  patientSearchTimer = setTimeout(loadPatients, 300);
});
$('#patientsRows').addEventListener('click', event => {
  const edit = event.target.closest('[data-edit-patient]');
  const del = event.target.closest('[data-delete-patient]');
  if (edit) editPatient(edit.dataset.editPatient);
  if (del) deletePatient(del.dataset.deletePatient, del.dataset.patientName || 'este paciente');
});

$('#googleLoginButton').addEventListener('click', event => startSocialLogin('google', event.currentTarget));

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  showLoginMessage('');
  const email = $('#email').value.trim();
  const password = passwordInput.value;
  if (!email || !password) return showLoginMessage('Informe seu e-mail e sua senha.', 'error');
  setLoading(true);
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error('E-mail ou senha inválidos.');
    const profile = await validateAdministrator(data.user);
    openDashboard(profile, data.user);
  } catch (error) {
    showLoginMessage(authErrorMessage(error, 'Não foi possível entrar. Verifique seus dados e tente novamente.'), 'error');
  } finally {
    setLoading(false);
  }
});
$('#togglePassword').addEventListener('click', () => {
  const showing = passwordInput.type === 'text';
  passwordInput.type = showing ? 'password' : 'text';
  $('#togglePassword').textContent = showing ? 'Mostrar' : 'Ocultar';
});
$('#collapseButton').addEventListener('click', () => {
  document.body.classList.toggle('sidebar-collapsed');
  const collapsed = document.body.classList.contains('sidebar-collapsed');
  $('#collapseButton').setAttribute('aria-label', collapsed ? 'Expandir menu' : 'Recolher menu');
  $('#collapseButton').title = collapsed ? 'Expandir menu' : 'Recolher menu';
});
$('#mobileMenuButton').addEventListener('click', () => document.body.classList.add('mobile-menu-open'));
$('#mobileShade').addEventListener('click', () => document.body.classList.remove('mobile-menu-open'));
document.querySelectorAll('.nav-item[data-page]').forEach(button => {
  button.addEventListener('click', () => navigate(button.dataset.page));
});
$('#userMenuButton').addEventListener('click', () => {
  const dropdown = $('#userDropdown');
  dropdown.hidden = !dropdown.hidden;
  $('#userMenuButton').setAttribute('aria-expanded', String(!dropdown.hidden));
});
document.addEventListener('click', event => {
  if (!event.target.closest('.user-area')) {
    $('#userDropdown').hidden = true;
    $('#userMenuButton').setAttribute('aria-expanded', 'false');
  }
});
$('#myAccountButton').addEventListener('click', openAccountModal);
$('#changePasswordButton').addEventListener('click', () => openPasswordModal(false));
document.querySelectorAll('[data-close-modal]').forEach(button => {
  button.addEventListener('click', () => closeModal(`#${button.dataset.closeModal}`));
});
document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
  backdrop.addEventListener('click', event => {
    if (event.target === backdrop) closeModal(`#${backdrop.id}`);
  });
});
$('#profilePhoto').addEventListener('change', event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    validateImage(file);
    selectedPhoto = file;
    const preview = URL.createObjectURL(file);
    $('#accountPhotoPreview').src = preview;
    $('#accountPhotoPreview').hidden = false;
    $('#accountPhotoFallback').hidden = true;
  } catch (error) {
    selectedPhoto = null;
    event.target.value = '';
    showFormMessage('#accountMessage', authErrorMessage(error, 'Não foi possível processar a foto do perfil.'), 'error');
  }
});
$('#accountForm').addEventListener('submit', async event => {
  event.preventDefault();
  const firstName = $('#accountFirstName').value.trim();
  const lastName = $('#accountLastName').value.trim();
  const phone = $('#accountPhone').value.trim();
  if (!firstName || !lastName) return showFormMessage('#accountMessage', 'Informe nome e sobrenome.', 'error');
  const saveButton = $('#saveAccountButton');
  saveButton.disabled = true;
  saveButton.textContent = 'Salvando...';
  try {
    let photoPath = currentProfile.foto_path || null;
    if (selectedPhoto) {
      const extension = selectedPhoto.type === 'image/png' ? 'png' : selectedPhoto.type === 'image/webp' ? 'webp' : 'jpg';
      photoPath = `${currentUser.id}/avatar.${extension}`;
      const { error: uploadError } = await supabase.storage.from('profiles-fotos').upload(photoPath, selectedPhoto, {
        upsert: true, contentType: selectedPhoto.type, cacheControl: '3600'
      });
      if (uploadError) throw uploadError;
    }
    const fullName = `${firstName} ${lastName}`.trim();
    const { data, error } = await supabase.from('profiles').update({
      nome: fullName, telefone: phone || null, foto_path: photoPath
    }).eq('user_id', currentUser.id)
      .select('user_id, nome, telefone, foto_path, role, ativo').single();
    if (error) throw error;
    currentProfile = data;
    $('#userName').textContent = fullName;
    $('#welcomeUserName').textContent = fullName;
    await refreshAvatar();
    closeModal('#accountModal');
  } catch (error) {
    console.error('Erro ao salvar conta:', error);
    showFormMessage('#accountMessage', authErrorMessage(error, 'Não foi possível salvar suas informações.'), 'error');
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = 'Salvar alterações';
  }
});
$('#keepCurrentPasswordButton').addEventListener('click', async () => {
  const button = $('#keepCurrentPasswordButton');
  button.disabled = true;
  button.textContent = 'Validando acesso...';
  try {
    const { error } = await supabase.rpc('complete_password_setup_with_current');
    if (error) throw error;
    const { data, error: profileError } = await supabase.from('profiles')
      .select('user_id, nome, telefone, foto_path, role, ativo, must_change_password')
      .eq('user_id', currentUser.id).single();
    if (profileError || data?.must_change_password !== false) {
      throw new Error('Não foi possível confirmar a conclusão da configuração de senha.');
    }
    currentProfile = data;
    passwordChangeRequired = false;
    $('#passwordModal').hidden = true;
    $('#passwordForm').reset();
    updatePasswordValidation();
    await refreshAvatar();
    loadOverview();
  } catch (error) {
    console.error('Falha ao manter a senha atual:', error);
    showFormMessage('#passwordMessage', authErrorMessage(error, 'Não foi possível manter a senha atual. Tente novamente.'), 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Manter minha senha atual';
  }
});

$('#newPassword').addEventListener('input', updatePasswordValidation);
$('#confirmPassword').addEventListener('input', updatePasswordValidation);
$('#passwordForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!updatePasswordValidation()) {
    return showFormMessage('#passwordMessage', 'Atenda a todos os requisitos e confirme a senha.', 'error');
  }
  const password = $('#newPassword').value;
  const button = $('#savePasswordButton');
  button.disabled = true;
  button.textContent = 'Atualizando...';
  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    if (passwordChangeRequired) {
      const { data, error: profileError } = await supabase.from('profiles')
        .select('user_id, nome, telefone, foto_path, role, ativo, must_change_password')
        .eq('user_id', currentUser.id)
        .single();
      if (profileError || data?.must_change_password !== false) {
        console.error('Senha atualizada, mas o banco ainda não confirmou a conclusão da troca:', profileError);
        throw new Error('A senha foi atualizada, mas o sistema ainda não confirmou a conclusão da troca. Verifique se a migração de segurança foi executada e tente novamente.');
      }
      currentProfile = data;
      passwordChangeRequired = false;
      $('#passwordForm').reset();
      updatePasswordValidation();
      $('#passwordModal').hidden = true;
      refreshAvatar();
      loadOverview();
      showLoginMessage('');
    } else {
      showFormMessage('#passwordMessage', 'Senha alterada com sucesso.');
      $('#passwordForm').reset();
      updatePasswordValidation();
    }
  } catch (error) {
    showFormMessage('#passwordMessage', authErrorMessage(error, 'Não foi possível alterar a senha.'), 'error');
  } finally {
    button.textContent = 'Atualizar senha';
    updatePasswordValidation();
  }
});
document.addEventListener('keydown', event => {
  if (passwordChangeRequired && !$('#passwordModal').hidden && event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
  }
}, true);
async function logout() {
  await supabase.auth.signOut();
  currentProfile = null;
  currentUser = null;
  passwordChangeRequired = false;
  openLogin('Você saiu do painel.');
}
$('#logoutButton').addEventListener('click', logout);
$('#dropdownLogoutButton').addEventListener('click', logout);
supabase.auth.onAuthStateChange(async (event) => {
  if (event === 'SIGNED_OUT') {
    currentProfile = null;
    currentUser = null;
    passwordChangeRequired = false;
    openLogin();
  }
});
const params = new URLSearchParams(window.location.hash.slice(1) || window.location.search.slice(1));
const oauthError = params.get('error_description') || params.get('error');
const { data: sessionData } = await supabase.auth.getSession();
document.querySelector('#carregando')?.remove();
if (sessionData.session?.user) {
  try {
    const profile = await validateAdministrator(sessionData.session.user);
    openDashboard(profile, sessionData.session.user);
  } catch (error) {
    console.error('Falha ao restaurar sessão:', error);
    openLogin(authErrorMessage(error, 'Sua sessão não possui autorização administrativa.'));
  }
} else {
  openLogin(oauthError ? 'Não foi possível entrar com o Google. Tente novamente.' : '');
}
