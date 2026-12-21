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
let editingPatientId = null;
let selectedPatientPhoto = null;
let patientPage = 0;
const patientPageSize = 10;
let patientSearchTimer = null;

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
    .from('profiles').select('user_id, nome, telefone, foto_path, role, ativo')
    .eq('user_id', user.id).maybeSingle();
  if (error) {
    console.error('Erro ao consultar perfil:', error);
    throw new Error(`Erro ao consultar perfil: ${error.message}`);
  }
  if (!profile || profile.role !== 'administrador' || profile.ativo !== true) {
    await supabase.auth.signOut();
    throw new Error('Esta conta não possui autorização para acessar o painel.');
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
  loginView.hidden = true;
  appView.hidden = false;
  $('#userName').textContent = profile.nome || 'Administrador';
  $('#todayLabel').textContent = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric'
  }).format(new Date());
  refreshAvatar();
  loadOverview();
}
function openLogin(message = '') {
  appView.hidden = true;
  loginView.hidden = false;
  $('#userDropdown').hidden = true;
  if (message) showLoginMessage(message, 'error');
}
async function loadOverview() {
  $('#dataMessage').textContent = 'Atualizando indicadores...';
  const results = await Promise.all([
    supabase.from('pacientes').select('id', { count: 'exact', head: true }),
    supabase.from('atendimentos').select('id', { count: 'exact', head: true }).eq('status', 'agendado'),
    supabase.from('atendimentos').select('id', { count: 'exact', head: true }).eq('status', 'realizado')
  ]);
  const failed = results.find(result => result.error);
  if (failed) {
    console.error('Erro ao carregar indicadores:', failed.error);
    $('#dataMessage').textContent = 'Não foi possível carregar os indicadores. Verifique as permissões das tabelas.';
    return;
  }
  $('#patientCount').textContent = results[0].count ?? 0;
  $('#scheduledCount').textContent = results[1].count ?? 0;
  $('#completedCount').textContent = results[2].count ?? 0;
  $('#dataMessage').textContent = 'Indicadores atualizados com os dados disponíveis no sistema.';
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
  $('#placeholderPage').hidden = page === 'overview' || page === 'patients';
  if (page === 'patients') loadPatients();
  if (page !== 'overview' && page !== 'patients') {
    $('#placeholderTitle').textContent = item.title;
    $('#placeholderText').textContent = `A área de ${item.title.toLowerCase()} será implementada em uma próxima etapa.`;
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
  $(id).hidden = true;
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
  $('#patientModalTitle').textContent = 'Novo paciente';
  $('#savePatientButton').textContent = 'Salvar paciente';
  showFormMessage('#patientFormMessage', '');
}
function openNewPatient() {
  patientFormReset();
  openModal('#patientModal');
}
async function loadPatients() {
  const rows = $('#patientsRows');
  rows.innerHTML = '<tr><td colspan="5" class="table-empty">Carregando pacientes...</td></tr>';
  $('#patientsMessage').textContent = '';
  const search = $('#patientSearch').value.trim();
  let query = supabase.from('pacientes')
    .select('id,nome,cpf,sexo,data_nascimento,telefone,email,foto_path', { count: 'exact' })
    .order('nome', { ascending: true });
  if (search) {
    const safe = search.replace(/[(),]/g, ' ').replace(/[%_]/g, '');
    const cpfDigits = digits(search);
    const clauses = [`nome.ilike.%${safe}%`, `telefone.ilike.%${safe}%`, `email.ilike.%${safe}%`];
    if (cpfDigits) clauses.push(`cpf.ilike.%${cpfDigits}%`);
    query = query.or(clauses.join(','));
  }
  const from = patientPage * patientPageSize;
  const { data, error, count } = await query.range(from, from + patientPageSize - 1);
  if (error) {
    console.error('Erro ao consultar pacientes:', error);
    rows.innerHTML = '<tr><td colspan="5" class="table-empty">Não foi possível carregar os pacientes. Verifique a migração e as permissões do Supabase.</td></tr>';
    $('#patientsMessage').textContent = error.message;
    return;
  }
  if (!data?.length) {
    rows.innerHTML = `<tr><td colspan="5" class="table-empty">${search ? 'Nenhum paciente encontrado para essa busca.' : 'Nenhum paciente cadastrado.'}</td></tr>`;
  } else {
    rows.innerHTML = data.map(patient => `<tr>
      <td><strong>${escapeHtml(patient.nome)}</strong></td>
      <td>${patient.cpf ? escapeHtml(formatCpf(patient.cpf)) : '—'}</td>
      <td>${escapeHtml(patient.telefone || '—')}</td>
      <td>${patient.data_nascimento ? new Intl.DateTimeFormat('pt-BR',{timeZone:'UTC'}).format(new Date(`${patient.data_nascimento}T00:00:00Z`)) : '—'}</td>
      <td><div class="table-actions"><button class="table-action" type="button" data-edit-patient="${patient.id}">Editar</button><button class="table-action danger" type="button" data-delete-patient="${patient.id}" data-patient-name="${escapeHtml(patient.nome)}">Excluir</button></div></td>
    </tr>`).join('');
  }
  const total = count ?? (from + (data?.length || 0));
  $('#patientsPageInfo').textContent = total ? `${from + 1}–${Math.min(from + (data?.length || 0), total)} de ${total}` : '0 pacientes';
  $('#patientsPrev').disabled = patientPage === 0;
  $('#patientsNext').disabled = from + patientPageSize >= total;
}
async function editPatient(id) {
  patientFormReset();
  const { data, error } = await supabase.from('pacientes').select('*').eq('id', id).single();
  if (error) return showPatientMessage(`Não foi possível abrir o cadastro: ${error.message}`, 'error');
  editingPatientId = id;
  $('#patientModalTitle').textContent = 'Editar paciente';
  $('#savePatientButton').textContent = 'Salvar alterações';
  $('#patientName').value = data.nome || '';
  $('#patientCpf').value = data.cpf ? formatCpf(data.cpf) : '';
  $('#patientSex').value = data.sexo || '';
  $('#patientBirth').value = data.data_nascimento || '';
  $('#patientPhone').value = data.telefone || '';
  $('#patientEmail').value = data.email || '';
  $('#patientHeight').value = data.altura ?? '';
  $('#patientWeight').value = data.peso ?? '';
  $('#patientNotes').value = data.observacoes || '';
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
    altura: $('#patientHeight').value ? Number($('#patientHeight').value.replace(',', '.')) : null,
    peso: $('#patientWeight').value ? Number($('#patientWeight').value.replace(',', '.')) : null,
    observacoes: $('#patientNotes').value.trim() || null,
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
    const message = error.code === '23505' ? 'Já existe um paciente cadastrado com esse CPF.' : (error.message || 'Não foi possível salvar o paciente.');
    showPatientMessage(message, 'error');
  } finally {
    button.disabled = false; button.textContent = editingPatientId ? 'Salvar alterações' : 'Salvar paciente';
  }
}
async function deletePatient(id, name) {
  if (!confirm(`Deseja realmente excluir o cadastro de ${name}?`)) return;
  const { error } = await supabase.from('pacientes').delete().eq('id', id);
  if (error) {
    $('#patientsMessage').textContent = `Não foi possível excluir: ${error.message}`;
    return;
  }
  $('#patientsMessage').textContent = 'Paciente excluído.';
  await loadPatients(); loadOverview();
}
$('#newPatientButton').addEventListener('click', openNewPatient);
$('#patientForm').addEventListener('submit', savePatient);
$('#patientCpf').addEventListener('input', event => { event.target.value = formatCpf(event.target.value); });
$('#patientPhoto').addEventListener('change', event => {
  const file = event.target.files?.[0]; if (!file) return;
  try {
    validateImage(file); selectedPatientPhoto = file;
    $('#patientPhotoPreview').src = URL.createObjectURL(file);
    $('#patientPhotoPreview').hidden = false; $('#patientPhotoFallback').hidden = true;
  } catch (error) { selectedPatientPhoto = null; event.target.value=''; showPatientMessage(error.message,'error'); }
});
$('#patientSearch').addEventListener('input', () => {
  clearTimeout(patientSearchTimer); patientPage = 0;
  patientSearchTimer = setTimeout(loadPatients, 300);
});
$('#patientsPrev').addEventListener('click', () => { if (patientPage > 0) { patientPage--; loadPatients(); } });
$('#patientsNext').addEventListener('click', () => { patientPage++; loadPatients(); });
$('#patientsRows').addEventListener('click', event => {
  const edit = event.target.closest('[data-edit-patient]');
  const del = event.target.closest('[data-delete-patient]');
  if (edit) editPatient(edit.dataset.editPatient);
  if (del) deletePatient(del.dataset.deletePatient, del.dataset.patientName || 'este paciente');
});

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
    showLoginMessage(error.message || 'Não foi possível entrar. Tente novamente.', 'error');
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
$('#changePasswordButton').addEventListener('click', () => {
  $('#passwordForm').reset();
  showFormMessage('#passwordMessage', '');
  openModal('#passwordModal');
});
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
    showFormMessage('#accountMessage', error.message, 'error');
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
    await refreshAvatar();
    closeModal('#accountModal');
  } catch (error) {
    console.error('Erro ao salvar conta:', error);
    showFormMessage('#accountMessage', error.message || 'Não foi possível salvar suas informações.', 'error');
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = 'Salvar alterações';
  }
});
$('#passwordForm').addEventListener('submit', async event => {
  event.preventDefault();
  const password = $('#newPassword').value;
  const confirmation = $('#confirmPassword').value;
  if (password.length < 8) return showFormMessage('#passwordMessage', 'A senha deve ter pelo menos 8 caracteres.', 'error');
  if (password !== confirmation) return showFormMessage('#passwordMessage', 'As senhas informadas não são iguais.', 'error');
  const button = $('#savePasswordButton');
  button.disabled = true;
  button.textContent = 'Atualizando...';
  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    $('#passwordForm').reset();
    showFormMessage('#passwordMessage', 'Senha alterada com sucesso.');
  } catch (error) {
    showFormMessage('#passwordMessage', error.message || 'Não foi possível alterar a senha.', 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Atualizar senha';
  }
});
async function logout() {
  await supabase.auth.signOut();
  currentProfile = null;
  currentUser = null;
  openLogin('Você saiu do painel.');
}
$('#logoutButton').addEventListener('click', logout);
$('#dropdownLogoutButton').addEventListener('click', logout);
supabase.auth.onAuthStateChange(async (event) => {
  if (event === 'SIGNED_OUT') {
    currentProfile = null;
    currentUser = null;
    openLogin();
  }
});
const { data: sessionData } = await supabase.auth.getSession();
if (sessionData.session?.user) {
  try {
    const profile = await validateAdministrator(sessionData.session.user);
    openDashboard(profile, sessionData.session.user);
  } catch (error) {
    console.error('Falha ao restaurar sessão:', error);
    openLogin(error.message || 'Sua sessão não possui autorização administrativa.');
  }
}
