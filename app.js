// ==================== SERVICE WORKER REGISTRIERUNG (PWA) ====================
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch((err) => {
            console.log('Service Worker Hinweis:', err);
        });
    });
}

// ==================== ZUSTAND & DATENSTRUKTUR ====================
let authMode = 'login'; // 'login' oder 'register'
let currentUser = JSON.parse(localStorage.getItem('myday_current_user')) || null;

// Standard-Beispieldaten beim ersten Start
let tasks = JSON.parse(localStorage.getItem('myday_tasks')) || [
    { id: 1, title: 'Mathe: Aufgaben 3–7 bearbeiten', subject: 'Mathe', done: false },
    { id: 2, title: 'Deutsch: Sachtextanalyse gliedern', subject: 'Deutsch', done: true },
    { id: 3, title: 'Englisch: Vokabeln Unit 4', subject: 'Englisch', done: false }
];

let todaySchedule = JSON.parse(localStorage.getItem('myday_today')) || [
    { time: '08:00', title: 'Unterricht', icon: 'school', duration: '', isBreak: false },
    { time: '14:30', title: 'Mathe lernen', icon: 'book-open', duration: '45 Min', isBreak: false },
    { time: '15:15', title: 'Erholungspause', icon: 'coffee', duration: '15 Min', isBreak: true },
    { time: '16:00', title: 'Hausaufgaben', icon: 'check-square', duration: '1 Std', isBreak: false }
];

let weekSchedule = JSON.parse(localStorage.getItem('myday_week')) || {
    Mo: [{ time: '08:00', title: 'Schule' }, { time: '14:30', title: 'Mathe lernen' }],
    Di: [{ time: '08:00', title: 'Schule' }, { time: '16:00', title: 'Deutsch Lektüre' }],
    Mi: [{ time: '08:00', title: 'Schule' }],
    Do: [{ time: '08:00', title: 'Schule' }],
    Fr: [{ time: '08:00', title: 'Schule' }],
    Sa: [{ time: '11:00', title: 'Wochenziele überprüfen' }],
    So: [{ time: '17:00', title: 'Wochenplanung erstellen' }]
};

let currentTaskFilter = 'all';
let selectedWeekDay = 'Mo';

// ==================== INITIALISIERUNG ====================
document.addEventListener('DOMContentLoaded', () => {
    // Dark Mode laden
    const darkMode = localStorage.getItem('myday_darkmode') === 'true';
    if (darkMode) {
        document.body.classList.add('dark-mode');
        const toggle = document.getElementById('darkModeSwitch');
        if (toggle) toggle.checked = true;
    }

    // Prüfen, ob ein Nutzer angemeldet ist
    if (currentUser) {
        showMainApp();
    } else {
        document.getElementById('authView').classList.remove('hidden');
        document.getElementById('mainApp').classList.add('hidden');
    }

    if (window.lucide) {
        lucide.createIcons();
    }
});

// ==================== AUTHENTIFIZIERUNG & EINGABEPRÜFUNG ====================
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

    // Validierung der Eingaben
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
        const exists = users.some(u => u.email === email);
        if (exists) {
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
    currentUser = {
        name: 'Max',
        email: 'max.schueler@schule.de',
        dailyTarget: 3
    };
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

    // Datum & Begrüßung setzen
    const today = new Date();
    const dateOptions = { day: 'numeric', month: 'long' };
    document.getElementById('todayDateLabel').innerText = `Heute – ${today.toLocaleDateString('de-DE', dateOptions)}`;

    syncUserUI();
    renderTodayTimeline();
    renderTasks();
    renderWeekTimeline();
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

    const savedKey = localStorage.getItem('myday_gemini_key') || '';
    document.getElementById('geminiKeyInput').value = savedKey;
}

function updateUserProfile() {
    const newName = document.getElementById('settingNameInput').value.trim();
    const newTarget = parseInt(document.getElementById('settingTargetInput').value, 10);

    if (newName.length >= 2) currentUser.name = newName;
    if (newTarget >= 1 && newTarget <= 15) currentUser.dailyTarget = newTarget;

    localStorage.setItem('myday_current_user', JSON.stringify(currentUser));
    syncUserUI();
    renderTasks();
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
    if (window.lucide) lucide.createIcons();
}

// ==================== TAGESÜBERSICHT & AUTO-PLANER ====================
function renderTodayTimeline() {
    const container = document.getElementById('todayTimeline');
    container.innerHTML = '';

    todaySchedule.forEach(item => {
        const row = document.createElement('div');
        row.className = 'timeline-row';
        row.innerHTML = `
            <span class="time-label">${item.time}</span>
            <div class="event-card ${item.isBreak ? 'is-break' : ''}">
                <div class="event-left">
                    <i data-lucide="${item.icon || 'clock'}"></i>
                    <span>${item.title}</span>
                </div>
                ${item.duration ? `<span class="duration-badge">${item.duration}</span>` : ''}
            </div>
        `;
        container.appendChild(row);
    });
    if (window.lucide) lucide.createIcons();
}

function autoGenerateDayPlan() {
    const openTasks = tasks.filter(t => !t.done);
    const generated = [
        { time: '08:00', title: 'Unterricht', icon: 'school', duration: '', isBreak: false }
    ];

    let hour = 14;
    let minute = 0;

    if (openTasks.length === 0) {
        generated.push({ time: '14:30', title: 'Alle Aufgaben erledigt', icon: 'check-circle', duration: 'Freizeit', isBreak: true });
    } else {
        openTasks.forEach(task => {
            const start = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
            generated.push({ time: start, title: task.title, icon: 'book-open', duration: '45 Min', isBreak: false });

            minute += 45;
            if (minute >= 60) { hour++; minute -= 60; }

            const breakTime = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
            generated.push({ time: breakTime, title: 'Erholungspause', icon: 'coffee', duration: '15 Min', isBreak: true });

            minute += 15;
            if (minute >= 60) { hour++; minute -= 60; }
        });
    }

    todaySchedule = generated;
    localStorage.setItem('myday_today', JSON.stringify(todaySchedule));
    renderTodayTimeline();
}

// ==================== WOCHENPLAN ====================
function selectDay(dayKey, btnEl) {
    selectedWeekDay = dayKey;
    document.querySelectorAll('.day-pill').forEach(p => p.classList.remove('active'));
    btnEl.classList.add('active');

    const fullNames = { Mo: 'Montag', Di: 'Dienstag', Mi: 'Mittwoch', Do: 'Donnerstag', Fr: 'Freitag', Sa: 'Samstag', So: 'Sonntag' };
    document.getElementById('selectedDayTitle').innerText = fullNames[dayKey];
    renderWeekTimeline();
}

function renderWeekTimeline() {
    const container = document.getElementById('weekTimeline');
    const items = weekSchedule[selectedWeekDay] || [];
    container.innerHTML = '';

    if (items.length === 0) {
        container.innerHTML = '<p style="font-size: 13px; color: var(--text-muted);">Keine Einträge für diesen Tag.</p>';
        return;
    }

    items.sort((a, b) => a.time.localeCompare(b.time)).forEach(item => {
        container.innerHTML += `
            <div class="timeline-row">
                <span class="time-label">${item.time}</span>
                <div class="event-card">
                    <div class="event-left">
                        <i data-lucide="calendar"></i>
                        <span>${item.title}</span>
                    </div>
                </div>
            </div>
        `;
    });
    if (window.lucide) lucide.createIcons();
}

function addWeekEvent(event) {
    event.preventDefault();
    const time = document.getElementById('planTime').value;
    const title = document.getElementById('planTitle').value.trim();
    const errorEl = document.getElementById('planError');

    if (!title) {
        showError(errorEl, 'Bitte gib eine Bezeichnung für den Termin ein.');
        return;
    }

    errorEl.classList.add('hidden');
    weekSchedule[selectedWeekDay].push({ time, title });
    localStorage.setItem('myday_week', JSON.stringify(weekSchedule));
    document.getElementById('planTitle').value = '';
    renderWeekTimeline();
}

// ==================== AUFGABEN & FORTSCHRITT ====================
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
                <span class="task-text ${task.done ? 'completed' : ''}">${task.title}</span>
            </label>
            <div class="task-actions">
                <span class="subject-badge">${task.subject}</span>
                <button class="delete-btn" onclick="deleteTask(${task.id})" title="Löschen">
                    <i data-lucide="trash-2"></i>
                </button>
            </div>
        `;
        listEl.appendChild(div);
    });

    // Tagesziel Fortschritt berechnen
    const doneCount = tasks.filter(t => t.done).length;
    const goal = (currentUser && currentUser.dailyTarget) ? currentUser.dailyTarget : 3;
    const percent = Math.min(100, Math.round((doneCount / goal) * 100));

    document.getElementById('progressFill').style.width = `${percent}%`;
    document.getElementById('targetStatus').innerText = `${doneCount} / ${goal}`;
    document.getElementById('targetSubText').innerText = `${goal} Aufgaben erledigen (${percent}%)`;

    if (window.lucide) lucide.createIcons();
}

function addTask(event) {
    event.preventDefault();
    const input = document.getElementById('taskInput');
    const subject = document.getElementById('taskSubject').value;
    const errorEl = document.getElementById('taskError');
    const title = input.value.trim();

    if (!title) {
        showError(errorEl, 'Bitte gib eine Aufgabe ein, bevor du speicherst.');
        return;
    }

    errorEl.classList.add('hidden');
    tasks.unshift({ id: Date.now(), title, subject, done: false });
    input.value = '';
    saveAndRenderTasks();
}

function toggleTask(id) {
    tasks = tasks.map(t => t.id === id ? { ...t, done: !t.done } : t);
    saveAndRenderTasks();
}

function deleteTask(id) {
    tasks = tasks.filter(t => t.id !== id);
    saveAndRenderTasks();
}

function setTaskFilter(filter, btnEl) {
    currentTaskFilter = filter;
    document.querySelectorAll('.filter-pill').forEach(p => p.classList.remove('active'));
    btnEl.classList.add('active');
    renderTasks();
}

function saveAndRenderTasks() {
    localStorage.setItem('myday_tasks', JSON.stringify(tasks));
    renderTasks();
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
        new Notification(title, { body, icon: './icon.png' });
    }
}

// ==================== KI-LERNHILFE (GEMINI API + OFFLINE FALLBACK) ====================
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
        // Echte Gemini API Anfrage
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
        // Offline / Lokaler Lernassistent (damit die App auch ohne Internet & Key funktioniert)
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
