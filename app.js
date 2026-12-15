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

// ==================== ZUSTAND & DATENSTRUKTUR (NACH DATUM ORGANISIERT) ====================
let authMode = 'login';
let currentUser = JSON.parse(localStorage.getItem('myday_current_user')) || null;

let activeDate = getTodayISO();
let calViewYear = new Date().getFullYear();
let calViewMonth = new Date().getMonth(); // 0 - 11
let calSelectedDate = activeDate;

// Aufgaben mit Datumszuordnung (YYYY-MM-DD)
let tasks = JSON.parse(localStorage.getItem('myday_tasks_v2')) || [
    { id: 1, date: getTodayISO(), title: 'Mathe: Aufgaben 3–7 bearbeiten', subject: 'Mathe', done: false },
    { id: 2, date: getTodayISO(), title: 'Deutsch: Sachtextanalyse gliedern', subject: 'Deutsch', done: true },
    { id: 3, date: getTodayISO(), title: 'Englisch: Vokabeln Unit 4', subject: 'Englisch', done: false }
];

// Zeitblöcke pro Datum: { "2026-12-15": [ { id, start, end, title, done } ] }
let dayBlocksMap = JSON.parse(localStorage.getItem('myday_day_blocks')) || {
    [getTodayISO()]: [
        { id: 101, start: '08:00', end: '13:15', title: 'Unterricht (Schule)', done: true },
        { id: 102, start: '14:00', end: '14:45', title: 'Mathe lernen', done: false },
        { id: 103, start: '15:00', end: '16:00', title: 'Hausaufgaben erledigen', done: false }
    ]
};

// Tagesnotizen pro Datum: { "2026-12-15": "Wichtige Formeln wiederholen..." }
let dayNotesMap = JSON.parse(localStorage.getItem('myday_day_notes')) || {
    [getTodayISO()]: 'Fokus heute auf Mathe-Übungen und Vokabeln legen.'
};

let currentTaskFilter = 'all';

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
    document.getElementById('taskDateInput').value = activeDate;

    syncUserUI();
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
    if (window.lucide) lucide.createIcons();
}

// ==================== HAUPTSCREEN: DATUM, ZEITBLÖCKE, AUFGABEN & NOTES ====================
function setActiveDate(isoDate) {
    if (!isoDate) return;
    activeDate = isoDate;
    document.getElementById('activeDatePicker').value = activeDate;
    document.getElementById('taskDateInput').value = activeDate;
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

// Zeitblöcke (Von - Bis) rendern & bearbeiten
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
        showError(errorEl, 'Bitte gib eine Aktivität oder ein Fach ein.');
        return;
    }

    errorEl.classList.add('hidden');
    if (!dayBlocksMap[activeDate]) dayBlocksMap[activeDate] = [];

    if (editId) {
        dayBlocksMap[activeDate] = dayBlocksMap[activeDate].map(b =>
            b.id === Number(editId) ? { ...b, start, end, title } : b
        );
    } else {
        dayBlocksMap[activeDate].push({
            id: Date.now(),
            start,
            end,
            title,
            done: false
        });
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
        generated.push({ id: Date.now() + 2, start: '14:30', end: '15:15', title: 'Freie Lernzeit / Wiederholung', done: false });
    } else {
        openTasks.forEach((task, idx) => {
            const start = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
            minute += 45;
            if (minute >= 60) { hour++; minute -= 60; }
            const end = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

            generated.push({ id: Date.now() + 10 + idx, start, end, title: task.title, done: false });

            // 15 Min Pause einbauen
            minute += 15;
            if (minute >= 60) { hour++; minute -= 60; }
        });
    }

    dayBlocksMap[activeDate] = generated;
    localStorage.setItem('myday_day_blocks', JSON.stringify(dayBlocksMap));
    renderTimeBlocks();
}

// Tages-Aufgaben auf dem Hauptscreen
function renderDashboardTasks() {
    const listEl = document.getElementById('todayTasksQuickList');
    const dayTasks = tasks.filter(t => t.date === activeDate);
    listEl.innerHTML = '';

    if (dayTasks.length === 0) {
        listEl.innerHTML = '<p style="font-size: 13px; color: var(--text-muted);">Keine Aufgaben für dieses Datum eingetragen.</p>';
        return;
    }

    dayTasks.forEach(task => {
        const div = document.createElement('div');
        div.className = 'task-item';
        div.innerHTML = `
            <label class="task-check-area">
                <input type="checkbox" ${task.done ? 'checked' : ''} onchange="toggleTask(${task.id})">
                <span class="task-text ${task.done ? 'completed' : ''}">${escapeHtml(task.title)}</span>
            </label>
            <div class="task-actions">
                <span class="subject-badge">${task.subject}</span>
                <button type="button" class="mini-action-btn" onclick="editTaskTitle(${task.id})" title="Bearbeiten">
                    <i data-lucide="pencil"></i>
                </button>
                <button type="button" class="delete-btn" onclick="deleteTask(${task.id})" title="Löschen">
                    <i data-lucide="trash-2"></i>
                </button>
            </div>
        `;
        listEl.appendChild(div);
    });
    if (window.lucide) lucide.createIcons();
}

function addQuickDashboardTask(event) {
    event.preventDefault();
    const input = document.getElementById('quickDashTaskInput');
    const subject = document.getElementById('quickDashTaskSubject').value;
    const title = input.value.trim();
    if (!title) return;

    tasks.unshift({ id: Date.now(), date: activeDate, title, subject, done: false });
    input.value = '';
    saveAndRenderAllTasks();
}

// Tagesnotizen (Notes)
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

// ==================== VOLLSTÄNDIGER KALENDER (ALLE JAHRE & RÜCKBLICK) ====================
function initCalendarSelectors() {
    const monthSelect = document.getElementById('calMonthSelect');
    const yearSelect = document.getElementById('calYearSelect');
    const months = [
        'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
        'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
    ];

    monthSelect.innerHTML = months.map((m, idx) => `<option value="${idx}">${m}</option>`).join('');

    // Jahre von 2020 bis 2035 für volle Rückblicke und Zukunftsplanung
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
    // Montag = 0 ... Sonntag = 6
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

    let html = '';

    // Zeitplan-Rückblick
    html += `<div class="cal-detail-section"><h5>Zeitplan (${dayBlocks.length})</h5>`;
    if (dayBlocks.length === 0) {
        html += `<p style="color: var(--text-muted);">Keine Zeitblöcke gespeichert.</p>`;
    } else {
        html += `<ul class="cal-detail-list">` + dayBlocks.map(b =>
            `<li><strong>${b.start} – ${b.end}:</strong> ${escapeHtml(b.title)} ${b.done ? '✓' : ''}</li>`
        ).join('') + `</ul>`;
    }
    html += `</div>`;

    // Aufgaben-Rückblick
    html += `<div class="cal-detail-section"><h5>Aufgaben (${dayTasks.length})</h5>`;
    if (dayTasks.length === 0) {
        html += `<p style="color: var(--text-muted);">Keine Aufgaben für diesen Tag.</p>`;
    } else {
        html += `<ul class="cal-detail-list">` + dayTasks.map(t =>
            `<li>${t.done ? '✅' : '⬜'} <strong>[${t.subject}]</strong> ${escapeHtml(t.title)}</li>`
        ).join('') + `</ul>`;
    }
    html += `</div>`;

    // Notiz-Rückblick
    html += `<div class="cal-detail-section"><h5>Notizen</h5>`;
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

// ==================== ALLE AUFGABEN & FORTSCHRITT ====================
function renderTasks() {
    const listEl = document.getElementById('taskList');
    listEl.innerHTML = '';

    const visibleTasks = tasks.filter(task => {
        if (currentTaskFilter === 'open') return !task.done;
        if (currentTaskFilter === 'done') return task.done;
        return true;
    });

    visibleTasks.forEach(task => {
        const div = document.createElement('div');
        div.className = 'task-item';
        div.innerHTML = `
            <label class="task-check-area">
                <input type="checkbox" ${task.done ? 'checked' : ''} onchange="toggleTask(${task.id})">
                <span class="task-text ${task.done ? 'completed' : ''}">${escapeHtml(task.title)}</span>
            </label>
            <div class="task-actions">
                <span class="date-tag">${task.date || ''}</span>
                <span class="subject-badge">${task.subject}</span>
                <button type="button" class="mini-action-btn" onclick="editTaskTitle(${task.id})" title="Bearbeiten">
                    <i data-lucide="pencil"></i>
                </button>
                <button type="button" class="delete-btn" onclick="deleteTask(${task.id})" title="Löschen">
                    <i data-lucide="trash-2"></i>
                </button>
            </div>
        `;
        listEl.appendChild(div);
    });

    updateDailyGoalProgress();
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

function addTask(event) {
    event.preventDefault();
    const input = document.getElementById('taskInput');
    const dateVal = document.getElementById('taskDateInput').value || activeDate;
    const subject = document.getElementById('taskSubject').value;
    const errorEl = document.getElementById('taskError');
    const title = input.value.trim();

    if (!title) {
        showError(errorEl, 'Bitte gib eine Aufgabe ein, bevor du speicherst.');
        return;
    }

    errorEl.classList.add('hidden');
    tasks.unshift({ id: Date.now(), date: dateVal, title, subject, done: false });
    input.value = '';
    saveAndRenderAllTasks();
}

function editTaskTitle(id) {
    const task = tasks.find(t => t.id === id);
    if (!task) return;
    const updated = prompt('Aufgabe bearbeiten:', task.title);
    if (updated !== null && updated.trim().length > 0) {
        task.title = updated.trim();
        saveAndRenderAllTasks();
    }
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
    localStorage.setItem('myday_tasks_v2', JSON.stringify(tasks));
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
                    contents: [{ parts: [{ text: `Du bist ein freundlicher Lernassistent für Schüler. Erkläre kurz und strukturiert auf Deutsch: ${question}` }] }]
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
    return '<strong>Schritt-für-Schritt-Plan:</strong><br>1. Aufgabenstellung genau lesen und Schlüsselwörter markieren.<br>2. In kleine Teilaufgaben zerlegen.<br>3. Lösung überprüfen. <em>(Für freie KI-Antworten kannst du im Profil einen Gemini API-Key hinterlegen.)</em>';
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
