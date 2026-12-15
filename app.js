// ==================== SERVICE WORKER REGISTRIERUNG (PWA) ====================
if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch((err) => {
            console.log('Service Worker Hinweis:', err);
        });
    });
}

// ==================== DATUMS-HILFSFUNKTIONEN ====================
function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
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

// ==================== ZUSTAND, ORDNER & DATENSTRUKTUR ====================
let authMode = 'login';
let currentUser = JSON.parse(localStorage.getItem('myday_current_user')) || null;

let activeDate = getTodayISO();
let calViewYear = new Date().getFullYear();
let calViewMonth = new Date().getMonth();
let calSelectedDate = activeDate;

// Benutzerdefinierte Ordner
let folders = JSON.parse(localStorage.getItem('myday_folders')) || ['Allgemein', 'Schule', 'Sport'];
let selectedFolderFilter = 'ALL';
let currentTaskFilter = 'all';

// Aufgaben mit Datum, Uhrzeit, Ordner und Notiz
let tasks = JSON.parse(localStorage.getItem('myday_tasks_v3')) || [
    {
        id: 1,
        date: getTodayISO(),
        timeStart: '16:00',
        timeEnd: '17:00',
        title: 'Gym / Krafttraining',
        folder: 'Sport',
        note: 'Fokus auf Brust & Schultern, 3 Sätze Bankdrücken.',
        done: false
    },
    {
        id: 2,
        date: getTodayISO(),
        timeStart: '14:30',
        timeEnd: '15:15',
        title: 'Aufgaben 3–7 bearbeiten',
        folder: 'Schule',
        note: 'Formeln auf Seite 40 vorher nochmal ansehen.',
        done: true
    }
];

let dayBlocksMap = JSON.parse(localStorage.getItem('myday_day_blocks')) || {
    [getTodayISO()]: [
        { id: 101, start: '08:00', end: '13:15', title: 'Unterricht', done: true }
    ]
};

let dayNotesMap = JSON.parse(localStorage.getItem('myday_day_notes')) || {};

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

// ==================== AUTHENTIFIZIERUNG ====================
function switchAuthMode(mode) {
    authMode = mode;
    document.getElementById('authError').classList.add('hidden');
    document.getElementById('tabLogin').classList.toggle('active', mode === 'login');
    document.getElementById('tabRegister').classList.toggle('active', mode === 'register');

    const isRegister = mode === 'register';
    document.getElementById('nameFieldGroup').classList.toggle('hidden', !isRegister);
    document.getElementById('targetFieldGroup').classList.toggle('hidden', !isRegister);
    document.getElementById('authSubmitBtn').innerText = isRegister ? 'Konto erstellen' : 'Anmelden';
}

function handleAuthSubmit(event) {
    event.preventDefault();
    const errorEl = document.getElementById('authError');
    const name = document.getElementById('authName').value.trim();
    const email = document.getElementById('authEmail').value.trim().toLowerCase();
    const password = document.getElementById('authPassword').value;
    const dailyTarget = parseInt(document.getElementById('authTarget').value, 10) || 3;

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

    const users = JSON.parse(localStorage.getItem('myday_users')) || [];

    if (authMode === 'register') {
        if (users.some(u => u.email === email)) {
            showError(errorEl, 'Diese E-Mail-Adresse ist bereits registriert.');
            return;
        }
        const newUser = { name, email, password, dailyTarget };
        users.push(newUser);
        localStorage.setItem('myday_users', JSON.stringify(users));
        currentUser = newUser;
    } else {
        const found = users.find(u => u.email === email && u.password === password);
        if (!found) {
            showError(errorEl, 'E-Mail oder Passwort falsch. Bitte erstelle zuerst ein Konto.');
            return;
        }
        currentUser = found;
    }

    localStorage.setItem('myday_current_user', JSON.stringify(currentUser));
    errorEl.classList.add('hidden');
    showMainApp();
}

function loginAsDemo() {
    currentUser = { name: 'Hryhorii', email: 'demo@myday.de', dailyTarget: 3 };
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
    document.getElementById('profileDisplayEmail').innerText = currentUser.email;
    document.getElementById('settingNameInput').value = currentUser.name;
    document.getElementById('settingTargetInput').value = currentUser.dailyTarget || 3;
    document.getElementById('profileInitials').innerText = currentUser.name.substring(0, 2).toUpperCase();
    document.getElementById('geminiKeyInput').value = localStorage.getItem('myday_gemini_key') || '';
}

function updateUserProfile() {
    const newName = document.getElementById('settingNameInput').value.trim();
    const newTarget = parseInt(document.getElementById('settingTargetInput').value, 10);

    if (newName.length >= 2) currentUser.name = newName;
    if (newTarget >= 1 && newTarget <= 15) currentUser.dailyTarget = newTarget;

    localStorage.setItem('myday_current_user', JSON.stringify(currentUser));
    syncUserUI();
    updateDailyGoalProgress();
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

// ==================== ORDNER-VERWALTUNG (SELBST ERSTELLEN & FILTERN) ====================
function saveFolders() {
    localStorage.setItem('myday_folders', JSON.stringify(folders));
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
    const name = prompt('Name für den neuen Ordner (z. B. Sport, Projekte, Privat):');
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
    if (folderName === 'Allgemein') return;
    folders = folders.filter(f => f !== folderName);
    // Aufgaben aus gelöschtem Ordner nach 'Allgemein' verschieben
    tasks = tasks.map(t => t.folder === folderName ? { ...t, folder: 'Allgemein' } : t);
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
        const canDelete = folder !== 'Allgemein';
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

// ==================== MODAL: AUFGABE HINZUFÜGEN / BEARBEITEN ====================
function openTaskModal(editTaskId = null) {
    const overlay = document.getElementById('taskModalOverlay');
    const errorEl = document.getElementById('modalTaskError');
    errorEl.classList.add('hidden');
    document.getElementById('inlineNewFolderBox').classList.add('hidden');
    document.getElementById('newFolderNameInput').value = '';

    populateFolderSelect();

    if (editTaskId) {
        const task = tasks.find(t => t.id === editTaskId);
        if (!task) return;
        document.getElementById('taskModalHeading').innerText = 'Aufgabe bearbeiten';
        document.getElementById('modalTaskSubmitBtn').innerText = 'Änderungen speichern';
        document.getElementById('modalEditTaskId').value = task.id;
        document.getElementById('modalTaskTitle').value = task.title;
        document.getElementById('modalTaskDate').value = task.date || activeDate;
        document.getElementById('modalTaskTimeStart').value = task.timeStart || '';
        document.getElementById('modalTaskTimeEnd').value = task.timeEnd || '';
        document.getElementById('modalTaskFolder').value = task.folder || 'Allgemein';
        document.getElementById('modalTaskNote').value = task.note || '';
    } else {
        document.getElementById('taskModalHeading').innerText = 'Neue Aufgabe hinzufügen';
        document.getElementById('modalTaskSubmitBtn').innerText = 'Aufgabe speichern';
        document.getElementById('modalEditTaskId').value = '';
        document.getElementById('modalTaskTitle').value = '';
        // Datum steht automatisch auf dem aktuellen/aktiven Datum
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

function closeTaskModal() {
    document.getElementById('taskModalOverlay').classList.add('hidden');
}

function closeTaskModalOnBg(event) {
    if (event.target.id === 'taskModalOverlay') {
        closeTaskModal();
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
    const date = document.getElementById('modalTaskDate').value || getTodayISO();
    const timeStart = document.getElementById('modalTaskTimeStart').value;
    const timeEnd = document.getElementById('modalTaskTimeEnd').value;
    const folder = document.getElementById('modalTaskFolder').value || 'Allgemein';
    const note = document.getElementById('modalTaskNote').value.trim();

    if (!title) {
        showError(errorEl, 'Bitte gib einen Namen für die Aufgabe ein.');
        return;
    }
    if (timeStart && timeEnd && timeEnd <= timeStart) {
        showError(errorEl, 'Die Endzeit muss nach der Startzeit liegen.');
        return;
    }

    if (editId) {
        tasks = tasks.map(t => t.id === Number(editId)
            ? { ...t, title, date, timeStart, timeEnd, folder, note }
            : t
        );
    } else {
        tasks.unshift({
            id: Date.now(),
            title,
            date,
            timeStart,
            timeEnd,
            folder,
            note,
            done: false
        });
    }

    closeTaskModal();
    saveAndRenderAllTasks();
}

// ==================== HAUPTSCREEN: DATUM, ZEITBLÖCKE & DASHBOARD ====================
function setActiveDate(isoDate) {
    if (!isoDate) return;
    activeDate = isoDate;
    document.getElementById('activeDatePicker').value = activeDate;
    resetBlockForm();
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

    renderTimeBlocks();
    renderDashboardTasks();
    renderDayNotes();
    updateDailyGoalProgress();
}

function renderTimeBlocks() {
    const container = document.getElementById('todayTimeline');
    const blocks = (dayBlocksMap[activeDate] || []).sort((a, b) => a.start.localeCompare(b.start));
    container.innerHTML = '';

    if (blocks.length === 0) {
        container.innerHTML = '<p style="font-size: 13px; color: var(--text-muted); margin-bottom: 8px;">Noch keine Zeitblöcke für diesen Tag geplant.</p>';
        return;
    }

    blocks.forEach(block => {
        const row = document.createElement('div');
        row.className = 'timeline-row';
        row.innerHTML = `
            <div class="time-range-badge">
                <span>${block.start}</span>
                <span>bis ${block.end}</span>
            </div>
            <div class="event-card ${block.done ? 'is-done' : ''}">
                <label class="event-left">
                    <input type="checkbox" ${block.done ? 'checked' : ''} onchange="toggleTimeBlock(${block.id})">
                    <span class="event-title">${escapeHtml(block.title)}</span>
                </label>
                <div class="event-actions">
                    <button type="button" class="mini-action-btn" onclick="editTimeBlock(${block.id})" title="Bearbeiten">
                        <i data-lucide="pencil"></i>
                    </button>
                    <button type="button" class="mini-action-btn danger" onclick="deleteTimeBlock(${block.id})" title="Löschen">
                        <i data-lucide="trash-2"></i>
                    </button>
                </div>
            </div>
        `;
        container.appendChild(row);
    });
    if (window.lucide) lucide.createIcons();
}

function saveTimeBlock(event) {
    event.preventDefault();
    const start = document.getElementById('blockStart').value;
    const end = document.getElementById('blockEnd').value;
    const title = document.getElementById('blockTitle').value.trim();
    const editId = document.getElementById('editBlockId').value;
    const errorEl = document.getElementById('blockError');

    if (!start || !end) {
        showError(errorEl, 'Bitte Start- und Endzeit (Von / Bis) auswählen.');
        return;
    }
    if (end <= start) {
        showError(errorEl, 'Die Endzeit („Bis“) muss nach der Startzeit („Von“) liegen.');
        return;
    }
    if (!title) {
        showError(errorEl, 'Bitte gib eine Aktivität ein.');
        return;
    }

    errorEl.classList.add('hidden');
    if (!dayBlocksMap[activeDate]) dayBlocksMap[activeDate] = [];

    if (editId) {
        dayBlocksMap[activeDate] = dayBlocksMap[activeDate].map(b =>
            b.id === Number(editId) ? { ...b, start, end, title } : b
        );
    } else {
        dayBlocksMap[activeDate].push({ id: Date.now(), start, end, title, done: false });
    }

    localStorage.setItem('myday_day_blocks', JSON.stringify(dayBlocksMap));
    resetBlockForm();
    renderTimeBlocks();
}

function editTimeBlock(id) {
    const block = (dayBlocksMap[activeDate] || []).find(b => b.id === id);
    if (!block) return;

    document.getElementById('editBlockId').value = block.id;
    document.getElementById('blockStart').value = block.start;
    document.getElementById('blockEnd').value = block.end;
    document.getElementById('blockTitle').value = block.title;
    document.getElementById('saveBlockBtn').innerHTML = '<i data-lucide="check"></i> Änderung speichern';
    document.getElementById('cancelEditBlockBtn').classList.remove('hidden');
    if (window.lucide) lucide.createIcons();
}

function resetBlockForm() {
    document.getElementById('editBlockId').value = '';
    document.getElementById('blockTitle').value = '';
    document.getElementById('blockError').classList.add('hidden');
    document.getElementById('saveBlockBtn').innerHTML = '<i data-lucide="plus"></i> Zeitblock speichern';
    document.getElementById('cancelEditBlockBtn').classList.add('hidden');
    if (window.lucide) lucide.createIcons();
}

function toggleTimeBlock(id) {
    if (!dayBlocksMap[activeDate]) return;
    dayBlocksMap[activeDate] = dayBlocksMap[activeDate].map(b =>
        b.id === id ? { ...b, done: !b.done } : b
    );
    localStorage.setItem('myday_day_blocks', JSON.stringify(dayBlocksMap));
    renderTimeBlocks();
}

function deleteTimeBlock(id) {
    if (!dayBlocksMap[activeDate]) return;
    dayBlocksMap[activeDate] = dayBlocksMap[activeDate].filter(b => b.id !== id);
    localStorage.setItem('myday_day_blocks', JSON.stringify(dayBlocksMap));
    renderTimeBlocks();
}

function autoGenerateDayPlan() {
    const openTasks = tasks.filter(t => t.date === activeDate && !t.done);
    const generated = [
        { id: Date.now() + 1, start: '08:00', end: '13:15', title: 'Unterricht', done: false }
    ];

    let hour = 14;
    let minute = 0;

    if (openTasks.length === 0) {
        generated.push({ id: Date.now() + 2, start: '14:30', end: '15:15', title: 'Freie Zeit / Wiederholung', done: false });
    } else {
        openTasks.forEach((task, idx) => {
            const start = task.timeStart || `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
            minute += 45;
            if (minute >= 60) { hour++; minute -= 60; }
            const end = task.timeEnd || `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

            generated.push({ id: Date.now() + 10 + idx, start, end, title: `[${task.folder}] ${task.title}`, done: false });
            minute += 15;
            if (minute >= 60) { hour++; minute -= 60; }
        });
    }

    dayBlocksMap[activeDate] = generated;
    localStorage.setItem('myday_day_blocks', JSON.stringify(dayBlocksMap));
    renderTimeBlocks();
}

// Aufgaben-Karte HTML-Generator (mit Ordner, Uhrzeit & Notiz)
function createTaskCardElement(task, showDateTag = false) {
    const div = document.createElement('div');
    div.className = 'task-item';

    const timeLabel = task.timeStart
        ? (task.timeEnd ? `${task.timeStart} – ${task.timeEnd}` : `ab ${task.timeStart}`)
        : '';

    div.innerHTML = `
        <div class="task-top-row">
            <label class="task-check-area">
                <input type="checkbox" ${task.done ? 'checked' : ''} onchange="toggleTask(${task.id})">
                <span class="task-text ${task.done ? 'completed' : ''}">${escapeHtml(task.title)}</span>
            </label>
            <div class="task-actions">
                ${showDateTag && task.date ? `<span class="meta-tag">${task.date}</span>` : ''}
                ${timeLabel ? `<span class="meta-tag">🕒 ${timeLabel}</span>` : ''}
                <span class="subject-badge"><i data-lucide="folder"></i> ${escapeHtml(task.folder || 'Allgemein')}</span>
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
    const dayTasks = tasks.filter(t => t.date === activeDate);
    listEl.innerHTML = '';

    if (dayTasks.length === 0) {
        listEl.innerHTML = '<p style="font-size: 13px; color: var(--text-muted);">Keine Aufgaben für dieses Datum. Klicke oben auf „Neue Aufgabe“.</p>';
        return;
    }

    dayTasks.forEach(task => {
        listEl.appendChild(createTaskCardElement(task, false));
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
    localStorage.setItem('myday_day_notes', JSON.stringify(dayNotesMap));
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
        const hasTasks = tasks.some(t => t.date === iso);
        const hasBlocks = (dayBlocksMap[iso] && dayBlocksMap[iso].length > 0);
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
                ${hasBlocks ? '<i class="legend-dot has-blocks"></i>' : ''}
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

    const dayTasks = tasks.filter(t => t.date === calSelectedDate);
    const dayBlocks = (dayBlocksMap[calSelectedDate] || []).sort((a, b) => a.start.localeCompare(b.start));
    const dayNote = dayNotesMap[calSelectedDate] || '';

    let html = `<div class="cal-detail-section"><h5>Zeitplan (${dayBlocks.length})</h5>`;
    if (dayBlocks.length === 0) {
        html += `<p style="color: var(--text-muted);">Keine Zeitblöcke gespeichert.</p>`;
    } else {
        html += `<ul class="cal-detail-list">` + dayBlocks.map(b =>
            `<li><strong>${b.start} – ${b.end}:</strong> ${escapeHtml(b.title)} ${b.done ? '✓' : ''}</li>`
        ).join('') + `</ul>`;
    }
    html += `</div>`;

    html += `<div class="cal-detail-section"><h5>Aufgaben (${dayTasks.length})</h5>`;
    if (dayTasks.length === 0) {
        html += `<p style="color: var(--text-muted);">Keine Aufgaben für diesen Tag.</p>`;
    } else {
        html += `<ul class="cal-detail-list">` + dayTasks.map(t =>
            `<li>${t.done ? '✅' : '⬜'} <strong>[${escapeHtml(t.folder)}]</strong> ${escapeHtml(t.title)} ${t.timeStart ? `(${t.timeStart})` : ''}</li>`
        ).join('') + `</ul>`;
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

// ==================== ALLE AUFGABEN & ORDNER-FILTER ====================
function renderTasks() {
    const listEl = document.getElementById('taskList');
    listEl.innerHTML = '';

    const visibleTasks = tasks.filter(task => {
        const matchesFolder = (selectedFolderFilter === 'ALL') || (task.folder === selectedFolderFilter);
        const matchesStatus =
            (currentTaskFilter === 'open' && !task.done) ||
            (currentTaskFilter === 'done' && task.done) ||
            (currentTaskFilter === 'all');
        return matchesFolder && matchesStatus;
    });

    if (visibleTasks.length === 0) {
        listEl.innerHTML = '<p style="font-size: 13px; color: var(--text-muted); padding: 12px;">Keine Aufgaben in diesem Ordner/Filter vorhanden.</p>';
    } else {
        visibleTasks.forEach(task => {
            listEl.appendChild(createTaskCardElement(task, true));
        });
    }

    updateDailyGoalProgress();
    renderFoldersUI();
    if (window.lucide) lucide.createIcons();
}

function updateDailyGoalProgress() {
    const dayTasks = tasks.filter(t => t.date === activeDate);
    const doneCount = dayTasks.filter(t => t.done).length;
    const goal = (currentUser && currentUser.dailyTarget) ? currentUser.dailyTarget : 3;
    const percent = Math.min(100, Math.round((doneCount / goal) * 100));

    document.getElementById('progressFill').style.width = `${percent}%`;
    document.getElementById('targetStatus').innerText = `${doneCount} / ${goal}`;
    document.getElementById('targetSubText').innerText = `${goal} Aufgaben erledigen (${percent}%)`;
}

function toggleTask(id) {
    tasks = tasks.map(t => t.id === id ? { ...t, done: !t.done } : t);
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
    localStorage.setItem('myday_tasks_v3', JSON.stringify(tasks));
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
                    contents: [{ parts: [{ text: `Du bist ein freundlicher Lernassistent. Erkläre kurz und strukturiert auf Deutsch: ${question}` }] }]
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
