/* ==========================================================================
   HROS — Enhanced AI Assistant JavaScript
   Features: Markdown rendering, typing indicator, suggestion chips,
             copy button, feedback (thumbs), regenerate, voice input,
             char counter, keyboard shortcuts, toast notifications,
             multi-turn history, soft-delete conversations
   ========================================================================== */

/* --------------------------------------------------------------------------
   Utility: HTTP helpers
   -------------------------------------------------------------------------- */
async function sendJSON(url, data) {
    const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(data),
    });
    const result = await response.json().catch(() => ({ detail: "Invalid server response" }));
    if (!response.ok) {
        throw new Error(
            typeof result.detail === "string"
                ? result.detail
                : JSON.stringify(result.detail || "Request failed")
        );
    }
    return result;
}

/* --------------------------------------------------------------------------
   Utility: Simple markdown renderer
   Supports: **bold**, *italic*, `code`, ```code blocks```,
             - bullet lists, numbered lists, > blockquotes
   -------------------------------------------------------------------------- */
function renderMarkdown(text) {
    if (!text) return "";
    let html = escapeHtml(text);

    // Fenced code blocks (```...```)
    html = html.replace(/```([\s\S]*?)```/g, (_, code) =>
        `<pre class="hros-code-block"><code>${code.trim()}</code></pre>`
    );
    // Inline code
    html = html.replace(/`([^`]+)`/g, "<code class='hros-inline-code'>$1</code>");
    // Bold
    html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    // Italic
    html = html.replace(/\*(.+?)\*/g, "<em>$1</em>");
    // Blockquote
    html = html.replace(/^&gt; (.+)$/gm, "<blockquote>$1</blockquote>");
    // Bullet lists
    html = html.replace(/((?:^- .+\n?)+)/gm, (block) => {
        const items = block
            .trim()
            .split("\n")
            .map((line) => `<li>${line.replace(/^- /, "")}</li>`)
            .join("");
        return `<ul>${items}</ul>`;
    });
    // Numbered lists
    html = html.replace(/((?:^\d+\. .+\n?)+)/gm, (block) => {
        const items = block
            .trim()
            .split("\n")
            .map((line) => `<li>${line.replace(/^\d+\. /, "")}</li>`)
            .join("");
        return `<ol>${items}</ol>`;
    });
    // Line breaks
    html = html.replace(/\n/g, "<br>");

    return html;
}

function escapeHtml(str) {
    return str
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function readableText(value) {
    if (typeof value === "string") return value;
    if (value == null) return "I couldn't generate a response. Please try again.";
    if (typeof value === "object")
        return value.reply || value.message || value.answer || value.content || value.response || JSON.stringify(value, null, 2);
    return String(value);
}

/* --------------------------------------------------------------------------
   Utility: Toast notifications
   -------------------------------------------------------------------------- */
function showToast(message, type = "info") {
    let container = document.getElementById("hrosToastContainer");
    if (!container) {
        container = document.createElement("div");
        container.id = "hrosToastContainer";
        container.className = "hros-toast-container";
        document.body.appendChild(container);
    }
    const toast = document.createElement("div");
    toast.className = `hros-toast hros-toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.classList.add("hros-toast-visible"), 10);
    setTimeout(() => {
        toast.classList.remove("hros-toast-visible");
        setTimeout(() => toast.remove(), 300);
    }, 2800);
}

/* --------------------------------------------------------------------------
   Support form & priority mapping
   -------------------------------------------------------------------------- */
const priorityMap = {
    'low': 'low',
    'normal': 'normal',
    'high': 'high',
    'urgent': 'urgent',
    '0': 'low',
    '1': 'normal',
    '2': 'high',
    '3': 'urgent'
};

function initSupportForm() {
    const supportForm = document.getElementById("supportForm");
    if (!supportForm || supportForm._initialized) return;
    supportForm._initialized = true;

    const prioritySelect = supportForm.querySelector('select[name="priority"]');
    const priorityButtons = supportForm.querySelectorAll('[data-priority], .priority-btn, .priority-badge, button[name="priority"]');

    priorityButtons.forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const raw = (btn.dataset.priority || btn.value || btn.textContent).trim().toLowerCase();
            const mapped = priorityMap[raw] || raw;
            if (prioritySelect) {
                prioritySelect.value = mapped;
                prioritySelect.dispatchEvent(new Event('change'));
            }
            priorityButtons.forEach(b => b.classList.remove('active', 'selected'));
            btn.classList.add('active', 'selected');
        });
    });

    supportForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const output = document.getElementById("supportResult");
        if (output) output.textContent = "Submitting...";
        try {
            const data = Object.fromEntries(new FormData(supportForm).entries());
            if (data.priority) {
                const p = String(data.priority).trim().toLowerCase();
                data.priority = priorityMap[p] || p;
            }
            const result = await sendJSON(
                "/api/v1/support/escalate",
                data
            );
            const displayPriority = (data.priority || result.escalation?.level || "normal").toLowerCase();
            if (output) {
                output.textContent = `Request ${result.support_request_id} created · ${displayPriority} priority.`;
            }
            supportForm.reset();
        } catch (error) {
            if (output) output.textContent = error.message;
        }
    });
}
initSupportForm();

/* --------------------------------------------------------------------------
   HROS Chatbot Assistant (Handles floating widget and standalone /chat page)
   -------------------------------------------------------------------------- */
let globalChatConvId = null;

async function sendChatMessage(msg, convId) {
    const res = await fetch('/api/v1/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ message: msg, conversation_id: convId }),
    });

    let data = null;
    try {
        data = await res.json();
    } catch (_) {
        data = null;
    }

    if (!res.ok) {
        let errorMsg = `Error ${res.status}: ${res.statusText || 'Request failed'}`;
        if (data) {
            if (typeof data.detail === 'string') {
                errorMsg = data.detail;
            } else if (Array.isArray(data.detail)) {
                errorMsg = data.detail.map(d => d.msg || (typeof d === 'object' ? JSON.stringify(d) : String(d))).join(', ');
            } else if (data.detail && typeof data.detail === 'object') {
                errorMsg = JSON.stringify(data.detail);
            } else if (typeof data.error === 'string') {
                errorMsg = data.error;
            } else if (typeof data.message === 'string') {
                errorMsg = data.message;
            }
        }
        throw new Error(errorMsg);
    }

    // Response has { reply, conversation_id }
    // Fix response field usage (use reply, not message or response)
    return {
        reply: data ? data.reply : '',
        conversation_id: data ? data.conversation_id : null,
    };
}

// Floating Chat Assistant
(function initFloatingChat() {
    const toggle    = document.getElementById('floatChatToggle');
    const windowEl  = document.getElementById('floatChatWindow');
    const closeBtn  = document.getElementById('floatChatClose');
    const chatForm  = document.getElementById('floatChatForm');
    const chatInput = document.getElementById('floatChatInput');
    const chatLog   = document.getElementById('floatChatLog');

    if (!toggle || !windowEl) return;

    let chatOpen = false;

    function openChat() {
        windowEl.hidden = false;
        chatOpen = true;
        toggle.setAttribute('aria-expanded', 'true');
        chatInput?.focus();
    }

    function closeChat() {
        windowEl.hidden = true;
        chatOpen = false;
        toggle.setAttribute('aria-expanded', 'false');
    }

    toggle.addEventListener('click', (e) => {
        e.stopPropagation();
        chatOpen ? closeChat() : openChat();
    });

    closeBtn?.addEventListener('click', closeChat);

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && chatOpen) closeChat();
    });

    windowEl.addEventListener('click', (e) => e.stopPropagation());

    function addBubble(role, text) {
        const div = document.createElement('div');
        div.className = `float-bubble float-bubble-${role === 'user' ? 'user' : 'bot'}`;
        const span = document.createElement('span');
        if (role === 'assistant') {
            span.innerHTML = renderMarkdown(text);
        } else {
            span.textContent = text;
        }
        div.appendChild(span);
        chatLog.appendChild(div);
        chatLog.scrollTop = chatLog.scrollHeight;
        return div;
    }

    function addTyping() {
        const div = document.createElement('div');
        div.className = 'float-bubble float-bubble-bot';
        div.id = 'float-typing';
        div.innerHTML = '<span class="hros-typing-indicator"><span></span><span></span><span></span></span>';
        chatLog.appendChild(div);
        chatLog.scrollTop = chatLog.scrollHeight;
        return div;
    }

    chatForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const msg = chatInput.value.trim();
        if (!msg) return;

        addBubble('user', msg);
        chatInput.value = '';
        const submitBtn = chatForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        const typingEl = addTyping();

        try {
            const data = await sendChatMessage(msg, globalChatConvId);
            typingEl.remove();
            globalChatConvId = data.conversation_id || globalChatConvId;
            addBubble('assistant', data.reply);
        } catch (err) {
            typingEl.remove();
            addBubble('assistant', err.message || 'Error occurred while contacting the assistant.');
        } finally {
            if (submitBtn) submitBtn.disabled = false;
            chatInput.focus();
        }
    });
})();

// Standalone Chat Assistant (/chat page)
(function initStandaloneChat() {
    const pageChatForm = document.getElementById('chatForm');
    const pageChatLog  = document.getElementById('chatLog');
    if (!pageChatForm || !pageChatLog) return;
    if (pageChatForm._chatInitialized) return;
    pageChatForm._chatInitialized = true;

    const chatInput = pageChatForm.querySelector('input[name="message"], textarea[name="message"], input');

    function addBubble(role, text) {
        const div = document.createElement('div');
        div.className = `bubble ${role === 'user' ? 'user' : 'assistant'}`;
        if (role === 'assistant') {
            div.innerHTML = renderMarkdown(text);
        } else {
            div.textContent = text;
        }
        pageChatLog.appendChild(div);
        pageChatLog.scrollTop = pageChatLog.scrollHeight;
        return div;
    }

    function addTyping() {
        const div = document.createElement('div');
        div.className = 'bubble assistant';
        div.id = 'page-typing';
        div.innerHTML = '<span class="hros-typing-indicator"><span></span><span></span><span></span></span>';
        pageChatLog.appendChild(div);
        pageChatLog.scrollTop = pageChatLog.scrollHeight;
        return div;
    }

    pageChatForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!chatInput) return;
        const msg = chatInput.value.trim();
        if (!msg) return;

        addBubble('user', msg);
        chatInput.value = '';
        const submitBtn = pageChatForm.querySelector('button[type="submit"], button.primary, button');
        if (submitBtn) submitBtn.disabled = true;

        const typingEl = addTyping();

        try {
            const data = await sendChatMessage(msg, globalChatConvId);
            typingEl.remove();
            globalChatConvId = data.conversation_id || globalChatConvId;
            addBubble('assistant', data.reply);
        } catch (err) {
            typingEl.remove();
            addBubble('assistant', err.message || 'Error occurred while contacting the assistant.');
        } finally {
            if (submitBtn) submitBtn.disabled = false;
            chatInput.focus();
        }
    });
})();

/* --------------------------------------------------------------------------
   Open assistant on query param (backward compat)
   -------------------------------------------------------------------------- */
if (new URLSearchParams(location.search).get('open_assistant') === '1') {
    const t = document.getElementById('floatChatToggle');
    if (t) t.click();
}

/* --------------------------------------------------------------------------
   Theme toggle — persists to localStorage
   -------------------------------------------------------------------------- */
function initThemeToggle() {
    let themeButton = document.getElementById('hrosThemeToggle');
    if (!themeButton) {
        themeButton = Array.from(document.querySelectorAll('.sidebar .logout button, .sidebar footer button, .sidebar button, button')).find(
            b => b.textContent && b.textContent.includes('Theme')
        );
    }

    const applyTheme = (isDark) => {
        if (isDark) {
            document.documentElement.classList.add('hros-dark');
            document.body.classList.add('hros-dark');
            if (themeButton) themeButton.textContent = '☀️ Light';
        } else {
            document.documentElement.classList.remove('hros-dark');
            document.body.classList.remove('hros-dark');
            if (themeButton) themeButton.textContent = '🌙 Dark';
        }
        refreshChartTheme();
    };

    // Load preference on page load
    try {
        const saved = localStorage.getItem('hros-theme') || localStorage.getItem('theme');
        if (saved === 'dark') {
            applyTheme(true);
        } else if (saved === 'light') {
            applyTheme(false);
        } else if (document.body.classList.contains('hros-dark') || document.documentElement.classList.contains('hros-dark')) {
            applyTheme(true);
        } else {
            applyTheme(false);
        }
    } catch (_) {}

    if (themeButton && !themeButton._themeInitialized) {
        themeButton._themeInitialized = true;
        themeButton.addEventListener('click', () => {
            const isDark = !document.body.classList.contains('hros-dark');
            const theme = isDark ? 'dark' : 'light';
            try {
                localStorage.setItem('hros-theme', theme);
                localStorage.setItem('theme', theme);
            } catch (_) {}
            applyTheme(isDark);
        });
    }
}
initThemeToggle();

/* --------------------------------------------------------------------------
   Apply form: prevent duplicate submission
   -------------------------------------------------------------------------- */
document.querySelectorAll('form[action*="/openings/"][action$="/apply"]').forEach((applyForm) => {
    applyForm.addEventListener("submit", () => {
        const button = applyForm.querySelector("button[type='submit']");
        if (button) {
            button.disabled = true;
            button.textContent = "Submitting...";
        }
    });
});


/* ==========================================================================
   HROS — Supplemental JS for new recruitment pages
   ========================================================================== */

/* --------------------------------------------------------------------------
   Active nav link highlighting
   -------------------------------------------------------------------------- */
(function highlightActiveNav() {
    const path = window.location.pathname;
    document.querySelectorAll('.sidebar nav a').forEach(a => {
        const href = a.getAttribute('href');
        if (!href || href === '#') return;
        const isActive = path === href || (href !== '/' && path.startsWith(href));
        if (isActive) a.classList.add('active');
    });
})();

/* --------------------------------------------------------------------------
   Confirm dialog helper
   -------------------------------------------------------------------------- */
function confirmDialog(message, onConfirm) {
    const overlay = document.getElementById('hros-modal-overlay');
    const msgEl = document.getElementById('hros-modal-message');
    const confirmBtn = document.getElementById('hros-modal-confirm');
    const cancelBtn = document.getElementById('hros-modal-cancel');
    if (!overlay) { if (confirm(message)) onConfirm(); return; }
    msgEl.textContent = message;
    overlay.style.display = 'flex';
    const cleanup = () => { overlay.style.display = 'none'; };
    const handleConfirm = () => { cleanup(); onConfirm(); confirmBtn.removeEventListener('click', handleConfirm); cancelBtn.removeEventListener('click', handleCancel); };
    const handleCancel = () => { cleanup(); confirmBtn.removeEventListener('click', handleConfirm); cancelBtn.removeEventListener('click', handleCancel); };
    confirmBtn.addEventListener('click', handleConfirm);
    cancelBtn.addEventListener('click', handleCancel);
}

/* --------------------------------------------------------------------------
   Dashboard charts (Chart.js — only runs if canvas elements exist)
   -------------------------------------------------------------------------- */
const _hrosCharts = [];

function getChartThemePalette() {
    const isDark = document.body.classList.contains('hros-dark') || document.documentElement.classList.contains('hros-dark');
    return {
        text: isDark ? '#cbd5e1' : '#4a5568',
        grid: isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(20, 47, 61, 0.08)',
        surfaceBorder: isDark ? '#1a1a2e' : '#ffffff',
    };
}

function refreshChartTheme() {
    const pal = getChartThemePalette();
    _hrosCharts.forEach(chart => {
        if (!chart) return;
        if (chart.options?.plugins?.legend?.labels) {
            chart.options.plugins.legend.labels.color = pal.text;
        }
        if (chart.options?.scales) {
            Object.values(chart.options.scales).forEach(axis => {
                if (axis.ticks) axis.ticks.color = pal.text;
                if (axis.grid) axis.grid.color = pal.grid;
            });
        }
        if (chart.config?.type === 'doughnut' && chart.data?.datasets?.[0]) {
            chart.data.datasets[0].borderColor = pal.surfaceBorder;
        }
        chart.update('none');
    });
}

function showChartEmpty(canvas, msg) {
    const parent = canvas?.parentElement;
    if (!parent) return;
    canvas.style.display = 'none';
    if (!parent.querySelector('.chart-empty-msg')) {
        const p = document.createElement('p');
        p.className = 'muted chart-empty-msg';
        p.style.cssText = 'text-align:center;padding:64px 16px;font-size:13px;';
        p.textContent = msg;
        parent.appendChild(p);
    }
}

function initDashboardCharts() {
    if (typeof Chart === 'undefined') return;
    const pal = getChartThemePalette();

    // Funnel chart (bar)
    const funnelCanvas = document.getElementById('funnelChart');
    if (funnelCanvas) {
        fetch('/api/v1/hr/recruitment-funnel', { credentials: 'same-origin' })
            .then(r => r.json())
            .then(data => {
                const rawStages = data.stages || (data.funnel || []).map(f => ({
                    label: String(f.status || '').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
                    count: f.count || 0
                }));
                if (!rawStages.length) { showChartEmpty(funnelCanvas, 'No application stage data yet.'); return; }
                const c = new Chart(funnelCanvas, {
                    type: 'bar',
                    data: {
                        labels: rawStages.map(s => s.label || String(s.status || '').replace(/_/g, ' ')),
                        datasets: [{
                            label: 'Candidates',
                            data: rawStages.map(s => s.count || 0),
                            backgroundColor: ['#3182ce','#00a86b','#d69e2e','#805ad5','#38a169','#e53e3e'],
                            borderRadius: 6,
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { display: false } },
                        scales: {
                            x: { ticks: { color: pal.text }, grid: { display: false } },
                            y: { beginAtZero: true, ticks: { stepSize: 1, color: pal.text }, grid: { color: pal.grid } }
                        }
                    }
                });
                _hrosCharts.push(c);
            }).catch(() => showChartEmpty(funnelCanvas, 'Unable to load funnel data.'));
    }

    // Job stats (horizontal bar)
    const jobChart = document.getElementById('jobStatsChart');
    if (jobChart) {
        fetch('/api/v1/hr/job-stats', { credentials: 'same-origin' })
            .then(r => r.json())
            .then(data => {
                const jobs = (data.jobs || data.data || []).slice(0, 10);
                if (!jobs.length) { showChartEmpty(jobChart, 'No vacancies posted yet.'); return; }
                const c = new Chart(jobChart, {
                    type: 'bar',
                    data: {
                        labels: jobs.map(j => String(j.title || 'Vacancy').slice(0, 28)),
                        datasets: [
                            {
                                label: 'Total Applications',
                                data: jobs.map(j => j.applications ?? j.total_applications ?? 0),
                                backgroundColor: '#3182ce',
                                borderRadius: 4,
                            },
                            {
                                label: 'Shortlisted',
                                data: jobs.map(j => j.shortlisted ?? 0),
                                backgroundColor: '#00a86b',
                                borderRadius: 4,
                            }
                        ]
                    },
                    options: {
                        indexAxis: 'y',
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: { legend: { position: 'bottom', labels: { color: pal.text, boxWidth: 12, font: { size: 11 } } } },
                        scales: {
                            x: { beginAtZero: true, ticks: { stepSize: 1, color: pal.text }, grid: { color: pal.grid } },
                            y: { ticks: { color: pal.text }, grid: { display: false } }
                        }
                    }
                });
                _hrosCharts.push(c);
            }).catch(() => showChartEmpty(jobChart, 'Unable to load vacancy stats.'));
    }

    // Status doughnut
    const doughnut = document.getElementById('statusDoughnut');
    if (doughnut && window._dashStats) {
        const s = window._dashStats;
        const counts = [s.submitted||0, s.under_review||0, s.shortlisted||0, s.interview_scheduled||0, s.selected||0, s.rejected||0];
        const total = counts.reduce((a, b) => a + b, 0);
        if (total === 0) {
            showChartEmpty(doughnut, 'No applications received yet.');
        } else {
            const c = new Chart(doughnut, {
                type: 'doughnut',
                data: {
                    labels: ['Submitted','Under Review','Shortlisted','Interview','Selected','Rejected'],
                    datasets: [{
                        data: counts,
                        backgroundColor: ['#3182ce','#9f7aea','#00a86b','#d69e2e','#38a169','#e53e3e'],
                        borderColor: pal.surfaceBorder,
                        borderWidth: 2,
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '64%',
                    plugins: { legend: { position: 'bottom', labels: { color: pal.text, boxWidth: 12, font: { size: 11 } } } }
                }
            });
            _hrosCharts.push(c);
        }
    }
}

/* --------------------------------------------------------------------------
   Client-side table search
   -------------------------------------------------------------------------- */
function initTableSearch(inputId, tableId) {
    const input = document.getElementById(inputId);
    const table = document.getElementById(tableId);
    if (!input || !table) return;
    input.addEventListener('input', () => {
        const q = input.value.toLowerCase();
        table.querySelectorAll('tbody tr').forEach(row => {
            row.style.display = row.textContent.toLowerCase().includes(q) ? '' : 'none';
        });
    });
}

/* --------------------------------------------------------------------------
   AI operation button helper (shows loading + result inline)
   -------------------------------------------------------------------------- */
function initAiButton(btnId, endpoint, resultContainerId, method = 'POST') {
    const btn = document.getElementById(btnId);
    const container = document.getElementById(resultContainerId);
    if (!btn || !container) return;
    btn.addEventListener('click', async () => {
        btn.disabled = true;
        const orig = btn.textContent;
        btn.innerHTML = '<span class="spinner"></span> Processing...';
        container.innerHTML = '<div class="skeleton" style="height:60px;border-radius:8px;"></div>';
        try {
            const resp = await fetch(endpoint, { method, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.detail || 'AI processing failed');
            container.innerHTML = formatAiResult(data, endpoint);
            showToast('AI analysis complete', 'success');
        } catch (err) {
            container.innerHTML = `<div class="alert alert-danger">${escapeHtml(err.message || 'Request failed')}</div>`;
            showToast(err.message, 'error');
        } finally {
            btn.disabled = false;
            btn.textContent = orig;
        }
    });
}

function _friendlyAnswerType(t) {
    const map = {
        long_text: 'Detailed response',
        short_text: 'Short answer',
        multiple_choice: 'Multiple choice',
        yes_no: 'Yes / No',
        numeric: 'Number',
    };
    return map[String(t || '').toLowerCase()] || String(t || '').replace(/_/g, ' ');
}

function _renderPlainValue(val) {
    if (val === null || val === undefined || val === '') return '<span class="muted">Not provided</span>';
    if (typeof val === 'boolean') return val ? 'Yes' : 'No';
    if (typeof val === 'number') return String(val);
    if (typeof val === 'string') return escapeHtml(val);
    if (Array.isArray(val)) {
        if (!val.length) return '<span class="muted">None</span>';
        return '<ul style="margin:4px 0 0;padding-left:18px;">' + val.map(v => `<li>${_renderPlainValue(v)}</li>`).join('') + '</ul>';
    }
    if (typeof val === 'object') {
        const entries = Object.entries(val).filter(([, v]) => v !== null && v !== undefined && v !== '');
        if (!entries.length) return '<span class="muted">None</span>';
        return '<div style="display:grid;gap:4px;">' + entries.map(([k, v]) => {
            const lbl = escapeHtml(k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()));
            return `<div><strong>${lbl}:</strong> ${_renderPlainValue(v)}</div>`;
        }).join('') + '</div>';
    }
    return escapeHtml(String(val));
}

function formatAiResult(data, endpoint) {
    if (!data || typeof data !== 'object') {
        return `<div class="alert alert-info">${escapeHtml(String(data || 'No output'))}</div>`;
    }

    // 1. Screening questions
    if (data.questions && Array.isArray(data.questions)) {
        let html = '<div class="ai-block" style="margin-top:0;">';
        html += '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">';
        html += '<strong class="ai-label" style="margin:0;">Suggested Screening Questions</strong>';
        html += `<span class="muted" style="font-size:11px;">${data.questions.length} questions · For HR review</span></div>`;
        html += '<ol class="ai-q-list">';
        data.questions.forEach(q => {
            const text = typeof q === 'string' ? q : (q.text || q.question || q.content || '');
            const typeLabel = q.answer_type ? _friendlyAnswerType(q.answer_type) : '';
            const reqBadge = q.required ? '<span class="badge badge-submitted" style="font-size:10px;">Required</span>' : '';
            const options = Array.isArray(q.options) && q.options.length
                ? `<div class="ai-q-guidance"><strong>Options:</strong> ${q.options.map(o => escapeHtml(String(o))).join(' · ')}</div>`
                : '';
            const guidance = (q.rubric && typeof q.rubric === 'object' && q.rubric.guidance)
                ? `<div class="ai-q-guidance"><strong>What to look for:</strong> ${escapeHtml(String(q.rubric.guidance))}</div>`
                : (typeof q.rubric === 'string' && q.rubric.trim()
                    ? `<div class="ai-q-guidance"><strong>What to look for:</strong> ${escapeHtml(q.rubric)}</div>` : '');
            html += `<li class="ai-q-item"><div style="font-weight:600;line-height:1.45;">${escapeHtml(String(text))}</div>`;
            html += `<div class="ai-q-meta">${typeLabel ? `<span class="badge badge-draft" style="font-size:10px;">${escapeHtml(typeLabel)}</span>` : ''}${reqBadge}</div>`;
            html += `${options}${guidance}</li>`;
        });
        html += '</ol></div>';
        return html;
    }

    // 2. Candidate Rankings
    if (data.rankings && Array.isArray(data.rankings)) {
        if (!data.rankings.length) {
            return '<div class="alert alert-info">No applicant rankings generated yet. Calculate candidate matches first.</div>';
        }
        let html = '<div class="ai-block" style="margin-top:0;"><strong class="ai-label">Advisory Applicant Rankings</strong>';
        html += '<div class="table-wrapper" style="margin-top:8px;"><table class="data-table" style="width:100%;font-size:13px;"><thead><tr><th>Rank</th><th>Candidate</th><th>Match</th><th>Composite</th><th>Screening</th></tr></thead><tbody>';
        data.rankings.forEach((r, i) => {
            const rank = r.position ?? (i + 1);
            const matchScore = r.match_score != null ? `${Math.round(r.match_score)}%` : '—';
            const compScore = (r.ranking_score ?? r.composite_score ?? r.score) != null ? `${Math.round(r.ranking_score ?? r.composite_score ?? r.score)}%` : '—';
            const screen = r.screening_status ? String(r.screening_status).replace(/_/g, ' ') : 'Not started';
            html += `<tr><td><strong>#${rank}</strong></td><td>${escapeHtml(String(r.candidate_name || r.name || '—'))}</td><td>${matchScore}</td><td><strong>${compScore}</strong></td><td>${escapeHtml(screen)}</td></tr>`;
        });
        html += '</tbody></table></div></div>';
        return html;
    }

    // 3. Screening Summary / Candidate Summary
    const details = (data.details && typeof data.details === 'object') ? data.details : data;
    const mainSummary = data.summary || details.overall_summary || details.summary || data.reply || data.message;
    if (mainSummary) {
        let html = '<div class="ai-block" style="margin-top:0;">';
        html += '<span class="ai-label">AI Summary (For HR Review)</span>';
        html += `<p style="margin:6px 0 10px;line-height:1.55;font-size:13px;">${escapeHtml(String(mainSummary))}</p>`;

        const sections = [
            ['Strengths', details.strengths || details.key_strengths],
            ['Experience Highlights', details.experience_highlights],
            ['Qualifications', details.qualification_summary ? [details.qualification_summary] : null],
            ['Areas to Review / Concerns', details.concerns || details.areas_for_verification],
            ['Suggested Follow-Up Questions', details.questions_to_probe],
        ];
        sections.forEach(([title, items]) => {
            if (Array.isArray(items) && items.length) {
                html += `<div style="margin-top:8px;"><strong style="font-size:12px;">${title}</strong><ul style="margin:4px 0 0;padding-left:18px;font-size:12px;">${items.map(it => `<li>${escapeHtml(String(it))}</li>`).join('')}</ul></div>`;
            }
        });
        html += '</div>';
        return html;
    }

    // 4. Generic human-readable fallback (never raw JSON)
    let html = '<div class="ai-block" style="margin-top:0;"><span class="ai-label">Result</span><dl style="margin:8px 0 0;">';
    for (const [key, val] of Object.entries(data)) {
        if (['detail', 'status_code', 'human_review_required', 'ai_disclaimer', 'source', 'vacancy_id', 'application_id', 'screening_id'].includes(key)) continue;
        const label = escapeHtml(key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()));
        html += `<dt style="font-weight:600;font-size:12px;margin-top:8px;">${label}</dt><dd style="margin:2px 0 0;font-size:13px;">${_renderPlainValue(val)}</dd>`;
    }
    html += '</dl></div>';
    return html;
}
window.formatHrosAiResult = formatAiResult;

/* --------------------------------------------------------------------------
   Star rating widget (strictly 5 stars: 1 to 5)
   -------------------------------------------------------------------------- */
function initStarRating(containerId, inputId) {
    const container = typeof containerId === 'string' ? document.getElementById(containerId) : containerId;
    const input = typeof inputId === 'string' ? document.getElementById(inputId) : inputId;
    if (!container || !input) return;
    if (container._starInitialized) return;
    container._starInitialized = true;
    container.innerHTML = '';
    for (let i = 1; i <= 5; i++) {
        const star = document.createElement('button');
        star.type = 'button';
        star.className = 'star-btn';
        star.dataset.value = i;
        star.innerHTML = '★';
        star.setAttribute('aria-label', `${i} star${i > 1 ? 's' : ''}`);
        star.style.cssText = 'background:none;border:none;font-size:28px;cursor:pointer;color:#e2e8f0;padding:0 2px;';
        star.addEventListener('click', () => {
            input.value = i;
            container.querySelectorAll('.star-btn').forEach((s, idx) => {
                s.style.color = idx < i ? '#d69e2e' : '#e2e8f0';
            });
        });
        container.appendChild(star);
    }
}

/* --------------------------------------------------------------------------
   Notification badge — poll unread count every 60 s
   -------------------------------------------------------------------------- */
function initNotificationBadge() {
    const badge = document.getElementById('notif-badge');
    if (!badge) return;
    const refresh = () => {
        fetch('/api/v1/notifications/unread-count')
            .then(r => r.json())
            .then(d => {
                const c = d.count || 0;
                badge.textContent = c > 99 ? '99+' : c;
                badge.hidden = c === 0;
            }).catch(() => {});
    };
    refresh();
    setInterval(refresh, 60000);
}

/* --------------------------------------------------------------------------
   Auto-init on DOMContentLoaded
   -------------------------------------------------------------------------- */
document.addEventListener('DOMContentLoaded', () => {
    initThemeToggle();
    initSupportForm();
    initDashboardCharts();
    initNotificationBadge();
    // Wire up any [data-search-table] attributes
    document.querySelectorAll('[data-search-table]').forEach(input => {
        initTableSearch(input.id, input.dataset.searchTable);
    });
    // Wire up [data-ai-btn] attributes
    document.querySelectorAll('[data-ai-btn]').forEach(btn => {
        initAiButton(btn.id, btn.dataset.endpoint, btn.dataset.resultContainer, btn.dataset.method || 'POST');
    });
    // Star ratings
    document.querySelectorAll('[data-star-rating]').forEach(el => {
        initStarRating(el.id, el.dataset.starRating);
    });
});
