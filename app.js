// ==================== SERVICE WORKER REGISTRIERUNG (PWA) ====================
if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch((err) => {
            console.log('Service Worker Hinweis:', err);
        });
    });
}

// ==================== OPTIONAL: EMAILJS KONFIGURATION ====================
// Falls du echte E-Mails versenden willst, trage hier deine kostenlosen EmailJS-IDs ein:
const EMAILJS_CONFIG = {
    serviceId: '',   // z. B. 'service_tumilns'
    templateId: '',  // z. B. 'template_2ntcfcb'
    publicKey: ''    // z. B. 'E2lW3UvGhPOMuCoe6'
};

// ==================== DATUMS-HILFSFUNKTIONEN ====================
function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function getWeekdayFromISO(isoStr) {
    const [y, m, d] = isoStr.split('-').map(Number);
    return new Date(y, m - 1, d).getDay();
}

function formatGermanDate(isoStr) {
    const [y, m, d] = isoStr.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d);
    return dateObj.toLocaleDateString('de-DE', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    });
}

const WEEKDAY_NAMES_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

// ==================== ZUSTAND & BENUTZER-DATENBANK ====================
let authMode = 'login';
let currentUser = JSON.parse(localStorage.getItem('myday_current_user')) || null;
let pendingRegistration = null;

let activeDate = getTodayISO();
let calViewYear = new Date().getFullYear();
let calViewMonth = new Date().getMonth();
let calSelectedDate = activeDate;

// Sauberer Start: Nur der Standard-Ordner "Sonstiges", keine vorgefertigten Aufgaben
let folders = ['Sonstiges'];
let selectedFolderFilter = 'ALL';
let currentTaskFilter = 'all';

let tasks = [];
let taskTemplates = [];
let dayNotesMap = {};

// Lädt die persönlichen Daten genau für den eingeloggten Account (Datenbank-Trennung nach E-Mail)
function getStorageKey(base) {
    const accountId = currentUser ? currentUser.email : 'guest';
    return `${base}_${accountId}`;
}

function loadAccountData() {
    folders = JSON.parse(localStorage.getItem(getStorageKey('myday_folders'))) || ['Sonstiges'];
    if (!folders.includes('Sonstiges')) folders.unshift('Sonstiges');

    tasks = JSON.parse(localStorage.getItem(getStorageKey('myday_tasks'))) || [];
    taskTemplates = JSON.parse(localStorage.getItem(getStorageKey('myday_templates'))) || [];
    dayNotesMap = JSON.parse(localStorage.getItem(getStorageKey('myday_notes'))) || {};
}

function isTaskActiveOnDate(task, isoDate) {
    if (task.repeatType === 'weekly') {
        if (task.startDate && isoDate < task.startDate) return false;
        if (task.skippedDates && task.skippedDates.includes(isoDate)) return false;
        const weekday = getWeekdayFromISO(isoDate);
        return Array.isArray(task.repeatDays) && task.repeatDays.includes(weekday);
    }
    return task.date === isoDate;
}

function isTaskDoneOnDate(task, isoDate) {
    if (task.repeatType === 'weekly') {
        return Array.isArray(task.doneDates) && task.doneDates.includes(isoDate);
    }
    return Boolean(task.done);
}

// ==================== INITIALISIERUNG ====================
document.addEventListener('DOMContentLoaded', () => {
    const darkMode = localStorage.getItem('myday_darkmode') === 'true';
    if (darkMode) {
        document.body.classList.add('dark-mode');
        const toggle = document.getElementById('darkModeSwitch');
        if (toggle) toggle.checked = true;
    }

    initCalendarSelectors();

    if (currentUser) {
        showMainApp();
    } else {
        document.getElementById('authView').classList.remove('hidden');
        document.getElementById('mainApp').classList.add('hidden');
    }

    if (window.lucide) lucide.createIcons();
});

// ==================== AUTHENTIFIZIERUNG & E-MAIL-BESTÄTIGUNG ====================
function switchAuthMode(mode) {
    authMode = mode;
    cancelVerification();
    document.getElementById('authError').classList.add('hidden');
    document.getElementById('tabLogin').classList.toggle('active', mode === 'login');
    document.getElementById('tabRegister').classList.toggle('active', mode === 'register');

    const isRegister = mode === 'register';
    document.getElementById('nameFieldGroup').classList.toggle('hidden', !isRegister);
    document.getElementById('authSubmitBtn').innerText = isRegister ? 'Bestätigungscode senden' : 'Anmelden';
}

async function handleAuthSubmit(event) {
    event.preventDefault();
    const errorEl = document.getElementById('authError');
    const name = document.getElementById('authName').value.trim();
    const email = document.getElementById('authEmail').value.trim().toLowerCase();
    const password = document.getElementById('authPassword').value;

    if (authMode === 'register' && name.length < 2) {
        showError(errorEl, 'Bitte gib einen gültigen Vornamen ein (mind. 2 Zeichen).');
        return;
    }
    if (!email.includes('@') || !email.includes('.')) {
        showError(errorEl, 'Bitte gib eine gültige E-Mail-Adresse ein.');
        return;
    }
    if (password.length < 6) {
        showError(errorEl, 'Das Passwort muss mindestens 6 Zeichen lang sein.');
        return;
    }

    const users = JSON.parse(localStorage.getItem('myday_users_db')) || [];

    if (authMode === 'register') {
        if (users.some(u => u.email === email)) {
            showError(errorEl, 'Für diese E-Mail-Adresse existiert bereits ein Konto.');
            return;
        }

        // 6-stelligen Bestätigungscode generieren
        const code = String(Math.floor(100000 + Math.random() * 900000));
        pendingRegistration = {
            name,
            email,
            password,
            code,
            createdAt: new Date().toISOString()
        };

        errorEl.classList.add('hidden');
        await sendVerificationEmail(email, name, code);
        showVerificationStep(email, code);
    } else {
        const found = users.find(u => u.email === email && u.password === password);
        if (!found) {
            showError(errorEl, 'E-Mail oder Passwort falsch. Bitte erstelle zuerst ein Konto.');
            return;
        }
        currentUser = found;
        localStorage.setItem('myday_current_user', JSON.stringify(currentUser));
        errorEl.classList.add('hidden');
        showMainApp();
    }
}

async function sendVerificationEmail(email, name, code) {
    const fallbackBox = document.getElementById('demoCodeFallbackBox');

    if (EMAILJS_CONFIG.serviceId && EMAILJS_CONFIG.templateId && EMAILJS_CONFIG.publicKey && navigator.onLine) {
        try {
            await fetch('https://api.emailjs.com/api/v1.0/email/send', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    service_id: EMAILJS_CONFIG.serviceId,
                    template_id: EMAILJS_CONFIG.templateId,
                    user_id: EMAILJS_CONFIG.publicKey,
                    template_params: {
                        to_email: email,
                        to_name: name,
                        verification_code: code
                    }
                })
            });
            fallbackBox.classList.add('hidden');
            return;
        } catch (err) {
            console.log('EmailJS Fallback aktiv:', err);
        }
    }

    // Fallback-Anzeige für Offline- / Schulprojekt-Betrieb ohne externen Mailserver
    fallbackBox.innerHTML = `<strong>Hinweis (Simulierter Posteingang):</strong> Dein Bestätigungscode für <em>${escapeHtml(email)}</em> lautet: <strong style="font-size:16px; letter-spacing:2px;">${code}</strong>`;
    fallbackBox.classList.remove('hidden');
}

function showVerificationStep(email) {
    document.getElementById('authForm').classList.add('hidden');
    document.getElementById('guestOptionBlock').classList.add('hidden');
    document.getElementById('verifyCodeForm').classList.remove('hidden');
    document.getElementById('verifyError').classList.add('hidden');
    document.getElementById('verificationCodeInput').value = '';
    document.getElementById('verifyEmailHint').innerText = `Wir haben einen 6-stelligen Code an ${email} gesendet.`;
    document.getElementById('verificationCodeInput').focus();
    if (window.lucide) lucide.createIcons();
}

function cancelVerification() {
    pendingRegistration = null;
    document.getElementById('verifyCodeForm').classList.add('hidden');
    document.getElementById('authForm').classList.remove('hidden');
    document.getElementById('guestOptionBlock').classList.remove('hidden');
}

function handleVerifyCode(event) {
    event.preventDefault();
    const errorEl = document.getElementById('verifyError');
    const entered = document.getElementById('verificationCodeInput').value.trim();

    if (!pendingRegistration) {
        cancelVerification();
        return;
    }

    if (entered !== pendingRegistration.code) {
        showError(errorEl, 'Falscher Bestätigungscode. Bitte prüfe die 6 Ziffern.');
        return;
    }

    // Account verifiziert in der Benutzer-Datenbank speichern
    const users = JSON.parse(localStorage.getItem('myday_users_db')) || [];
    const verifiedUser = {
        name: pendingRegistration.name,
        email: pendingRegistration.email,
        password: pendingRegistration.password,
        verified: true,
        createdAt: pendingRegistration.createdAt
    };

    users.push(verifiedUser);
    localStorage.setItem('myday_users_db', JSON.stringify(users));

    currentUser = verifiedUser;
    localStorage.setItem('myday_current_user', JSON.stringify(currentUser));
    pendingRegistration = null;

    cancelVerification();
    showMainApp();
}

function loginAsDemo() {
    currentUser = { name: 'Gast', email: 'gast@lokal', verified: false };
    localStorage.setItem('myday_current_user', JSON.stringify(currentUser));
    showMainApp();
}

function logoutUser() {
    localStorage.removeItem('myday_current_user');
    currentUser = null;
    document.getElementById('mainApp').classList.add('hidden');
    document.getElementById('authView').classList.remove('hidden');
}

function showMainApp() {
    document.getElementById('authView').classList.add('hidden');
    document.getElementById('mainApp').classList.remove('hidden');

    loadAccountData();
    document.getElementById('activeDatePicker').value = activeDate;

    syncUserUI();
    renderFoldersUI();
    renderDashboardForDate();
    renderTasks();
    renderFullCalendar();
    if (window.lucide) lucide.createIcons();
}

function syncUserUI() {
    if (!currentUser) return;
    document.getElementById('greetingText').innerText = `Guten Morgen, ${currentUser.name}`;
    document.getElementById('profileDisplayName').innerText = currentUser.name;
    document.getElementById('profileDisplayEmail').innerText = currentUser.email === 'gast@lokal' ? 'Lokaler Gast-Modus' : currentUser.email;
    document.getElementById('profileAccountBadge').innerText = currentUser.verified ? 'Verifiziertes Konto ✓' : 'Gast-Sitzung';
    document.getElementById('settingNameInput').value = currentUser.name;
    document.getElementById('profileInitials').innerText = currentUser.name.substring(0, 2).toUpperCase();
    document.getElementById('geminiKeyInput').value = localStorage.getItem('myday_gemini_key') || '';
}

function updateUserProfile() {
    const newName = document.getElementById('settingNameInput').value.trim();
    if (newName.length >= 2) {
        currentUser.name = newName;
        localStorage.setItem('myday_current_user', JSON.stringify(currentUser));

        // Auch in der Benutzer-Datenbank aktualisieren
        const users = JSON.parse(localStorage.getItem('myday_users_db')) || [];
        const updatedUsers = users.map(u => u.email === currentUser.email ? { ...u, name: newName } : u);
        localStorage.setItem('myday_users_db', JSON.stringify(updatedUsers));
    }
    syncUserUI();
}

// ==================== NAVIGATION ====================
function switchTab(screenName, btnEl) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(`screen-${screenName}`).classList.add('active');

    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    if (btnEl) {
        btnEl.classList.add('active');
    } else {
        const order = ['heute', 'plan', 'aufgaben', 'lernen', 'profil'];
        const idx = order.indexOf(screenName);
        if (idx >= 0) document.querySelectorAll('.nav-btn')[idx].classList.add('active');
    }

    if (screenName === 'plan') renderFullCalendar();
    if (screenName === 'heute') renderDashboardForDate();
    if (screenName === 'aufgaben') {
        renderFoldersUI();
        renderTasks();
    }
    if (window.lucide) lucide.createIcons();
}

// ==================== ORDNER-VERWALTUNG (NUR "SONSTIGES" ALS STANDARD) ====================
function saveFolders() {
    localStorage.setItem(getStorageKey('myday_folders'), JSON.stringify(folders));
}

function addNewFolder(folderName) {
    const clean = folderName.trim();
    if (!clean) return null;
    const exists = folders.find(f => f.toLowerCase() === clean.toLowerCase());
    if (exists) return exists;

    folders.push(clean);
    saveFolders();
    renderFoldersUI();
    populateFolderSelect();
    return clean;
}

function createFolderPrompt() {
    const name = prompt('Name für den neuen Ordner (z. B. Sport, Schule, Arbeit):');
    if (name && name.trim().length > 0) {
        const created = addNewFolder(name);
        if (created) {
            selectedFolderFilter = created;
            renderFoldersUI();
            renderTasks();
        }
    }
}

function deleteFolder(folderName, event) {
    event.stopPropagation();
    if (folderName === 'Sonstiges') return;
    folders = folders.filter(f => f !== folderName);
    tasks = tasks.map(t => t.folder === folderName ? { ...t, folder: 'Sonstiges' } : t);
    if (selectedFolderFilter === folderName) selectedFolderFilter = 'ALL';
    saveFolders();
    saveAndRenderAllTasks();
    renderFoldersUI();
}

function selectFolderFilter(folderName) {
    selectedFolderFilter = folderName;
    renderFoldersUI();
    renderTasks();
}

function renderFoldersUI() {
    const container = document.getElementById('folderTabsList');
    if (!container) return;

    let html = `
        <button type="button" class="folder-pill ${selectedFolderFilter === 'ALL' ? 'active' : ''}" onclick="selectFolderFilter('ALL')">
            Alle Ordner (${tasks.length})
        </button>
    `;

    folders.forEach(folder => {
        const count = tasks.filter(t => t.folder === folder).length;
        const isActive = selectedFolderFilter === folder;
        const canDelete = folder !== 'Sonstiges';
        html += `
            <button type="button" class="folder-pill ${isActive ? 'active' : ''}" onclick="selectFolderFilter('${escapeHtml(folder)}')">
                <i data-lucide="folder" style="width:14px;height:14px;"></i>
                <span>${escapeHtml(folder)} (${count})</span>
                ${canDelete ? `<span class="folder-delete-x" onclick="deleteFolder('${escapeHtml(folder)}', event)" title="Ordner löschen">×</span>` : ''}
            </button>
        `;
    });

    container.innerHTML = html;
    if (window.lucide) lucide.createIcons();
}

function populateFolderSelect(selectedValue) {
    const select = document.getElementById('modalTaskFolder');
    if (!select) return;
    select.innerHTML = folders.map(f => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join('');
    if (selectedValue && folders.includes(selectedValue)) {
        select.value = selectedValue;
    }
}

// ==================== MODAL: AUFGABE / ROUTINE HINZUFÜGEN ====================
function toggleRepeatDaysUI() {
    const type = document.getElementById('modalRepeatType').value;
    const box = document.getElementById('repeatDaysBox');
    const dateLabel = document.getElementById('modalDateLabel');
    if (type === 'weekly') {
        box.classList.remove('hidden');
        dateLabel.innerText = 'Startdatum ab *';
    } else {
        box.classList.add('hidden');
        dateLabel.innerText = 'Datum *';
    }
}

function openTaskModal(editTaskId = null) {
    const overlay = document.getElementById('taskModalOverlay');
    const errorEl = document.getElementById('modalTaskError');
    errorEl.classList.add('hidden');
    document.getElementById('inlineNewFolderBox').classList.add('hidden');
    document.getElementById('newFolderNameInput').value = '';
    document.getElementById('saveAsTemplateCheck').checked = false;

    populateFolderSelect();

    const dayCheckboxes = document.querySelectorAll('#repeatDaysBox input[type="checkbox"]');
    dayCheckboxes.forEach(cb => cb.checked = false);

    if (editTaskId) {
        const task = tasks.find(t => t.id === editTaskId);
        if (!task) return;
        document.getElementById('taskModalHeading').innerText = 'Aufgabe / Routine bearbeiten';
        document.getElementById('modalTaskSubmitBtn').innerText = 'Änderungen speichern';
        document.getElementById('modalEditTaskId').value = task.id;
        document.getElementById('modalTaskTitle').value = task.title;
        document.getElementById('modalRepeatType').value = task.repeatType || 'none';
        toggleRepeatDaysUI();

        if (task.repeatType === 'weekly' && Array.isArray(task.repeatDays)) {
            dayCheckboxes.forEach(cb => {
                cb.checked = task.repeatDays.includes(Number(cb.value));
            });
            document.getElementById('modalTaskDate').value = task.startDate || activeDate;
        } else {
            document.getElementById('modalTaskDate').value = task.date || activeDate;
        }

        document.getElementById('modalTaskTimeStart').value = task.timeStart || '';
        document.getElementById('modalTaskTimeEnd').value = task.timeEnd || '';
        document.getElementById('modalTaskFolder').value = task.folder || 'Sonstiges';
        document.getElementById('modalTaskNote').value = task.note || '';
    } else {
        document.getElementById('taskModalHeading').innerText = 'Neue Aufgabe hinzufügen';
        document.getElementById('modalTaskSubmitBtn').innerText = 'Aufgabe speichern';
        document.getElementById('modalEditTaskId').value = '';
        document.getElementById('modalTaskTitle').value = '';
        document.getElementById('modalRepeatType').value = 'none';
        toggleRepeatDaysUI();

        const currentWeekday = getWeekdayFromISO(activeDate || getTodayISO());
        dayCheckboxes.forEach(cb => {
            if (Number(cb.value) === currentWeekday) cb.checked = true;
        });

        document.getElementById('modalTaskDate').value = activeDate || getTodayISO();
        document.getElementById('modalTaskTimeStart').value = '';
        document.getElementById('modalTaskTimeEnd').value = '';
        document.getElementById('modalTaskNote').value = '';
        if (selectedFolderFilter !== 'ALL') {
            document.getElementById('modalTaskFolder').value = selectedFolderFilter;
        }
    }

    overlay.classList.remove('hidden');
    document.getElementById('modalTaskTitle').focus();
    if (window.lucide) lucide.createIcons();
}

function closeModal(overlayId) {
    document.getElementById(overlayId).classList.add('hidden');
}

function closeModalOnBg(event, overlayId) {
    if (event.target.id === overlayId) {
        closeModal(overlayId);
    }
}

function toggleInlineNewFolder() {
    const box = document.getElementById('inlineNewFolderBox');
    box.classList.toggle('hidden');
    if (!box.classList.contains('hidden')) {
        document.getElementById('newFolderNameInput').focus();
    }
}

function confirmInlineNewFolder() {
    const input = document.getElementById('newFolderNameInput');
    const created = addNewFolder(input.value);
    if (created) {
        populateFolderSelect(created);
        input.value = '';
        document.getElementById('inlineNewFolderBox').classList.add('hidden');
    }
}

function submitTaskModal(event) {
    event.preventDefault();
    const errorEl = document.getElementById('modalTaskError');
    const editId = document.getElementById('modalEditTaskId').value;
    const title = document.getElementById('modalTaskTitle').value.trim();
    const repeatType = document.getElementById('modalRepeatType').value;
    const dateVal = document.getElementById('modalTaskDate').value || getTodayISO();
    const timeStart = document.getElementById('modalTaskTimeStart').value;
    const timeEnd = document.getElementById('modalTaskTimeEnd').value;
    const folder = document.getElementById('modalTaskFolder').value || 'Sonstiges';
    const note = document.getElementById('modalTaskNote').value.trim();
    const saveTemplate = document.getElementById('saveAsTemplateCheck').checked;

    if (!title) {
        showError(errorEl, 'Bitte gib einen Namen für die Aufgabe ein.');
        return;
    }
    if (timeStart && timeEnd && timeEnd <= timeStart) {
        showError(errorEl, 'Die Endzeit muss nach der Startzeit liegen.');
        return;
    }

    let repeatDays = [];
    if (repeatType === 'weekly') {
        repeatDays = Array.from(document.querySelectorAll('#repeatDaysBox input[type="checkbox"]:checked'))
            .map(cb => Number(cb.value));
        if (repeatDays.length === 0) {
            showError(errorEl, 'Bitte wähle mindestens einen Wochentag für die Wiederholung aus.');
            return;
        }
    }

    if (saveTemplate) {
        taskTemplates.unshift({
            id: Date.now() + 99,
            title,
            folder,
            timeStart,
            timeEnd,
            note
        });
        localStorage.setItem(getStorageKey('myday_templates'), JSON.stringify(taskTemplates));
    }

    if (editId) {
        tasks = tasks.map(t => {
            if (t.id !== Number(editId)) return t;
            return {
                ...t,
                title,
                folder,
                timeStart,
                timeEnd,
                note,
                repeatType,
                date: repeatType === 'none' ? dateVal : undefined,
                startDate: repeatType === 'weekly' ? dateVal : undefined,
                repeatDays: repeatType === 'weekly' ? repeatDays : [],
                doneDates: t.doneDates || [],
                skippedDates: t.skippedDates || []
            };
        });
    } else {
        tasks.unshift({
            id: Date.now(),
            title,
            folder,
            timeStart,
            timeEnd,
            note,
            repeatType,
            date: repeatType === 'none' ? dateVal : undefined,
            startDate: repeatType === 'weekly' ? dateVal : undefined,
            repeatDays: repeatType === 'weekly' ? repeatDays : [],
            done: false,
            doneDates: [],
            skippedDates: []
        });
    }

    closeModal('taskModalOverlay');
    saveAndRenderAllTasks();
}

// ==================== VERSCHIEBEN & TAG ÜBERTRAGEN ====================
function openMoveTaskModal(taskId) {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    document.getElementById('moveTaskIdInput').value = task.id;
    document.getElementById('moveTaskSubtitle').innerText =
        task.repeatType === 'weekly'
            ? `„${task.title}“ nur für diesen Tag (${activeDate}) auf ein anderes Datum verschieben. Die nächsten Wochen bleiben unverändert.`
            : `„${task.title}“ auf ein neues Datum verschieben:`;

    const [y, m, d] = activeDate.split('-').map(Number);
    const tomorrow = new Date(y, m - 1, d + 1);
    const tomorrowIso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
    document.getElementById('moveTaskTargetDate').value = tomorrowIso;

    document.getElementById('moveTaskModalOverlay').classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
}

function confirmMoveTask(event) {
    event.preventDefault();
    const taskId = Number(document.getElementById('moveTaskIdInput').value);
    const targetDate = document.getElementById('moveTaskTargetDate').value;
    if (!targetDate) return;

    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    if (task.repeatType === 'weekly') {
        if (!task.skippedDates) task.skippedDates = [];
        if (!task.skippedDates.includes(activeDate)) {
            task.skippedDates.push(activeDate);
        }
        tasks.unshift({
            id: Date.now(),
            title: `${task.title} (verschoben)`,
            folder: task.folder,
            date: targetDate,
            timeStart: task.timeStart,
            timeEnd: task.timeEnd,
            note: task.note,
            repeatType: 'none',
            done: false
        });
    } else {
        task.date = targetDate;
    }

    closeModal('moveTaskModalOverlay');
    saveAndRenderAllTasks();
}

function openCopyDayModal() {
    const [y, m, d] = activeDate.split('-').map(Number);
    const tomorrow = new Date(y, m - 1, d + 1);
    const tomorrowIso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
    document.getElementById('copyDayTargetDate').value = tomorrowIso;
    document.getElementById('copyDayModalOverlay').classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
}

function confirmCopyDay(event) {
    event.preventDefault();
    const targetDate = document.getElementById('copyDayTargetDate').value;
    const mode = document.getElementById('copyDayMode').value;
    if (!targetDate || targetDate === activeDate) return;

    const dayTasks = tasks.filter(t => isTaskActiveOnDate(t, activeDate));
    dayTasks.forEach((task, idx) => {
        if (task.repeatType === 'weekly') {
            if (mode === 'move') {
                if (!task.skippedDates) task.skippedDates = [];
                if (!task.skippedDates.includes(activeDate)) task.skippedDates.push(activeDate);
            }
            tasks.unshift({
                id: Date.now() + idx + 1,
                title: task.title,
                folder: task.folder,
                date: targetDate,
                timeStart: task.timeStart,
                timeEnd: task.timeEnd,
                note: task.note,
                repeatType: 'none',
                done: false
            });
        } else {
            if (mode === 'move') {
                task.date = targetDate;
            } else {
                tasks.unshift({
                    ...task,
                    id: Date.now() + idx + 1,
                    date: targetDate,
                    done: false
                });
            }
        }
    });

    closeModal('copyDayModalOverlay');
    saveAndRenderAllTasks();
}

// ==================== VORLAGEN ====================
function openTemplatesModal() {
    document.getElementById('templateTargetDateLabel').innerText = formatGermanDate(activeDate);
    renderTemplatesList();
    document.getElementById('templatesModalOverlay').classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
}

function renderTemplatesList() {
    const container = document.getElementById('templatesListContainer');
    if (taskTemplates.length === 0) {
        container.innerHTML = '<p style="font-size: 13px; color: var(--text-muted);">Noch keine Vorlagen gespeichert. Aktiviere beim Erstellen einer Aufgabe „Auch als wiederverwendbare Vorlage speichern“.</p>';
        return;
    }

    container.innerHTML = taskTemplates.map(tpl => `
        <div class="template-row-item">
            <div>
                <strong style="font-size: 14px;">${escapeHtml(tpl.title)}</strong>
                <div style="font-size: 12px; color: var(--text-muted); margin-top: 2px;">
                    📁 ${escapeHtml(tpl.folder)} ${tpl.timeStart ? `• 🕒 ${tpl.timeStart}` : ''}
                </div>
            </div>
            <div style="display:flex; gap:6px;">
                <button type="button" class="btn-primary btn-sm" onclick="applyTemplateToActiveDate(${tpl.id})">Einfügen</button>
                <button type="button" class="mini-action-btn danger" onclick="deleteTemplate(${tpl.id})" title="Vorlage löschen">
                    <i data-lucide="trash-2"></i>
                </button>
            </div>
        </div>
    `).join('');
    if (window.lucide) lucide.createIcons();
}

function applyTemplateToActiveDate(tplId) {
    const tpl = taskTemplates.find(t => t.id === tplId);
    if (!tpl) return;

    tasks.unshift({
        id: Date.now(),
        title: tpl.title,
        folder: tpl.folder,
        date: activeDate,
        timeStart: tpl.timeStart || '',
        timeEnd: tpl.timeEnd || '',
        note: tpl.note || '',
        repeatType: 'none',
        done: false
    });

    closeModal('templatesModalOverlay');
    saveAndRenderAllTasks();
}

function deleteTemplate(tplId) {
    taskTemplates = taskTemplates.filter(t => t.id !== tplId);
    localStorage.setItem(getStorageKey('myday_templates'), JSON.stringify(taskTemplates));
    renderTemplatesList();
}

// ==================== HAUPTSCREEN & AUTOMATISCHES TAGESZIEL ====================
function setActiveDate(isoDate) {
    if (!isoDate) return;
    activeDate = isoDate;
    document.getElementById('activeDatePicker').value = activeDate;
    renderDashboardForDate();
}

function shiftActiveDate(deltaDays) {
    const [y, m, d] = activeDate.split('-').map(Number);
    const dateObj = new Date(y, m - 1, d + deltaDays);
    const nextIso = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
    setActiveDate(nextIso);
}

function jumpToToday() {
    setActiveDate(getTodayISO());
}

function renderDashboardForDate() {
    const isToday = activeDate === getTodayISO();
    const prefix = isToday ? 'Heute – ' : '';
    document.getElementById('todayDateLabel').innerText = prefix + formatGermanDate(activeDate);

    renderDashboardTasks();
    renderDayNotes();
    updateDailyGoalProgress();
}

function createTaskCardElement(task, contextDate, showDateTag = false) {
    const div = document.createElement('div');
    div.className = 'task-item';

    const done = isTaskDoneOnDate(task, contextDate);
    const timeLabel = task.timeStart
        ? (task.timeEnd ? `${task.timeStart} – ${task.timeEnd}` : `ab ${task.timeStart}`)
        : '';

    const repeatLabel = (task.repeatType === 'weekly' && Array.isArray(task.repeatDays))
        ? `🔁 ${task.repeatDays.map(d => WEEKDAY_NAMES_SHORT[d]).join(', ')}`
        : '';

    div.innerHTML = `
        <div class="task-top-row">
            <label class="task-check-area">
                <input type="checkbox" ${done ? 'checked' : ''} onchange="toggleTask(${task.id}, '${contextDate}')">
                <span class="task-text ${done ? 'completed' : ''}">${escapeHtml(task.title)}</span>
            </label>
            <div class="task-actions">
                ${repeatLabel ? `<span class="repeat-badge">${repeatLabel}</span>` : ''}
                ${showDateTag && task.date ? `<span class="meta-tag">${task.date}</span>` : ''}
                ${timeLabel ? `<span class="meta-tag">🕒 ${timeLabel}</span>` : ''}
                <span class="subject-badge"><i data-lucide="folder"></i> ${escapeHtml(task.folder || 'Sonstiges')}</span>
                <button type="button" class="mini-action-btn" onclick="openMoveTaskModal(${task.id})" title="Auf anderes Datum verschieben">
                    <i data-lucide="calendar-arrow-up"></i> Schieben
                </button>
                <button type="button" class="mini-action-btn" onclick="openTaskModal(${task.id})" title="Bearbeiten">
                    <i data-lucide="pencil"></i>
                </button>
                <button type="button" class="mini-action-btn danger" onclick="deleteTask(${task.id})" title="Löschen">
                    <i data-lucide="trash-2"></i>
                </button>
            </div>
        </div>
        ${task.note ? `<div class="task-note-box">${escapeHtml(task.note)}</div>` : ''}
    `;
    return div;
}

function renderDashboardTasks() {
    const listEl = document.getElementById('todayTasksQuickList');
    const dayTasks = tasks
        .filter(t => isTaskActiveOnDate(t, activeDate))
        .sort((a, b) => (a.timeStart || '99:99').localeCompare(b.timeStart || '99:99'));

    listEl.innerHTML = '';

    if (dayTasks.length === 0) {
        listEl.innerHTML = '<p style="font-size: 13px; color: var(--text-muted); padding: 8px 0;">Noch keine Aufgaben für diesen Tag. Klicke oben auf „Neue Aufgabe“.</p>';
        return;
    }

    dayTasks.forEach(task => {
        listEl.appendChild(createTaskCardElement(task, activeDate, false));
    });
    if (window.lucide) lucide.createIcons();
}

function renderDayNotes() {
    document.getElementById('dayNotesInput').value = dayNotesMap[activeDate] || '';
    document.getElementById('noteSaveStatus').innerText = 'Gespeichert';
}

function saveDayNote() {
    const text = document.getElementById('dayNotesInput').value;
    if (text.trim() === '') {
        delete dayNotesMap[activeDate];
    } else {
        dayNotesMap[activeDate] = text;
    }
    localStorage.setItem(getStorageKey('myday_notes'), JSON.stringify(dayNotesMap));
    document.getElementById('noteSaveStatus').innerText = 'Gespeichert ✓';
}

// ==================== VOLLSTÄNDIGER KALENDER ====================
function initCalendarSelectors() {
    const monthSelect = document.getElementById('calMonthSelect');
    const yearSelect = document.getElementById('calYearSelect');
    const months = [
        'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
        'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
    ];

    monthSelect.innerHTML = months.map((m, idx) => `<option value="${idx}">${m}</option>`).join('');

    let yearsHtml = '';
    for (let y = 2020; y <= 2035; y++) {
        yearsHtml += `<option value="${y}">${y}</option>`;
    }
    yearSelect.innerHTML = yearsHtml;
}

function changeCalendarMonth(delta) {
    calViewMonth += delta;
    if (calViewMonth < 0) {
        calViewMonth = 11;
        calViewYear--;
    } else if (calViewMonth > 11) {
        calViewMonth = 0;
        calViewYear++;
    }
    renderFullCalendar();
}

function jumpCalendarDate() {
    calViewMonth = parseInt(document.getElementById('calMonthSelect').value, 10);
    calViewYear = parseInt(document.getElementById('calYearSelect').value, 10);
    renderFullCalendar();
}

function resetCalendarToToday() {
    const now = new Date();
    calViewYear = now.getFullYear();
    calViewMonth = now.getMonth();
    calSelectedDate = getTodayISO();
    renderFullCalendar();
}

function renderFullCalendar() {
    document.getElementById('calMonthSelect').value = calViewMonth;
    document.getElementById('calYearSelect').value = calViewYear;

    const grid = document.getElementById('calendarGrid');
    grid.innerHTML = '';

    const firstDayOfMonth = new Date(calViewYear, calViewMonth, 1);
    let startOffset = firstDayOfMonth.getDay() - 1;
    if (startOffset < 0) startOffset = 6;

    const daysInMonth = new Date(calViewYear, calViewMonth + 1, 0).getDate();
    const todayIso = getTodayISO();

    for (let i = 0; i < startOffset; i++) {
        const emptyCell = document.createElement('div');
        emptyCell.className = 'cal-day-cell empty';
        grid.appendChild(emptyCell);
    }

    for (let day = 1; day <= daysInMonth; day++) {
        const iso = `${calViewYear}-${String(calViewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const hasTasks = tasks.some(t => isTaskActiveOnDate(t, iso));
        const hasNotes = Boolean(dayNotesMap[iso]);

        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'cal-day-cell';
        if (iso === todayIso) cell.classList.add('is-today');
        if (iso === calSelectedDate) cell.classList.add('selected');

        cell.innerHTML = `
            <span>${day}</span>
            <div class="cal-dots-row">
                ${hasTasks ? '<i class="legend-dot has-tasks"></i>' : ''}
                ${hasNotes ? '<i class="legend-dot has-notes"></i>' : ''}
            </div>
        `;
        cell.onclick = () => {
            calSelectedDate = iso;
            renderFullCalendar();
        };
        grid.appendChild(cell);
    }

    renderCalendarDayDetails();
}

function renderCalendarDayDetails() {
    document.getElementById('calSelectedDayTitle').innerText = formatGermanDate(calSelectedDate);
    const container = document.getElementById('calDayDetailsContent');

    const dayTasks = tasks.filter(t => isTaskActiveOnDate(t, calSelectedDate));
    const dayNote = dayNotesMap[calSelectedDate] || '';

    let html = `<div class="cal-detail-section"><h5>Aufgaben & Routinen (${dayTasks.length})</h5>`;
    if (dayTasks.length === 0) {
        html += `<p style="color: var(--text-muted);">Keine Aufgaben für diesen Tag.</p>`;
    } else {
        html += `<ul class="cal-detail-list">` + dayTasks.map(t => {
            const done = isTaskDoneOnDate(t, calSelectedDate);
            return `<li>${done ? '✅' : '⬜'} <strong>[${escapeHtml(t.folder)}]</strong> ${escapeHtml(t.title)} ${t.timeStart ? `(${t.timeStart})` : ''}</li>`;
        }).join('') + `</ul>`;
    }
    html += `</div>`;

    html += `<div class="cal-detail-section"><h5>Tagesnotizen</h5>`;
    if (!dayNote) {
        html += `<p style="color: var(--text-muted);">Keine Notizen vorhanden.</p>`;
    } else {
        html += `<div class="cal-note-preview">${escapeHtml(dayNote)}</div>`;
    }
    html += `</div>`;

    container.innerHTML = html;
}

function openSelectedCalDayInToday() {
    setActiveDate(calSelectedDate);
    switchTab('heute');
}

// ==================== ALLE AUFGABEN & AUTOMATISCHER FORTSCHRITT ====================
function renderTasks() {
    const listEl = document.getElementById('taskList');
    listEl.innerHTML = '';

    const visibleTasks = tasks.filter(task => {
        const matchesFolder = (selectedFolderFilter === 'ALL') || (task.folder === selectedFolderFilter);
        const doneNow = isTaskDoneOnDate(task, activeDate);
        const matchesStatus =
            (currentTaskFilter === 'open' && !doneNow) ||
            (currentTaskFilter === 'done' && doneNow) ||
            (currentTaskFilter === 'recurring' && task.repeatType === 'weekly') ||
            (currentTaskFilter === 'all');
        return matchesFolder && matchesStatus;
    });

    if (visibleTasks.length === 0) {
        listEl.innerHTML = '<p style="font-size: 13px; color: var(--text-muted); padding: 12px;">Noch keine Aufgaben in diesem Ordner vorhanden.</p>';
    } else {
        visibleTasks.forEach(task => {
            listEl.appendChild(createTaskCardElement(task, activeDate, true));
        });
    }

    updateDailyGoalProgress();
    renderFoldersUI();
    if (window.lucide) lucide.createIcons();
}

// Dynamisches Tagesziel: richtet sich immer exakt nach den Aufgaben dieses Tages
function updateDailyGoalProgress() {
    const dayTasks = tasks.filter(t => isTaskActiveOnDate(t, activeDate));
    const totalCount = dayTasks.length;
    const doneCount = dayTasks.filter(t => isTaskDoneOnDate(t, activeDate)).length;
    const percent = totalCount === 0 ? 0 : Math.round((doneCount / totalCount) * 100);

    document.getElementById('progressFill').style.width = `${percent}%`;
    document.getElementById('targetStatus').innerText = `${doneCount} / ${totalCount}`;

    if (totalCount === 0) {
        document.getElementById('targetSubText').innerText = 'Noch keine Aufgaben für diesen Tag geplant';
    } else if (doneCount === totalCount) {
        document.getElementById('targetSubText').innerText = `Alle ${totalCount} Aufgaben erledigt! (100%)`;
    } else {
        document.getElementById('targetSubText').innerText = `${doneCount} von ${totalCount} Aufgaben erledigt (${percent}%)`;
    }
}

function toggleTask(id, contextDate = activeDate) {
    tasks = tasks.map(t => {
        if (t.id !== id) return t;
        if (t.repeatType === 'weekly') {
            const doneDates = Array.isArray(t.doneDates) ? [...t.doneDates] : [];
            const idx = doneDates.indexOf(contextDate);
            if (idx >= 0) doneDates.splice(idx, 1);
            else doneDates.push(contextDate);
            return { ...t, doneDates };
        }
        return { ...t, done: !t.done };
    });
    saveAndRenderAllTasks();
}

function deleteTask(id) {
    tasks = tasks.filter(t => t.id !== id);
    saveAndRenderAllTasks();
}

function setTaskFilter(filter, btnEl) {
    currentTaskFilter = filter;
    document.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
    btnEl.classList.add('active');
    renderTasks();
}

function saveAndRenderAllTasks() {
    localStorage.setItem(getStorageKey('myday_tasks'), JSON.stringify(tasks));
    renderTasks();
    renderDashboardTasks();
    renderFullCalendar();
}

// ==================== FOKUS-TIMER & BENACHRICHTIGUNGEN ====================
let timerSeconds = 45 * 60;
let timerInterval = null;
let isBreakMode = false;

function updateTimerUI() {
    const mins = Math.floor(timerSeconds / 60);
    const secs = timerSeconds % 60;
    document.getElementById('timerDisplay').innerText =
        `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function startTimer() {
    if (timerInterval) return;
    timerInterval = setInterval(() => {
        if (timerSeconds > 0) {
            timerSeconds--;
            updateTimerUI();
        } else {
            pauseTimer();
            triggerNotification('MyDay Timer', 'Die Zeit ist abgelaufen!');
        }
    }, 1000);
}

function pauseTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
}

function switchTimerMode() {
    pauseTimer();
    isBreakMode = !isBreakMode;
    timerSeconds = isBreakMode ? 10 * 60 : 45 * 60;
    document.getElementById('timerStatusBadge').innerText =
        isBreakMode ? 'Pausenmodus (10 Min)' : 'Fokusmodus (45 Min)';
    updateTimerUI();
}

function requestNotifications() {
    if ('Notification' in window) {
        Notification.requestPermission().then(permission => {
            if (permission === 'granted') {
                triggerNotification('MyDay', 'Benachrichtigungen sind aktiviert.');
            }
        });
    }
}

function triggerNotification(title, body) {
    if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body, icon: 'icon.png' });
    }
}

// ==================== KI-LERNHILFE ====================
function saveApiKey() {
    const key = document.getElementById('geminiKeyInput').value.trim();
    localStorage.setItem('myday_gemini_key', key);
}

function sendQuickPrompt(text) {
    document.getElementById('aiPromptInput').value = text;
    handleAiChat(new Event('submit'));
}

async function handleAiChat(event) {
    event.preventDefault();
    const input = document.getElementById('aiPromptInput');
    const question = input.value.trim();
    if (!question) return;

    const chatBox = document.getElementById('chatMessages');
    chatBox.innerHTML += `<div class="chat-bubble user">${escapeHtml(question)}</div>`;
    input.value = '';
    chatBox.scrollTop = chatBox.scrollHeight;

    const apiKey = localStorage.getItem('myday_gemini_key');

    if (apiKey && navigator.onLine) {
        try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: `Du bist ein freundlicher Assistent. Erkläre kurz und strukturiert auf Deutsch: ${question}` }] }]
                })
            });
            const data = await response.json();
            const reply = data.candidates?.[0]?.content?.parts?.[0]?.text || 'Keine Antwort erhalten.';
            chatBox.innerHTML += `<div class="chat-bubble ai">${escapeHtml(reply)}</div>`;
        } catch (err) {
            chatBox.innerHTML += `<div class="chat-bubble ai">Verbindungsfehler zur KI. Prüfe deinen API-Key im Profil.</div>`;
        }
    } else {
        setTimeout(() => {
            const fallbackReply = generateLocalTutorResponse(question);
            chatBox.innerHTML += `<div class="chat-bubble ai">${fallbackReply}</div>`;
            chatBox.scrollTop = chatBox.scrollHeight;
        }, 400);
    }
    chatBox.scrollTop = chatBox.scrollHeight;
}

function generateLocalTutorResponse(q) {
    const lower = q.toLowerCase();
    if (lower.includes('mathe') || lower.includes('gleichung')) {
        return '<strong>Schritt 1:</strong> Schreibe alle gegebenen Werte heraus.<br><strong>Schritt 2:</strong> Stelle die gesuchte Variable auf eine Seite um.<br><strong>Tipp:</strong> Mache am Ende die Probe!';
    }
    if (lower.includes('tipp')) {
        return '<strong>Lern-Tipp:</strong> Arbeite 45 Minuten konzentriert mit dem Fokus-Timer oben und erkläre dir den Stoff danach in 3 eigenen Sätzen laut.';
    }
    return '<strong>Schritt-für-Schritt-Plan:</strong><br>1. Aufgabenstellung genau lesen und Schlüsselwörter markieren.<br>2. In kleine Teilaufgaben zerlegen.<br>3. Lösung überprüfen.';
}

// ==================== EINSTELLUNGEN & PWA INSTALL ====================
function toggleDarkMode() {
    const enabled = document.getElementById('darkModeSwitch').checked;
    document.body.classList.toggle('dark-mode', enabled);
    localStorage.setItem('myday_darkmode', enabled);
}

let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    document.getElementById('pwaInstallBtn').classList.remove('hidden');
});

function triggerPwaInstall() {
    if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        deferredInstallPrompt = null;
    }
}

function showError(element, message) {
    element.innerText = message;
    element.classList.remove('hidden');
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
