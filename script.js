(function () {
    'use strict';

    let lorebook = null;        // working copy (edits applied here)
    let originalText = null;     // raw text for reset
    let lorebookFilename = '';
    let currentFilter = 'all';
    let currentSearch = '';
    let editingUid = null;       // null = adding new

    const POSITION_LABEL = {
        0: 'Before Char Defs ↑',
        1: 'After Char Defs ↓',
        2: 'Top of AN ↑',
        3: 'Bottom of AN ↓',
        4: 'At Depth',
        5: 'Before Example Msgs',
        6: 'After Example Msgs',
    };

    const SELECTIVE_LOGIC_LABEL = {
        0: 'AND ANY',
        1: 'NOT ALL',
        2: 'NOT ANY',
        3: 'AND ALL',
    };

    // ---------- DOM helpers ----------
    const $ = (id) => document.getElementById(id);

    function showError(msg) {
        const el = $('errorMessage');
        el.textContent = msg;
        el.style.display = 'block';
        setTimeout(() => { el.style.display = 'none'; }, 5000);
    }

    function showToast(msg) {
        const t = $('toast');
        t.textContent = msg;
        t.classList.add('show');
        setTimeout(() => t.classList.remove('show'), 1800);
    }

    function escapeHtml(s) {
        if (s === null || s === undefined) return '';
        return String(s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(
                () => showToast('복사됨'),
                () => fallbackCopy(text)
            );
        } else {
            fallbackCopy(text);
        }
    }

    function fallbackCopy(text) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try {
            document.execCommand('copy');
            showToast('복사됨');
        } catch (e) {
            showToast('복사 실패');
        }
        document.body.removeChild(ta);
    }

    // ---------- File handling ----------
    function setupUpload() {
        const area = $('uploadArea');
        const input = $('fileInput');

        area.addEventListener('click', () => input.click());
        input.addEventListener('change', (e) => {
            if (e.target.files[0]) loadFile(e.target.files[0]);
        });

        ['dragover', 'dragenter'].forEach((ev) => {
            area.addEventListener(ev, (e) => {
                e.preventDefault();
                area.classList.add('dragover');
            });
        });
        ['dragleave', 'drop'].forEach((ev) => {
            area.addEventListener(ev, (e) => {
                e.preventDefault();
                area.classList.remove('dragover');
            });
        });
        area.addEventListener('drop', (e) => {
            const f = e.dataTransfer.files[0];
            if (f) loadFile(f);
        });
    }

    function loadFile(file) {
        lorebookFilename = file.name.replace(/\.json$/i, '');
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const text = e.target.result;
                const data = JSON.parse(text);
                if (!data || typeof data !== 'object' || !data.entries) {
                    showError('유효한 로어북 파일이 아닙니당. (entries 필드가 없음)');
                    return;
                }
                lorebook = data;
                originalText = text;
                $('contentSection').style.display = 'block';
                renderAll();
            } catch (err) {
                showError('JSON 파싱 실패: ' + err.message);
            }
        };
        reader.onerror = () => showError('파일 읽기 실패');
        reader.readAsText(file);
    }

    // ---------- Status logic ----------
    function getStatus(entry) {
        if (entry.disable) return 'disabled';
        if (entry.constant) return 'constant';
        if (entry.vectorized) return 'vectorized';
        return 'selective';
    }

    function statusDotClass(status) {
        return {
            constant: 'dot-blue',
            selective: 'dot-green',
            vectorized: 'dot-link',
            disabled: 'dot-off',
        }[status];
    }

    function statusBadge(status) {
        const map = {
            constant: { cls: 'badge-blue', text: '🔵 상시' },
            selective: { cls: 'badge-green', text: '🟢 선택' },
            vectorized: { cls: 'badge-purple', text: '🔗 벡터' },
            disabled: { cls: 'badge-off', text: '비활성' },
        };
        const m = map[status];
        return `<span class="badge ${m.cls}">${m.text}</span>`;
    }

    // ---------- Render ----------
    function renderAll() {
        $('lorebookName').textContent = lorebookFilename || '(이름 없음)';
        const entries = Object.values(lorebook.entries || {});
        const total = entries.length;
        const enabled = entries.filter((e) => !e.disable).length;
        const constant = entries.filter((e) => !e.disable && e.constant).length;
        const selective = entries.filter((e) => !e.disable && !e.constant && !e.vectorized).length;
        const vectorized = entries.filter((e) => !e.disable && e.vectorized).length;
        $('lorebookStats').textContent =
            `총 ${total}개 (활성 ${enabled} / 🔵 ${constant} · 🟢 ${selective} · 🔗 ${vectorized})`;

        renderList();
    }

    function renderList() {
        const list = $('entryList');
        const entries = Object.entries(lorebook.entries || {})
            .map(([k, v]) => ({ key: k, entry: v }));

        // Sort: by displayIndex if present, else by uid
        entries.sort((a, b) => {
            const ai = a.entry.displayIndex;
            const bi = b.entry.displayIndex;
            if (ai !== undefined && bi !== undefined && ai !== bi) return ai - bi;
            return (a.entry.uid || 0) - (b.entry.uid || 0);
        });

        const filtered = entries.filter(({ entry }) => {
            const status = getStatus(entry);
            if (currentFilter !== 'all' && status !== currentFilter) return false;
            if (currentSearch) {
                const q = currentSearch.toLowerCase();
                const inTitle = (entry.comment || '').toLowerCase().includes(q);
                const inKeys = (entry.key || []).join(' ').toLowerCase().includes(q);
                const inSecKeys = (entry.keysecondary || []).join(' ').toLowerCase().includes(q);
                const inContent = (entry.content || '').toLowerCase().includes(q);
                if (!(inTitle || inKeys || inSecKeys || inContent)) return false;
            }
            return true;
        });

        if (filtered.length === 0) {
            list.innerHTML = '<div style="text-align:center; padding:40px; color:#999;">표시할 항목이 없어요</div>';
            return;
        }

        list.innerHTML = filtered.map(({ key, entry }) => entryCardHtml(key, entry)).join('');
        attachCardListeners();
    }

    function entryCardHtml(mapKey, entry) {
        const status = getStatus(entry);
        const dotCls = statusDotClass(status);
        const title = entry.comment || '(제목 없음)';
        const keys = entry.key || [];
        const sec = entry.keysecondary || [];
        const content = entry.content || '';

        const badges = [];
        badges.push(statusBadge(status));
        if (entry.selective && status === 'selective')
            badges.push(`<span class="badge badge-info">${SELECTIVE_LOGIC_LABEL[entry.selectiveLogic] || 'logic'}</span>`);
        if (entry.excludeRecursion) badges.push('<span class="badge badge-warn">excludeRecursion</span>');
        if (entry.preventRecursion) badges.push('<span class="badge badge-warn">preventRecursion</span>');
        if (entry.delayUntilRecursion) badges.push('<span class="badge badge-warn">delayUntilRecursion</span>');
        if (entry.probability !== undefined && entry.probability !== 100 && entry.useProbability)
            badges.push(`<span class="badge">prob ${entry.probability}%</span>`);

        const meta = [];
        meta.push(`📍 ${POSITION_LABEL[entry.position] || 'pos ' + entry.position}`);
        if (entry.position === 4) meta.push(`depth ${entry.depth ?? 0}`);
        meta.push(`order ${entry.order ?? 100}`);

        const keyHtml = keys.length
            ? keys.map((k) => `<code>${escapeHtml(k)}</code>`).join(' ')
            : '<span class="entry-keys-empty">없음</span>';
        const secHtml = sec.length
            ? sec.map((k) => `<code>${escapeHtml(k)}</code>`).join(' ')
            : '';

        return `
        <div class="entry-card collapsed ${entry.disable ? 'disabled' : ''}" data-key="${escapeHtml(mapKey)}">
            <div class="entry-head" data-toggle>
                <span class="entry-chevron">▶</span>
                <span class="status-dot ${dotCls}"></span>
                <span class="entry-title">${escapeHtml(title)}</span>
                <span class="entry-uid">uid ${entry.uid ?? mapKey}</span>
                <div class="badges">${badges.join('')}</div>
            </div>
            <div class="entry-body">
                <div class="entry-meta">${meta.map((m) => `<span>${escapeHtml(m)}</span>`).join('')}</div>
                <div class="entry-keys">
                    <span class="entry-keys-label">주 키워드:</span>${keyHtml}
                    ${sec.length ? `<br><span class="entry-keys-label">보조:</span>${secHtml}` : ''}
                </div>
                <div class="entry-content">${escapeHtml(content)}</div>
                <div class="entry-actions">
                    <button class="action-btn" data-copy="title">📋 제목</button>
                    <button class="action-btn" data-copy="keys">📋 키워드</button>
                    <button class="action-btn" data-copy="content">📋 내용</button>
                    <button class="action-btn" data-copy="all">📋 전체</button>
                    <button class="action-btn" data-edit>✏️ 편집</button>
                    <button class="action-btn" data-duplicate>🧬 복제</button>
                </div>
            </div>
        </div>`;
    }

    function attachCardListeners() {
        document.querySelectorAll('.entry-card').forEach((card) => {
            const key = card.dataset.key;
            const entry = lorebook.entries[key];
            if (!entry) return;

            const head = card.querySelector('[data-toggle]');
            if (head) head.addEventListener('click', () => card.classList.toggle('collapsed'));

            card.querySelectorAll('[data-copy]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const what = btn.dataset.copy;
                    if (what === 'title') copyText(entry.comment || '');
                    else if (what === 'keys') {
                        const all = [...(entry.key || []), ...(entry.keysecondary || [])];
                        copyText(all.join(', '));
                    }
                    else if (what === 'content') copyText(entry.content || '');
                    else if (what === 'all') {
                        const text = [
                            `# ${entry.comment || ''}`,
                            `Keys: ${(entry.key || []).join(', ')}`,
                            (entry.keysecondary || []).length ? `Secondary: ${entry.keysecondary.join(', ')}` : '',
                            '',
                            entry.content || '',
                        ].filter(Boolean).join('\n');
                        copyText(text);
                    }
                });
            });

            const editBtn = card.querySelector('[data-edit]');
            if (editBtn) editBtn.addEventListener('click', () => openEdit(key));

            const dupBtn = card.querySelector('[data-duplicate]');
            if (dupBtn) dupBtn.addEventListener('click', () => duplicateEntry(key));
        });
    }

    // ---------- Filter / Search ----------
    function setupToolbar() {
        $('searchInput').addEventListener('input', (e) => {
            currentSearch = e.target.value.trim();
            renderList();
        });

        $('filterGroup').addEventListener('click', (e) => {
            const btn = e.target.closest('.filter-chip');
            if (!btn) return;
            currentFilter = btn.dataset.filter;
            document.querySelectorAll('.filter-chip').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            renderList();
        });

        $('saveBtn').addEventListener('click', saveAsNew);
        $('resetBtn').addEventListener('click', resetLorebook);
        $('addEntryBtn').addEventListener('click', () => openEdit(null));
        $('expandAllBtn').addEventListener('click', () => {
            document.querySelectorAll('.entry-card').forEach((c) => c.classList.remove('collapsed'));
        });
        $('collapseAllBtn').addEventListener('click', () => {
            document.querySelectorAll('.entry-card').forEach((c) => c.classList.add('collapsed'));
        });
    }

    // ---------- Edit modal ----------
    function setupModal() {
        $('editClose').addEventListener('click', closeEdit);
        $('editCancel').addEventListener('click', closeEdit);
        $('editSave').addEventListener('click', saveEdit);
        $('editDelete').addEventListener('click', deleteEntry);

        $('editModal').addEventListener('click', (e) => {
            if (e.target.id === 'editModal') closeEdit();
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && $('editModal').classList.contains('active')) closeEdit();
        });
    }

    function openEdit(mapKey) {
        editingUid = mapKey;

        let entry;
        if (mapKey === null) {
            entry = newEntryTemplate();
        } else {
            entry = lorebook.entries[mapKey];
            if (!entry) return;
        }

        $('editComment').value = entry.comment || '';
        $('editKey').value = (entry.key || []).join(', ');
        $('editKeySecondary').value = (entry.keysecondary || []).join(', ');
        $('editContent').value = entry.content || '';

        $('editStatus').value = getStatus(entry) === 'disabled' ? 'selective' : getStatus(entry);
        $('editDisable').checked = !!entry.disable;
        $('editPosition').value = String(entry.position ?? 0);
        $('editDepth').value = entry.depth ?? 4;
        $('editOrder').value = entry.order ?? 100;
        $('editProbability').value = entry.probability ?? 100;
        $('editSelectiveLogic').value = String(entry.selectiveLogic ?? 0);

        $('editExcludeRecursion').checked = !!entry.excludeRecursion;
        $('editPreventRecursion').checked = !!entry.preventRecursion;
        $('editDelayUntilRecursion').checked = !!entry.delayUntilRecursion;

        $('editDelete').style.display = mapKey === null ? 'none' : '';
        $('editModal').classList.add('active');
    }

    function closeEdit() {
        $('editModal').classList.remove('active');
        editingUid = null;
    }

    function parseList(s) {
        return s.split(',').map((x) => x.trim()).filter(Boolean);
    }

    function saveEdit() {
        const status = $('editStatus').value;
        const patch = {
            comment: $('editComment').value,
            key: parseList($('editKey').value),
            keysecondary: parseList($('editKeySecondary').value),
            content: $('editContent').value,
            disable: $('editDisable').checked,
            constant: status === 'constant',
            vectorized: status === 'vectorized',
            selective: status === 'selective' || status === 'vectorized',
            position: Number($('editPosition').value),
            depth: Number($('editDepth').value),
            order: Number($('editOrder').value),
            probability: Number($('editProbability').value),
            useProbability: true,
            selectiveLogic: Number($('editSelectiveLogic').value),
            excludeRecursion: $('editExcludeRecursion').checked,
            preventRecursion: $('editPreventRecursion').checked,
            delayUntilRecursion: $('editDelayUntilRecursion').checked,
        };

        if (editingUid === null) {
            const newKey = String(nextUid());
            const tpl = newEntryTemplate();
            tpl.uid = Number(newKey);
            tpl.displayIndex = Object.keys(lorebook.entries).length;
            lorebook.entries[newKey] = Object.assign(tpl, patch);
        } else {
            Object.assign(lorebook.entries[editingUid], patch);
        }

        closeEdit();
        renderAll();
        showToast(editingUid === null ? '항목 추가됨' : '저장됨');
    }

    function deleteEntry() {
        if (editingUid === null) return;
        if (!confirm('이 항목을 삭제할까요?')) return;
        delete lorebook.entries[editingUid];
        closeEdit();
        renderAll();
        showToast('삭제됨');
    }

    function duplicateEntry(mapKey) {
        const src = lorebook.entries[mapKey];
        if (!src) return;
        const newKey = String(nextUid());
        const copy = JSON.parse(JSON.stringify(src));
        copy.uid = Number(newKey);
        copy.comment = (copy.comment || '') + ' (사본)';
        copy.displayIndex = Object.keys(lorebook.entries).length;
        lorebook.entries[newKey] = copy;
        renderAll();
        showToast('복제됨');
    }

    function nextUid() {
        const uids = Object.values(lorebook.entries).map((e) => Number(e.uid) || 0);
        const keys = Object.keys(lorebook.entries).map((k) => Number(k) || 0);
        return Math.max(0, ...uids, ...keys) + 1;
    }

    function newEntryTemplate() {
        return {
            uid: 0,
            key: [],
            keysecondary: [],
            comment: '',
            content: '',
            constant: false,
            vectorized: false,
            selective: true,
            selectiveLogic: 0,
            addMemo: true,
            order: 100,
            position: 0,
            disable: false,
            ignoreBudget: false,
            excludeRecursion: false,
            preventRecursion: false,
            matchPersonaDescription: false,
            matchCharacterDescription: false,
            matchCharacterPersonality: false,
            matchCharacterDepthPrompt: false,
            matchScenario: false,
            matchCreatorNotes: false,
            delayUntilRecursion: false,
            probability: 100,
            useProbability: true,
            depth: 4,
            outletName: '',
            group: '',
            groupOverride: false,
            groupWeight: 100,
            scanDepth: null,
            caseSensitive: null,
            matchWholeWords: null,
            useGroupScoring: null,
            automationId: '',
            role: null,
            sticky: 0,
            cooldown: 0,
            delay: 0,
            triggers: [],
            displayIndex: 0,
        };
    }

    // ---------- Save / Reset ----------
    function saveAsNew() {
        if (!lorebook) return;
        const defaultName = (lorebookFilename || 'lorebook') + '_edited';
        const name = prompt('새 로어북 파일 이름 (확장자 없이)', defaultName);
        if (!name) return;
        const json = JSON.stringify(lorebook, null, 4);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name + '.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('저장됨: ' + name + '.json');
    }

    function resetLorebook() {
        if (!originalText) return;
        if (!confirm('편집 내용을 모두 버리고 처음 상태로 되돌릴까요?')) return;
        try {
            lorebook = JSON.parse(originalText);
            renderAll();
            showToast('초기화됨');
        } catch (e) {
            showError('초기화 실패: ' + e.message);
        }
    }

    // ---------- Init ----------
    document.addEventListener('DOMContentLoaded', () => {
        setupUpload();
        setupToolbar();
        setupModal();
    });
})();
