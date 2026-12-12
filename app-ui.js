// =====================================================================
// app-ui.js · 全局状态初始化、左侧滑出抽屉、排期工作台、3分组歌单与五大视图渲染
// =====================================================================
let state = {
    baseSongs: [],
    shows: [],
    rules: [],
    showOverrides: {},
    showSpecials: {},   // showId -> [songName, ...] (最优先：单场限定)
    showRequests: {},   // showId -> [{ song, order, zone, isOnline }] (第二优先：点歌)
    comboMeta: {},
    showNotes: {},
    schedules: {},

    focusShowIds: [],
    useAllShowsPool: false,

    activeMainTab: 'schedule',
    activeLibSubTab: 'base',
    targetScheduleDate: getTodayStr(),
    drawMode: 'both',
    priorityOnly: false,
    lockedSongName: '',
    lockedShowId: '',
    isRolling: false,
    currentPick: null,

    selectedNotesShowId: '',
    selectedNotesSong: '',

    selectedSetlistShowId: '',
    smartEntryCategory: 'request', // 'request' | 'special'
    renameContext: null,

    calSubMode: 'timeline',
    timelineFilter: 'all',
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(),
    selectedCalDate: getTodayStr(),
    backfillModalDate: getTodayStr(),
    calAddStatusType: 'pending'
};

let setlistDiaryDebounceTimer = null;

async function initApp() {
    loadGitHubConfig();

    let saved = null;
    try {
        const raw = localStorage.getItem(LOCAL_DATA_KEY)
            || localStorage.getItem('cuebeat_scheduler_v8')
            || localStorage.getItem('cuebeat_scheduler_v7');
        if (raw) saved = JSON.parse(raw);
    } catch (e) {}

    if (saved && Array.isArray(saved.shows) && saved.shows.length > 0) {
        state.baseSongs = saved.baseSongs || [];
        state.shows = saved.shows || [];
        state.rules = saved.rules || [];
        state.showOverrides = saved.showOverrides || {};
        state.showSpecials = saved.showSpecials || {};
        state.showRequests = saved.showRequests || {};
        state.comboMeta = saved.comboMeta || {};
        state.showNotes = saved.showNotes || {};
        state.schedules = saved.schedules || {};
        state.focusShowIds = Array.isArray(saved.focusShowIds) ? saved.focusShowIds : [];
        state.useAllShowsPool = Boolean(saved.useAllShowsPool);
    } else {
        state.baseSongs = [...DEMO_SEED_DATA.baseSongs];
        state.shows = JSON.parse(JSON.stringify(DEMO_SEED_DATA.shows));
        state.rules = JSON.parse(JSON.stringify(DEMO_SEED_DATA.rules));
        state.showOverrides = {};
        state.showSpecials = {};
        state.showRequests = {};
        state.comboMeta = JSON.parse(JSON.stringify(DEMO_SEED_DATA.comboMeta));
        state.showNotes = JSON.parse(JSON.stringify(DEMO_SEED_DATA.showNotes));
        state.schedules = {};
        autoLockLatestStopGroup(false);
        localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(buildCurrentPayload()));
    }

    const validFocus = (state.focusShowIds || []).filter(id => state.shows.some(s => s.id === id));
    if (validFocus.length === 0 && state.shows.length > 0) {
        autoLockLatestStopGroup(false);
    } else {
        state.focusShowIds = validFocus;
    }

    if (state.shows.length > 0) {
        state.selectedSetlistShowId = state.shows[state.shows.length - 1].id;
        state.selectedNotesShowId = state.shows[state.shows.length - 1].id;
    }

    state.targetScheduleDate = getTodayStr();
    document.getElementById('dock-target-date-input').value = state.targetScheduleDate;

    refreshAllViews();
    lucide.createIcons();

    if (ghConfig.token && ghConfig.autoSync) {
        pullDataFromGitHub(true);
    }
}

function refreshAllViews() {
    updateTopHeaderStats();
    updateQuickDatePills();
    renderFocusBannerAndInventory();
    renderFocusShowsChips();
    syncDrawLockOptions();
    updateDrawMetrics();
    renderScheduleWorkspaceBoard();
    renderNotesView();
    renderSetlistView();
    renderCalendarView();
    renderLibraryViews();
}

function updateTopHeaderStats() {
    const avail = getAllDrawableCombos();
    let doneCount = 0;
    Object.values(state.comboMeta).forEach(m => {
        if (m.status === 'full' || m.status === 'insufficient') doneCount++;
    });
    document.getElementById('top-done-count').textContent = doneCount;
    document.getElementById('top-avail-count').textContent = avail.length;
}

// =====================================================================
// 右上角菜单触发 -> 左侧滑出抽屉 & 隐藏的「曲库同步」视图呼出
// =====================================================================
function openLeftSlideDrawer() {
    const drawer = document.getElementById('left-slide-drawer');
    document.getElementById('left-drawer-backdrop').classList.remove('hidden');
    drawer.classList.remove('-translate-x-full', 'opacity-0', 'pointer-events-none');
    lucide.createIcons();
}

function closeLeftSlideDrawer() {
    const drawer = document.getElementById('left-slide-drawer');
    document.getElementById('left-drawer-backdrop').classList.add('hidden');
    drawer.classList.add('-translate-x-full', 'opacity-0', 'pointer-events-none');
}

function openHiddenLibraryFromDrawer(subTab = 'excluded') {
    closeLeftSlideDrawer();
    switchMainTab('library');
    switchLibSubTab(subTab);
}

// =====================================================================
// 底部 4 标签导航（支持切换至隐藏视图 library）
// =====================================================================
function switchMainTab(tabName) {
    state.activeMainTab = tabName;

    document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
    document.getElementById(`view-${tabName}`).classList.remove('hidden');

    if (tabName !== 'schedule') {
        toggleDockFilterDrawer(false);
    }

    document.querySelectorAll('.main-nav-btn').forEach(btn => {
        const isTarget = btn.dataset.maintab === tabName;
        btn.className = isTarget
            ? 'main-nav-btn py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-white bg-white/15 transition'
            : 'main-nav-btn py-1.5 px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-white/65 hover:text-white transition';
    });

    if (tabName === 'schedule') {
        renderFocusBannerAndInventory();
        updateDrawMetrics();
        renderScheduleWorkspaceBoard();
    } else if (tabName === 'notes') {
        renderNotesView();
    } else if (tabName === 'setlist') {
        renderSetlistView();
    } else if (tabName === 'calendar') {
        renderCalendarView();
    } else if (tabName === 'library') {
        renderLibraryViews();
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
    lucide.createIcons();
}

// =====================================================================
// 视图 1：主排期工作台（逐场独立剩余胶囊 + 场次前置紧凑卡片）
// =====================================================================
function toggleFocusShowsDrawer(forceState) {
    const drawer = document.getElementById('focus-shows-drawer');
    if (forceState === false) { drawer.classList.add('hidden'); return; }
    if (forceState === true) drawer.classList.remove('hidden');
    else drawer.classList.toggle('hidden');
    renderFocusShowsChips();
    lucide.createIcons();
}

function renderFocusShowsChips() {
    const container = document.getElementById('focus-shows-chips-grid');
    if (!container) return;

    container.innerHTML = state.shows.map((sh, idx) => {
        const isSelected = !state.useAllShowsPool && state.focusShowIds.includes(sh.id);
        return `
            <button onclick="toggleFocusShowId('${sh.id}')" class="px-2.5 py-1 rounded-full text-[11px] font-bold border transition flex items-center gap-1 cursor-pointer ${
                isSelected
                    ? 'bg-forest text-white border-forest shadow-2xs'
                    : 'bg-white text-sage-muted border-sage-border hover:text-sage-ink'
            }">
                <span class="font-mono text-[10px] opacity-80">#${idx + 1}</span>
                <span>${escapeHtml(sh.title)}</span>
            </button>
        `;
    }).join('');
}

async function toggleFocusShowId(showId) {
    state.useAllShowsPool = false;
    const exists = state.focusShowIds.includes(showId);
    if (exists) {
        if (state.focusShowIds.length <= 1) {
            showToast('至少保留 1 场作为主推场次（或切至全巡演池）', 'warning');
            return;
        }
        state.focusShowIds = state.focusShowIds.filter(id => id !== showId);
    } else {
        state.focusShowIds.push(showId);
    }
    await saveState();
    renderFocusShowsChips();
    renderFocusBannerAndInventory();
    syncDrawLockOptions();
    updateDrawMetrics();
}

async function toggleAllShowsPoolMode() {
    await setAllShowsPoolMode(!state.useAllShowsPool);
}

async function setAllShowsPoolMode(useAll) {
    state.useAllShowsPool = Boolean(useAll);
    if (!state.useAllShowsPool && state.focusShowIds.length === 0) {
        autoLockLatestStopGroup(false);
    }
    await saveState();
    renderFocusBannerAndInventory();
    renderFocusShowsChips();
    syncDrawLockOptions();
    updateDrawMetrics();
    showToast(
        state.useAllShowsPool ? '已切换至全巡演池（低频全量随机模式）' : '已切回当期主推场次锁定模式',
        'info'
    );
}

function quickToggleSingleShowFromPill(showId) {
    if (state.useAllShowsPool) {
        state.useAllShowsPool = false;
        state.focusShowIds = [showId];
        showToast('已切换仅抽这一场（再点一次恢复整站）', 'info');
    } else if (state.focusShowIds.length === 1 && state.focusShowIds[0] === showId) {
        autoLockLatestStopGroup(false);
        showToast('已恢复整站多场锁定', 'info');
    } else {
        state.focusShowIds = [showId];
        showToast('已切换仅抽这一场（再点一次恢复整站）', 'info');
    }
    saveState();
    renderFocusBannerAndInventory();
    renderFocusShowsChips();
    syncDrawLockOptions();
    updateDrawMetrics();
}

function renderFocusBannerAndInventory() {
    const scopeShows = getActiveScopeShows();
    const modeBadge = document.getElementById('focus-mode-badge');
    const titleEl = document.getElementById('focus-pool-title');
    const restoreLink = document.getElementById('inline-restore-focus-link');
    const drawerCheckbox = document.getElementById('drawer-global-pool-checkbox');
    const dockMainBtnText = document.getElementById('dock-main-btn-text');

    if (drawerCheckbox) drawerCheckbox.checked = Boolean(state.useAllShowsPool);

    if (state.useAllShowsPool) {
        modeBadge.textContent = '低频全量池';
        modeBadge.className = 'px-2 py-0.5 rounded-full bg-sage-tint text-sage-muted text-[10px] font-extrabold';
        titleEl.textContent = `全部巡演场次 (${state.shows.length} 场)`;
        if (restoreLink) restoreLink.classList.remove('hidden');
        if (dockMainBtnText) dockMainBtnText.textContent = '全巡演池随机抽一首';
    } else {
        modeBadge.textContent = '当期主推锁定';
        modeBadge.className = 'px-2 py-0.5 rounded-full bg-forest-mist text-forest text-[10px] font-extrabold';
        if (restoreLink) restoreLink.classList.add('hidden');

        const stationNames = Array.from(new Set(scopeShows.map(s => extractStopStationName(s.title))));
        const displayStation = stationNames.length === 1
            ? `${stationNames[0]} (${scopeShows.length} 场)`
            : `${stationNames.slice(0, 2).join(' / ')}等 (${scopeShows.length} 场)`;
        titleEl.textContent = displayStation;

        if (dockMainBtnText) {
            dockMainBtnText.textContent = scopeShows.length === 1
                ? `仅抽 ${scopeShows[0].title.replace(/^\d{4}-\d{2}-\d{2}\s*/, '')}`
                : '从主推场次抽一首';
        }
    }

    const invBar = document.getElementById('per-show-inventory-bar');
    if (invBar) {
        let totalSum = 0;
        let remainSum = 0;

        invBar.innerHTML = scopeShows.map(sh => {
            const songs = getEffectiveSetlistForShow(sh.id);
            const total = songs.length;
            let doneCount = 0;
            let availCount = 0;

            songs.forEach(song => {
                const meta = getComboMeta(sh.id, song);
                if (meta.status === 'full' || meta.status === 'insufficient') {
                    doneCount++;
                } else if (!meta.isSnoozed) {
                    availCount++;
                }
            });

            totalSum += total;
            remainSum += availCount;
            const pct = total > 0 ? Math.min(100, Math.round((doneCount / total) * 100)) : 0;
            const shortName = sh.title.replace(/^\d{4}-/, '');
            const isSingleLocked = !state.useAllShowsPool && state.focusShowIds.length === 1 && state.focusShowIds[0] === sh.id;

            return `
                <button type="button" onclick="quickToggleSingleShowFromPill('${sh.id}')" title="点击切换只抽这一场 / 恢复多场" class="px-2.5 py-1.5 rounded-xl border text-left transition flex flex-col gap-1 min-w-[132px] cursor-pointer ${
                    isSingleLocked
                        ? 'bg-forest-mist border-forest ring-1 ring-forest/20'
                        : 'bg-sage-tint/80 hover:bg-forest-mist/60 border-sage-border'
                }">
                    <div class="flex items-center justify-between gap-2 w-full">
                        <span class="text-[11px] font-extrabold text-sage-ink truncate">${escapeHtml(shortName)}</span>
                        <span class="text-[11px] font-mono font-bold ${availCount === 0 ? 'text-sage-muted' : 'text-forest'} shrink-0">剩 ${availCount}/${total}</span>
                    </div>
                    <div class="w-full h-1 rounded-full bg-white overflow-hidden">
                        <div class="h-full rounded-full bg-emeraldok transition-all duration-300" style="width: ${pct}%"></div>
                    </div>
                </button>
            `;
        }).join('');

        const todayStr = getTodayStr();
        let scheduledDaysCount = 0;
        let totalPlannedItems = 0;
        for (let i = 0; i < 14; i++) {
            const dStr = addDaysToDateStr(todayStr, i);
            const list = state.schedules[dStr] || [];
            if (list.length > 0) {
                scheduledDaysCount++;
                totalPlannedItems += list.length;
            }
        }
        document.getElementById('schedule-overview-sub').textContent =
            `已选 ${scopeShows.length} 场 · 合计余 ${remainSum}/${totalSum} 首 · 未来14天已排 ${scheduledDaysCount} 天(${totalPlannedItems}条)`;
    }
}

function renderScheduleWorkspaceBoard() {
    renderFocusBannerAndInventory();
    const container = document.getElementById('schedule-board-list');
    const todayStr = getTodayStr();

    const dateSet = new Set();
    for (let i = 0; i < 14; i++) {
        dateSet.add(addDaysToDateStr(todayStr, i));
    }
    Object.keys(state.schedules).forEach(d => {
        if (d >= todayStr && Array.isArray(state.schedules[d]) && state.schedules[d].length > 0) {
            dateSet.add(d);
        }
    });

    const sortedDates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));

    const html = sortedDates.map(dateStr => {
        const tasks = state.schedules[dateStr] || [];
        const isToday = dateStr === todayStr;
        const relLabel = getRelativeDateLabel(dateStr);
        const wk = getWeekdayLabel(dateStr);
        const isTarget = state.targetScheduleDate === dateStr;

        const dayBadge = isToday
            ? '<span class="px-2 py-0.5 rounded-full bg-coral text-white text-[10px] font-extrabold">今天</span>'
            : (relLabel !== dateStr.slice(5))
                ? `<span class="px-2 py-0.5 rounded-full bg-forest-mist text-forest text-[10px] font-extrabold">${relLabel}</span>`
                : '';

        const tasksBodyHtml = tasks.length === 0
            ? `
                <div class="py-2 px-3 rounded-xl bg-sage-tint/65 border border-dashed border-sage-border flex items-center justify-between gap-2">
                    <span class="text-xs text-sage-muted">暂无排期（空档）</span>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <button onclick="drawForSpecificDate('${dateStr}')" class="px-2.5 py-1 rounded-full bg-coral-soft hover:bg-coral text-coral hover:text-white text-[11px] font-extrabold flex items-center gap-1 transition cursor-pointer">
                            <i data-lucide="dices" class="w-3 h-3"></i>
                            <span>抽一首填满</span>
                        </button>
                        <button onclick="openBackfillModalForDate('${dateStr}')" class="px-2.5 py-1 rounded-full bg-white hover:bg-forest text-forest hover:text-white border border-sage-border text-[11px] font-bold transition cursor-pointer">
                            + 搜歌
                        </button>
                    </div>
                </div>
            `
            : tasks.map(task => {
                const meta = getComboMeta(task.showId, task.song);
                const isFull = meta.status === 'full';
                const isClip = meta.status === 'clip';
                const hl = meta.highlight || task.highlightSnapshot;
                const songDisplay = formatSongWithRequestTag(task.showId, task.song);

                const statusTag = isFull
                    ? '<span class="px-2 py-0.2 rounded-full bg-emeraldok text-white text-[10px] font-extrabold shrink-0">✓ 已整曲</span>'
                    : isClip
                        ? '<span class="px-2 py-0.2 rounded-full bg-sky-600 text-white text-[10px] font-extrabold shrink-0">✂ 已片段</span>'
                        : '<span class="px-2 py-0.2 rounded-full bg-amberwarm text-white text-[10px] font-extrabold shrink-0">待发布</span>';

                return `
                    <div class="px-2.5 py-1.5 rounded-xl border transition flex flex-col gap-1 ${
                        isFull
                            ? 'bg-emeraldok-soft/55 border-emeraldok/25'
                            : isClip
                                ? 'bg-sky-50/75 border-sky-200'
                                : 'bg-sage-tint/75 border-sage-border'
                    }">
                        <div class="flex items-center justify-between gap-2">
                            <div class="min-w-0 flex-1 flex items-center gap-1.5 flex-wrap">
                                ${statusTag}
                                <span class="text-xs sm:text-sm font-extrabold truncate ${isFull ? 'line-through text-sage-muted' : 'text-sage-ink'}">
                                    ${escapeHtml(task.showTitle)} - ${escapeHtml(songDisplay)}
                                </span>
                            </div>

                            <div class="flex items-center gap-1 shrink-0">
                                <button onclick="setScheduleTaskComboStatus('${dateStr}', '${task.id}', 'clip')" class="px-2 py-0.5 rounded-full text-[10px] font-bold transition ${isClip ? 'bg-sky-600 text-white' : 'bg-white text-sage-muted border border-sage-border hover:border-sky-400'}">
                                    片段
                                </button>
                                <button onclick="setScheduleTaskComboStatus('${dateStr}', '${task.id}', 'full')" class="px-2 py-0.5 rounded-full text-[10px] font-bold transition ${isFull ? 'bg-emeraldok text-white' : 'bg-white text-sage-muted border border-sage-border hover:border-emeraldok'}">
                                    整曲
                                </button>
                                <button onclick="copySingleTaskSnippet('${dateStr}', '${task.id}')" title="复制发布文案" class="p-1 rounded-full bg-white hover:bg-forest hover:text-white text-forest border border-sage-border transition">
                                    <i data-lucide="copy" class="w-3 h-3"></i>
                                </button>
                                <button onclick="removeScheduleTask('${dateStr}', '${task.id}')" title="移除" class="p-1 rounded-full hover:bg-white text-sage-muted hover:text-coral transition">
                                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                                </button>
                            </div>
                        </div>

                        ${hl ? `
                            <div class="text-[11px] text-amberwarm-dark bg-amberwarm-soft/90 px-2 py-0.5 rounded-lg flex items-center gap-1">
                                <i data-lucide="flame" class="w-3 h-3 shrink-0 text-coral"></i>
                                <span class="truncate">${escapeHtml(hl)}</span>
                            </div>
                        ` : ''}
                    </div>
                `;
            }).join('');

        return `
            <div class="bg-white rounded-2xl px-3 py-2 border transition shadow-soft flex flex-col gap-1.5 ${
                isToday
                    ? 'border-coral/50 ring-1 ring-coral/20'
                    : isTarget
                        ? 'border-forest/45'
                        : 'border-sage-border'
            }">
                <div class="flex items-center justify-between gap-2">
                    <div class="flex items-center gap-2">
                        <span class="font-mono text-xs sm:text-sm font-extrabold ${isToday ? 'text-coral' : 'text-sage-ink'}">${dateStr.slice(5)}</span>
                        <span class="text-[11px] font-bold text-sage-muted">${wk}</span>
                        ${dayBadge}
                    </div>

                    ${tasks.length > 0 ? `
                        <div class="flex items-center gap-1.5">
                            <button onclick="drawForSpecificDate('${dateStr}')" class="px-2 py-0.5 rounded-full bg-coral-soft hover:bg-coral text-coral hover:text-white text-[10px] font-bold flex items-center gap-0.5 transition">
                                <i data-lucide="dices" class="w-3 h-3"></i>
                                <span>加抽</span>
                            </button>
                            <button onclick="openBackfillModalForDate('${dateStr}')" class="px-2 py-0.5 rounded-full bg-sage-tint hover:bg-forest text-forest hover:text-white text-[10px] font-bold transition">
                                + 搜歌
                            </button>
                        </div>
                    ` : ''}
                </div>

                <div class="flex flex-col gap-1">
                    ${tasksBodyHtml}
                </div>
            </div>
        `;
    }).join('');

    container.innerHTML = html;
    lucide.createIcons();
}

function copySingleTaskSnippet(dateStr, taskId) {
    const task = (state.schedules[dateStr] || []).find(t => t.id === taskId);
    if (!task) return;
    const meta = getComboMeta(task.showId, task.song);
    const hl = meta.highlight || task.highlightSnapshot;
    const songDisplay = formatSongWithRequestTag(task.showId, task.song);
    const text = `【${dateStr} 发布】${task.showTitle} - ${songDisplay}${hl ? `｜亮点：${hl}` : ''}`;
    copyToClipboard(text);
    showToast('已复制该条排期文案！', 'success');
}

function copyUpcomingScheduleSummary() {
    const todayStr = getTodayStr();
    const dates = Object.keys(state.schedules)
        .filter(d => d >= todayStr && state.schedules[d]?.length > 0)
        .sort((a, b) => a.localeCompare(b));

    if (dates.length === 0) {
        showToast('近期暂无排期可复制，点下方大按钮抽一首吧！', 'warning');
        return;
    }

    const lines = [];
    dates.forEach(d => {
        lines.push(`📅 ${d}（${getWeekdayLabel(d)}）：`);
        state.schedules[d].forEach((t, idx) => {
            const meta = getComboMeta(t.showId, t.song);
            const hl = meta.highlight || t.highlightSnapshot;
            const songDisplay = formatSongWithRequestTag(t.showId, t.song);
            lines.push(`   ${idx + 1}. ${t.showTitle} - ${songDisplay}${hl ? `（亮点：${hl}）` : ''}`);
        });
    });
    copyToClipboard(lines.join('\n'));
    showToast(`已复制近期 ${dates.length} 天的完整排期表！`, 'success');
}

// =====================================================================
// 抽签筛选与抽中确认弹窗交互
// =====================================================================
function toggleDockFilterDrawer(forceState) {
    const drawer = document.getElementById('dock-filter-drawer');
    if (forceState === false) { drawer.classList.add('hidden'); return; }
    if (forceState === true) drawer.classList.remove('hidden');
    else drawer.classList.toggle('hidden');
    lucide.createIcons();
}

function updateQuickDatePills() {
    const today = getTodayStr();
    const map = {
        today: today,
        tomorrow: addDaysToDateStr(today, 1),
        after2: addDaysToDateStr(today, 2)
    };
    document.querySelectorAll('.quick-date-pill').forEach(btn => {
        const key = btn.dataset.quickdate;
        const active = state.targetScheduleDate === map[key];
        btn.className = active
            ? 'quick-date-pill px-2.5 py-1 rounded-full text-[11px] font-bold bg-forest text-white transition'
            : 'quick-date-pill px-2.5 py-1 rounded-full text-[11px] font-semibold bg-sage-tint text-sage-muted hover:text-sage-ink transition';
    });
}

function setTargetScheduleDate(dateStr) {
    if (!dateStr) return;
    state.targetScheduleDate = dateStr;
    document.getElementById('dock-target-date-input').value = dateStr;
    document.getElementById('modal-target-date-input').value = dateStr;

    const rel = getRelativeDateLabel(dateStr);
    document.getElementById('modal-confirm-btn-text').textContent = `确认排入 ${rel} 日程（并复制文案）`;
    updateQuickDatePills();
}

function handleModalTargetDateChange(val) {
    if (val) setTargetScheduleDate(val);
}

function setDrawMode(mode) {
    state.drawMode = mode;
    document.querySelectorAll('.draw-mode-btn').forEach(btn => {
        const active = btn.dataset.mode === mode;
        btn.className = active
            ? 'draw-mode-btn py-1.5 px-2 rounded-lg text-[11px] font-bold bg-forest text-white transition'
            : 'draw-mode-btn py-1.5 px-2 rounded-lg text-[11px] font-semibold text-sage-muted hover:text-sage-ink transition';
    });

    const lockCard = document.getElementById('lock-filter-card');
    if (mode === 'both') {
        lockCard.classList.add('hidden');
    } else {
        lockCard.classList.remove('hidden');
        syncDrawLockOptions();
    }
    updateDrawMetrics();
}

function handlePriorityOnlyToggle(checked) {
    state.priorityOnly = checked;
    updateDrawMetrics();
}

function syncDrawLockOptions() {
    const select = document.getElementById('lock-filter-select');
    if (!select) return;
    const scopeShows = getActiveScopeShows();

    if (state.drawMode === 'lock-show') {
        select.innerHTML = scopeShows.map(sh => {
            const globalIdx = state.shows.findIndex(s => s.id === sh.id);
            return `<option value="${sh.id}">第 ${globalIdx + 1} 场 · ${escapeHtml(sh.title)}</option>`;
        }).join('');
        if (scopeShows.length && !scopeShows.some(s => s.id === state.lockedShowId)) {
            state.lockedShowId = scopeShows[0].id;
        }
        select.value = state.lockedShowId;
        return;
    }

    const songSet = new Set();
    scopeShows.forEach(sh => getEffectiveSetlistForShow(sh.id).forEach(s => songSet.add(s)));
    const allSongs = Array.from(songSet);

    select.innerHTML = allSongs.map(s => `<option value="${escapeHtml(s)}">《${escapeHtml(s)}》</option>`).join('');
    if (allSongs.length && !allSongs.includes(state.lockedSongName)) {
        state.lockedSongName = allSongs[0];
    }
    select.value = state.lockedSongName;
}

function handleLockSelectChange() {
    const val = document.getElementById('lock-filter-select').value;
    if (state.drawMode === 'lock-show') state.lockedShowId = val;
    else state.lockedSongName = val;
    updateDrawMetrics();
}

function getFilteredDrawPool(ignorePrioritySwitch = false) {
    const scopeShows = getActiveScopeShows();
    let pool = getAllDrawableCombos(scopeShows);

    if (state.drawMode === 'lock-song' && state.lockedSongName) {
        pool = pool.filter(c => c.song === state.lockedSongName);
    } else if (state.drawMode === 'lock-show' && state.lockedShowId) {
        pool = pool.filter(c => c.showId === state.lockedShowId);
    }

    if (!ignorePrioritySwitch && state.priorityOnly) {
        pool = pool.filter(c => c.meta.isPriority || Boolean(c.meta.highlight.trim()));
    }
    return pool;
}

function updateDrawMetrics() {
    const baseFiltered = getFilteredDrawPool(true);
    const priorityCandidates = baseFiltered.filter(c => c.meta.isPriority || Boolean(c.meta.highlight.trim()));
    const activePool = getFilteredDrawPool(false);
    const snoozedList = getActiveSnoozedCombos();

    document.getElementById('priority-pool-badge').textContent = priorityCandidates.length;
    document.getElementById('snooze-count-num').textContent = snoozedList.length;
    document.getElementById('dock-pool-badge').textContent = activePool.length;
}

function drawForSpecificDate(dateStr) {
    setTargetScheduleDate(dateStr);
    openDrawModalAndRoll();
}

function openDrawModalAndRoll() {
    const pool = getFilteredDrawPool(false);
    if (pool.length === 0) {
        if (state.priorityOnly) {
            showToast('当前「仅抽有亮点/优先曲目」已全部抽完！可点「筛选」关闭开关', 'warning');
        } else {
            showToast('当前条件下没有可抽组合啦（已发整曲/素材不足已自动排除）', 'warning');
        }
        return;
    }

    toggleDockFilterDrawer(false);
    document.getElementById('modal-target-date-input').value = state.targetScheduleDate;
    const rel = getRelativeDateLabel(state.targetScheduleDate);
    document.getElementById('modal-confirm-btn-text').textContent = `确认排入 ${rel} 日程（并复制文案）`;

    document.getElementById('draw-result-modal').classList.remove('hidden');
    rollInModal();
}

function closeDrawResultModal() {
    if (state.isRolling) return;
    document.getElementById('draw-result-modal').classList.add('hidden');
    state.currentPick = null;
}

function rollInModal() {
    if (state.isRolling) return;
    const pool = getFilteredDrawPool(false);
    if (pool.length === 0) {
        closeDrawResultModal();
        showToast('当前条件池已空！', 'warning');
        return;
    }

    state.isRolling = true;
    document.getElementById('modal-drawn-badges').classList.add('hidden');
    document.getElementById('modal-highlight-box').classList.add('hidden');

    const targetPick = pool[Math.floor(Math.random() * pool.length)];
    let tick = 0;
    const maxTicks = 12;

    const timer = setInterval(() => {
        tick++;
        const randItem = pool[Math.floor(Math.random() * pool.length)];
        document.getElementById('modal-slot-main-title').textContent =
            `${randItem.showTitle} - ${formatSongWithRequestTag(randItem.showId, randItem.song)}`;
        document.getElementById('modal-slot-sub-meta').textContent = `第 ${randItem.showIndex} 场`;

        if (tick >= maxTicks) {
            clearInterval(timer);
            state.isRolling = false;
            state.currentPick = targetPick;
            renderModalDrawnContent(targetPick);
            updateDrawMetrics();

            if (typeof confetti === 'function') {
                confetti({
                    particleCount: 22,
                    spread: 45,
                    origin: { y: 0.45 },
                    colors: ['#1B4332', '#E76F51', '#D97706']
                });
            }
        }
    }, 40);
}

function renderModalDrawnContent(pick) {
    const meta = getComboMeta(pick.showId, pick.song);
    const reqInfo = getShowRequestInfo(pick.showId, pick.song);

    document.getElementById('modal-slot-main-title').textContent =
        `${pick.showTitle} - ${formatSongWithRequestTag(pick.showId, pick.song)}`;

    const subBits = [`第 ${pick.showIndex} 场`];
    if (isShowSpecialSong(pick.showId, pick.song)) {
        subBits.push('单场限定');
    } else if (reqInfo) {
        subBits.push(`点歌第 ${reqInfo.order} 首`);
        if (reqInfo.zone) subBits.push(`${reqInfo.zone}区`);
        if (reqInfo.isOnline) subBits.push('网选');
    }
    document.getElementById('modal-slot-sub-meta').textContent = subBits.join(' · ');

    const badgesBox = document.getElementById('modal-drawn-badges');
    if (meta.status === 'clip') {
        badgesBox.innerHTML = `
            <span class="px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-800 border border-sky-200 text-xs font-extrabold flex items-center gap-1">
                <i data-lucide="scissors" class="w-3 h-3"></i>
                <span>已发过片段（可继续发整曲）</span>
            </span>
        `;
        badgesBox.classList.remove('hidden');
    } else {
        badgesBox.classList.add('hidden');
    }

    const hlBox = document.getElementById('modal-highlight-box');
    const hlText = document.getElementById('modal-highlight-text');
    const priTag = document.getElementById('modal-priority-tag');

    if (meta.isPriority || meta.highlight.trim()) {
        hlBox.classList.remove('hidden');
        if (meta.isPriority) priTag.classList.remove('hidden');
        else priTag.classList.add('hidden');

        hlText.textContent = meta.highlight.trim()
            ? meta.highlight.trim()
            : '已标记为优先发布曲目（暂未填写具体文字备注）';
    } else {
        hlBox.classList.add('hidden');
    }

    lucide.createIcons();
}

async function confirmScheduleFromModal() {
    const pick = state.currentPick;
    if (!pick) return;

    const dateStr = state.targetScheduleDate;
    if (!state.schedules[dateStr]) state.schedules[dateStr] = [];

    const meta = getComboMeta(pick.showId, pick.song);
    const exists = state.schedules[dateStr].some(
        t => t.showId === pick.showId && t.song === pick.song
    );

    if (!exists) {
        state.schedules[dateStr].unshift({
            id: genId('sch'),
            showId: pick.showId,
            showTitle: pick.showTitle,
            song: pick.song,
            logType: 'planned',
            highlightSnapshot: meta.highlight || '',
            createdAt: Date.now()
        });
    }

    const songDisplay = formatSongWithRequestTag(pick.showId, pick.song);
    const hlSuffix = meta.highlight ? `｜亮点：${meta.highlight}` : '';
    copyToClipboard(`【${dateStr} 排期】${pick.showTitle} - ${songDisplay}${hlSuffix}`);

    closeDrawResultModal();
    await saveState();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    updateDrawMetrics();
    showToast(`已排入 ${dateStr} 并复制带亮点文案！`, 'success');
}

async function markFullAndRollAgainInModal() {
    const pick = state.currentPick;
    if (!pick) return;
    updateComboMeta(pick.showId, pick.song, { status: 'full', snoozeUntil: null });
    await saveState();
    renderScheduleWorkspaceBoard();
    showToast(`《${pick.song}》已标为「已发整曲」移出池子，正在重抽...`, 'info');
    state.currentPick = null;
    rollInModal();
}

async function snoozeTwoDaysAndRollAgainInModal() {
    const pick = state.currentPick;
    if (!pick) return;
    const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
    updateComboMeta(pick.showId, pick.song, { snoozeUntil: Date.now() + twoDaysMs });
    await saveState();
    showToast(`《${pick.song}》已暂缓 2 天，正在重抽...`, 'info');
    state.currentPick = null;
    rollInModal();
}

async function markInsufficientAndRollAgainInModal() {
    const pick = state.currentPick;
    if (!pick) return;
    updateComboMeta(pick.showId, pick.song, { status: 'insufficient', snoozeUntil: null });
    await saveState();
    showToast(`《${pick.song}》已标为「素材不足」剔除，正在重抽...`, 'warning');
    state.currentPick = null;
    rollInModal();
}

function openSnoozeInspectModal() {
    const list = getActiveSnoozedCombos();
    if (list.length === 0) {
        showToast('当前没有处于 2 天暂缓冷却中的曲目', 'info');
        return;
    }
    toggleDockFilterDrawer(false);
    openHiddenLibraryFromDrawer('excluded');
    showToast(`当前有 ${list.length} 首曲目处于 2 天暂缓中，可在此一键恢复`, 'info');
}

async function setScheduleTaskComboStatus(dateStr, taskId, targetStatus) {
    const tasks = state.schedules[dateStr] || [];
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    const currentStatus = getComboMeta(task.showId, task.song).status;
    const nextStatus = currentStatus === targetStatus ? 'pending' : targetStatus;

    updateComboMeta(task.showId, task.song, { status: nextStatus, snoozeUntil: null });
    task.logType = nextStatus === 'full' ? 'full' : (nextStatus === 'clip' ? 'clip' : 'planned');

    await saveState();
    renderScheduleWorkspaceBoard();
    updateDrawMetrics();
    renderSetlistView();
    renderCalendarView();

    const msgMap = {
        full: '已标为「已发整曲」，自动移出抽签池',
        clip: '已标为「已发片段」，整曲仍在抽签池中',
        pending: '已恢复为「待发布」状态'
    };
    showToast(msgMap[nextStatus], nextStatus === 'full' ? 'success' : 'info');
}

async function removeScheduleTask(dateStr, taskId) {
    if (!state.schedules[dateStr]) return;
    state.schedules[dateStr] = state.schedules[dateStr].filter(t => t.id !== taskId);
    if (state.schedules[dateStr].length === 0) delete state.schedules[dateStr];
    await saveState();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    updateDrawMetrics();
    showToast('已移除该排期条目', 'info');
}

// =====================================================================
// 全局实时搜索补录/排期弹窗
// =====================================================================
function openBackfillModalForDate(dateStr) {
    state.backfillModalDate = dateStr || getTodayStr();
    document.getElementById('backfill-modal-date-input').value = state.backfillModalDate;

    const defaultType = state.backfillModalDate < getTodayStr() ? 'full' : 'pending';
    setCalAddStatusType(defaultType);

    document.getElementById('backfill-modal-search-input').value = '';
    document.getElementById('backfill-search-modal').classList.remove('hidden');
    renderBackfillModalResults();
    lucide.createIcons();
}

function closeBackfillModal() {
    document.getElementById('backfill-search-modal').classList.add('hidden');
}

function handleBackfillModalDateChange(val) {
    if (val) {
        state.backfillModalDate = val;
        const defaultType = val < getTodayStr() ? 'full' : 'pending';
        setCalAddStatusType(defaultType);
    }
}

function setCalAddStatusType(type) {
    state.calAddStatusType = type;
    document.querySelectorAll('.cal-add-type-btn').forEach(btn => {
        const active = btn.dataset.caltype === type;
        if (!active) {
            btn.className = 'cal-add-type-btn py-1.5 px-2 rounded-lg text-[11px] font-semibold text-sage-muted hover:text-sage-ink transition';
        } else if (type === 'full') {
            btn.className = 'cal-add-type-btn py-1.5 px-2 rounded-lg text-[11px] font-bold bg-emeraldok text-white transition';
        } else if (type === 'clip') {
            btn.className = 'cal-add-type-btn py-1.5 px-2 rounded-lg text-[11px] font-bold bg-sky-600 text-white transition';
        } else {
            btn.className = 'cal-add-type-btn py-1.5 px-2 rounded-lg text-[11px] font-bold bg-coral text-white transition';
        }
    });
}

function renderBackfillModalResults() {
    const kw = (document.getElementById('backfill-modal-search-input').value || '').trim().toLowerCase();
    const container = document.getElementById('backfill-modal-results-list');

    const matches = [];
    state.shows.forEach((sh, idx) => {
        const songs = getEffectiveSetlistForShow(sh.id);
        songs.forEach(song => {
            const songDisplay = formatSongWithRequestTag(sh.id, song);
            const label = `第${idx + 1}场 ${sh.title} ${songDisplay}`.toLowerCase();
            if (!kw || label.includes(kw)) {
                matches.push({
                    showId: sh.id,
                    showIndex: idx + 1,
                    showTitle: sh.title,
                    song,
                    songDisplay,
                    meta: getComboMeta(sh.id, song)
                });
            }
        });
    });

    if (matches.length === 0) {
        container.innerHTML = `<div class="py-5 text-center text-xs text-sage-muted bg-sage-tint/60 rounded-xl">未搜索到匹配组合，请换个关键词</div>`;
        return;
    }

    const sliced = matches.slice(0, 40);
    container.innerHTML = sliced.map(item => {
        const statusBadge = item.meta.status === 'full'
            ? '<span class="text-[10px] text-emeraldok font-bold">已整曲</span>'
            : item.meta.status === 'clip'
                ? '<span class="text-[10px] text-sky-600 font-bold">已片段</span>'
                : '<span class="text-[10px] text-sage-muted">待发</span>';

        return `
            <button onclick="quickAddFromBackfillModal('${escapeJs(item.showId)}', '${escapeJs(item.song)}')" class="w-full text-left px-3 py-2 rounded-xl bg-sage-tint/70 hover:bg-forest-mist border border-sage-border flex items-center justify-between gap-2 transition cursor-pointer">
                <div class="min-w-0">
                    <p class="text-xs font-extrabold text-sage-ink truncate">${escapeHtml(item.showTitle)} - ${escapeHtml(item.songDisplay)}</p>
                    <p class="text-[10px] text-sage-muted truncate">第 ${item.showIndex} 场</p>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                    ${statusBadge}
                    <span class="px-2.5 py-0.5 rounded-full bg-forest text-white text-[10px] font-bold">+ 选入</span>
                </div>
            </button>
        `;
    }).join('') + (matches.length > 40 ? `<p class="text-center text-[10px] text-sage-muted py-1">已显示前 40 条，输入更精确关键词可缩小范围</p>` : '');
}

async function quickAddFromBackfillModal(showId, song) {
    const dateStr = state.backfillModalDate;
    const showObj = state.shows.find(s => s.id === showId);
    if (!showObj) return;

    if (!state.schedules[dateStr]) state.schedules[dateStr] = [];
    const type = state.calAddStatusType;
    const meta = getComboMeta(showId, song);

    const existing = state.schedules[dateStr].find(t => t.showId === showId && t.song === song);
    if (!existing) {
        state.schedules[dateStr].unshift({
            id: genId('sch'),
            showId,
            showTitle: showObj.title,
            song,
            logType: type === 'pending' ? 'planned' : type,
            highlightSnapshot: meta.highlight || '',
            createdAt: Date.now()
        });
    } else {
        existing.logType = type === 'pending' ? 'planned' : type;
    }

    if (type === 'full') {
        updateComboMeta(showId, song, { status: 'full', snoozeUntil: null });
    } else if (type === 'clip' && meta.status !== 'full') {
        updateComboMeta(showId, song, { status: 'clip', snoozeUntil: null });
    }

    await saveState();
    renderScheduleWorkspaceBoard();
    renderCalendarView();
    updateDrawMetrics();
    showToast(`已将 ${showObj.title} - 《${song}》写入 ${dateStr}`, 'success');
}

// =====================================================================
// 视图 2：当日记录 / 散场速记逻辑 (Tab: notes)
// =====================================================================
function renderNotesView() {
    const showSel = document.getElementById('notes-show-select');
    if (!state.shows.length) return;

    if (!state.shows.some(s => s.id === state.selectedNotesShowId)) {
        state.selectedNotesShowId = state.shows[state.shows.length - 1].id;
    }

    showSel.innerHTML = state.shows.map((sh, idx) =>
        `<option value="${sh.id}">第 ${idx + 1} 场 · ${escapeHtml(sh.title)}</option>`
    ).join('');
    showSel.value = state.selectedNotesShowId;

    document.getElementById('notes-freeform-textarea').value = state.showNotes[state.selectedNotesShowId] || '';

    renderNotesSongPicker();
    renderNotesSavedHighlightsList();
}

function handleNotesShowChange() {
    state.selectedNotesShowId = document.getElementById('notes-show-select').value;
    state.selectedNotesSong = '';
    document.getElementById('notes-song-filter-input').value = '';
    renderNotesView();
}

function stepNotesShow(delta) {
    const idx = state.shows.findIndex(s => s.id === state.selectedNotesShowId);
    if (idx === -1) return;
    const next = Math.max(0, Math.min(state.shows.length - 1, idx + delta));
    state.selectedNotesShowId = state.shows[next].id;
    state.selectedNotesSong = '';
    renderNotesView();
}

function renderNotesSongPicker() {
    const showId = state.selectedNotesShowId;
    const songs = getEffectiveSetlistForShow(showId);
    const keyword = (document.getElementById('notes-song-filter-input').value || '').trim().toLowerCase();
    const filtered = songs.filter(s => !keyword || s.toLowerCase().includes(keyword));

    const songSel = document.getElementById('notes-song-select');
    if (filtered.length === 0) {
        songSel.innerHTML = '<option value="">无匹配歌曲</option>';
        return;
    }

    songSel.innerHTML = filtered.map(s => {
        const m = getComboMeta(showId, s);
        const flag = (m.isPriority || m.highlight) ? ' 🔥' : '';
        return `<option value="${escapeHtml(s)}">${escapeHtml(formatSongWithRequestTag(showId, s))}${flag}</option>`;
    }).join('');

    if (!filtered.includes(state.selectedNotesSong)) {
        state.selectedNotesSong = filtered[0];
    }
    songSel.value = state.selectedNotesSong;
    loadSelectedNotesSongEditor();
}

function handleNotesSongSelectChange() {
    state.selectedNotesSong = document.getElementById('notes-song-select').value;
    loadSelectedNotesSongEditor();
}

function loadSelectedNotesSongEditor() {
    const showId = state.selectedNotesShowId;
    const song = state.selectedNotesSong;
    if (!showId || !song) return;

    const meta = getComboMeta(showId, song);
    document.getElementById('notes-editing-song-title').textContent = formatSongWithRequestTag(showId, song);
    document.getElementById('notes-highlight-input').value = meta.highlight || '';
    document.getElementById('notes-priority-checkbox').checked = Boolean(meta.isPriority);
}

async function saveCurrentSongHighlight() {
    const showId = state.selectedNotesShowId;
    const song = state.selectedNotesSong;
    if (!showId || !song) return;

    const highlight = document.getElementById('notes-highlight-input').value.trim();
    const isPriority = document.getElementById('notes-priority-checkbox').checked;

    updateComboMeta(showId, song, { highlight, isPriority });
    await saveState();
    renderNotesSongPicker();
    renderNotesSavedHighlightsList();
    updateDrawMetrics();
    showToast(`已保存《${song}》的散场亮点笔记！`, 'success');
}

function renderNotesSavedHighlightsList() {
    const showId = state.selectedNotesShowId;
    const songs = getEffectiveSetlistForShow(showId);
    const container = document.getElementById('notes-saved-highlights-list');

    const highlightedSongs = songs.filter(s => {
        const m = getComboMeta(showId, s);
        return m.isPriority || Boolean(m.highlight.trim());
    });

    if (highlightedSongs.length === 0) {
        container.innerHTML = `<div class="py-3 text-center text-xs text-sage-muted bg-sage-tint/60 rounded-xl">本场暂未标记任何歌曲亮点</div>`;
        return;
    }

    container.innerHTML = highlightedSongs.map(s => {
        const m = getComboMeta(showId, s);
        return `
            <div onclick="quickPickNotesSong('${escapeJs(s)}')" class="px-3 py-2 rounded-xl bg-amberwarm-soft/75 border border-amberwarm/35 flex items-center justify-between gap-2 cursor-pointer hover:bg-amberwarm-soft transition">
                <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-1.5">
                        <span class="text-xs font-extrabold text-sage-ink">${escapeHtml(formatSongWithRequestTag(showId, s))}</span>
                        ${m.isPriority ? '<span class="px-1.5 py-0.2 rounded-full bg-coral text-white text-[9px] font-bold">🔥优先发</span>' : ''}
                    </div>
                    <p class="text-[11px] text-amberwarm-dark truncate mt-0.5">${escapeHtml(m.highlight || '（已标优先，无文字备注）')}</p>
                </div>
                <i data-lucide="pencil" class="w-3.5 h-3.5 text-amberwarm-dark shrink-0"></i>
            </div>
        `;
    }).join('');

    lucide.createIcons();
}

function quickPickNotesSong(songName) {
    state.selectedNotesSong = songName;
    document.getElementById('notes-song-filter-input').value = '';
    renderNotesSongPicker();
}

function autoSaveShowFreeformNoteDebounced() {
    clearTimeout(freeformSaveTimer);
    freeformSaveTimer = setTimeout(() => {
        const showId = state.selectedNotesShowId;
        if (!showId) return;
        const text = document.getElementById('notes-freeform-textarea').value.trim();
        if (text) state.showNotes[showId] = text;
        else delete state.showNotes[showId];
        saveState();
        if (state.selectedSetlistShowId === showId) {
            const setlistDiary = document.getElementById('setlist-diary-textarea');
            if (setlistDiary) setlistDiary.value = text;
        }
    }, 500);
}

async function saveShowFreeformNote() {
    const showId = state.selectedNotesShowId;
    if (!showId) return;
    const text = document.getElementById('notes-freeform-textarea').value.trim();
    if (text) state.showNotes[showId] = text;
    else delete state.showNotes[showId];
    await saveState();
    showToast('本场自由速记已保存，将同步展示在场次歌单页！', 'success');
}

// =====================================================================
// 视图 3：场次歌单（顶部 Summary 亮点日记 + 弹窗录点歌/限定 + 3分组置顶严格一歌一行）
// =====================================================================
function autoSaveSetlistDiaryDebounced() {
    const hint = document.getElementById('setlist-diary-saved-hint');
    if (hint) hint.textContent = '保存中...';
    clearTimeout(setlistDiaryDebounceTimer);
    setlistDiaryDebounceTimer = setTimeout(async () => {
        const showId = state.selectedSetlistShowId;
        if (!showId) return;
        const text = (document.getElementById('setlist-diary-textarea').value || '').trim();
        if (text) state.showNotes[showId] = text;
        else delete state.showNotes[showId];
        await saveState();
        if (hint) hint.textContent = '已保存 · 同步当日记录';
        if (state.selectedNotesShowId === showId) {
            const notesTa = document.getElementById('notes-freeform-textarea');
            if (notesTa) notesTa.value = text;
        }
    }, 500);
}

function openSmartEntryModal(category = 'request') {
    setSmartEntryCategory(category);
    document.getElementById('setlist-quick-request-input').value = '';
    renderRecentTopRequestsBar();
    document.getElementById('smart-entry-modal').classList.remove('hidden');
    lucide.createIcons();
    setTimeout(() => document.getElementById('setlist-quick-request-input').focus(), 50);
}

function closeSmartEntryModal() {
    document.getElementById('smart-entry-modal').classList.add('hidden');
}

function setSmartEntryCategory(cat) {
    state.smartEntryCategory = cat;
    const reqBtn = document.getElementById('entry-cat-request-btn');
    const spcBtn = document.getElementById('entry-cat-special-btn');
    const hintEl = document.getElementById('smart-entry-hint-text');

    if (cat === 'special') {
        spcBtn.className = 'py-1.5 px-2.5 rounded-lg text-xs font-extrabold bg-forest text-white shadow-2xs transition';
        reqBtn.className = 'py-1.5 px-2.5 rounded-lg text-xs font-bold text-sage-muted hover:text-sage-ink transition';
        hintEl.innerHTML = '录入<strong>单场限定曲目</strong>（将置于列表最顶端第一组），括号内容自动提取为亮点备注，空格或逗号分隔多个。';
    } else {
        reqBtn.className = 'py-1.5 px-2.5 rounded-lg text-xs font-extrabold bg-coral text-white shadow-2xs transition';
        spcBtn.className = 'py-1.5 px-2.5 rounded-lg text-xs font-bold text-sage-muted hover:text-sage-ink transition';
        hintEl.innerHTML = '支持空格或逗号分隔多个，例：<code class="bg-sage-tint px-1 rounded text-sage-ink">a女鞋(+意外) b绅士 意外（清唱副歌）</code>（第3首起默认网选，括号内容自动提入备注）';
    }
}

function renderRecentTopRequestsBar() {
    const bar = document.getElementById('recent-top-requests-bar');
    if (!bar) return;
    const freq = {};
    Object.values(state.showRequests || {}).forEach(list => {
        if (!Array.isArray(list)) return;
        list.forEach(item => {
            if (item.song) freq[item.song] = (freq[item.song] || 0) + 1;
        });
    });
    const sorted = Object.entries(freq).sort((a, b) => b[1] - a[1]).map(e => e[0]);
    const poolExtras = [
        '女鞋', '绅士', '意外', '方圆几里', '迟迟', '洛城', '野心', '渡',
        '其实', '认真的雪', '演员', '丑八怪', '动物世界', '怪咖', '粉钻',
        '违背的青春', '骆驼', '媚人', '天外来物', '深深爱过你', '跃'
    ];
    poolExtras.forEach(name => {
        if (!sorted.includes(name)) sorted.push(name);
    });

    bar.innerHTML = sorted.slice(0, 18).map(name => `
        <button type="button" onclick="appendTokenToSmartEntryInput('${escapeJs(name)}')" class="shrink-0 px-2.5 py-1 rounded-full bg-sage-tint hover:bg-coral hover:text-white text-sage-ink border border-sage-border text-[11px] font-bold transition cursor-pointer">
            + ${escapeHtml(name)}
        </button>
    `).join('');
}

function appendTokenToSmartEntryInput(songName) {
    const input = document.getElementById('setlist-quick-request-input');
    if (!input) return;
    const cur = input.value.trim();
    input.value = cur ? `${cur} ${songName}` : songName;
    input.focus();
}

async function submitSmartEntryFromModal() {
    const showId = state.selectedSetlistShowId;
    if (!showId) return;
    const input = document.getElementById('setlist-quick-request-input');
    const raw = (input.value || '').trim();
    if (!raw) {
        showToast('请输入曲目名称', 'warning');
        return;
    }

    const defaultPriority = document.getElementById('quick-req-priority-check').checked;
    const isSpecialMode = state.smartEntryCategory === 'special';

    if (isSpecialMode) {
        if (!Array.isArray(state.showSpecials[showId])) state.showSpecials[showId] = [];
        const parsedItems = parseSmartRequestInput(raw, 0);
        if (parsedItems.length === 0) {
            showToast('未识别到有效歌名', 'warning');
            return;
        }
        parsedItems.forEach(item => {
            if (!state.showSpecials[showId].includes(item.song)) {
                state.showSpecials[showId].push(item.song);
            }
            if (item.extractedNote || defaultPriority) {
                const prevMeta = getComboMeta(showId, item.song);
                updateComboMeta(showId, item.song, {
                    highlight: item.extractedNote || prevMeta.highlight,
                    isPriority: Boolean(defaultPriority || item.extractedNote || prevMeta.isPriority)
                });
            }
        });
        closeSmartEntryModal();
        await saveState();
        renderSetlistView();
        renderFocusBannerAndInventory();
        updateDrawMetrics();
        showToast(`已置顶加入 ${parsedItems.length} 首「单场限定」`, 'success');
    } else {
        if (!Array.isArray(state.showRequests[showId])) state.showRequests[showId] = [];
        const existingCount = state.showRequests[showId].length;
        const parsedItems = parseSmartRequestInput(raw, existingCount);
        if (parsedItems.length === 0) {
            showToast('未识别到有效歌名', 'warning');
            return;
        }
        parsedItems.forEach(item => {
            const sameIdx = state.showRequests[showId].findIndex(r => r.song === item.song);
            if (sameIdx !== -1) {
                state.showRequests[showId][sameIdx] = {
                    song: item.song,
                    order: item.order,
                    zone: item.zone,
                    isOnline: item.isOnline
                };
            } else {
                state.showRequests[showId].push({
                    song: item.song,
                    order: item.order,
                    zone: item.zone,
                    isOnline: item.isOnline
                });
            }

            if (item.extractedNote || defaultPriority) {
                const prevMeta = getComboMeta(showId, item.song);
                updateComboMeta(showId, item.song, {
                    highlight: item.extractedNote || prevMeta.highlight,
                    isPriority: Boolean(defaultPriority || item.extractedNote || prevMeta.isPriority)
                });
            }
        });
        closeSmartEntryModal();
        await saveState();
        renderSetlistView();
        renderFocusBannerAndInventory();
        updateDrawMetrics();
        showToast(`已录入 ${parsedItems.length} 首点歌（置顶至第二组）`, 'success');
    }
}

async function cycleSetlistRequestZone(songName) {
    const showId = state.selectedSetlistShowId;
    const info = getShowRequestInfo(showId, songName);
    if (!info) return;
    const zones = ['', 'A', 'B', 'C', 'D'];
    info.zone = zones[(zones.indexOf(info.zone || '') + 1) % zones.length];
    await saveState();
    renderSetlistView();
}

async function toggleSetlistRequestOnline(songName) {
    const showId = state.selectedSetlistShowId;
    const info = getShowRequestInfo(showId, songName);
    if (!info) return;
    info.isOnline = !info.isOnline;
    await saveState();
    renderSetlistView();
}

async function editSetlistInlineNote(songName) {
    const showId = state.selectedSetlistShowId;
    const meta = getComboMeta(showId, songName);
    const val = prompt(`编辑《${songName}》的现场亮点 / 连点加唱备注（留空清除）：`, meta.highlight || '');
    if (val === null) return;
    const trimmed = val.trim();
    updateComboMeta(showId, songName, {
        highlight: trimmed,
        isPriority: Boolean(trimmed) || meta.isPriority
    });
    await saveState();
    renderSetlistView();
    updateDrawMetrics();
}

function renderSingleSetlistRowHtml(showId, song, rowNumber, groupType, reqInfo = null) {
    const meta = getComboMeta(showId, song);
    const isExcluded = meta.status === 'full' || meta.status === 'insufficient';

    const statusOptions = [
        { key: 'pending', label: '待', title: '待发', activeCls: 'bg-forest text-white' },
        { key: 'clip', label: '片', title: '已发片段', activeCls: 'bg-sky-600 text-white' },
        { key: 'full', label: '整', title: '已发整曲', activeCls: 'bg-emeraldok text-white' },
        { key: 'insufficient', label: '缺', title: '素材不足', activeCls: 'bg-rose-600 text-white' }
    ];

    const pillsHtml = statusOptions.map(opt => {
        const active = meta.status === opt.key;
        return `
            <button onclick="changeSetlistSongStatus('${escapeJs(song)}', '${opt.key}')" title="${opt.title}" class="w-5 h-5 rounded-full text-[10px] font-extrabold flex items-center justify-center transition cursor-pointer ${
                active ? opt.activeCls : 'bg-white text-sage-muted hover:text-sage-ink border border-sage-border/80'
            }">
                ${opt.label}
            </button>
        `;
    }).join('');

    let prefixBadgeHtml = '';
    let rowTintCls = 'bg-sage-tint/75 border-sage-border';

    if (groupType === 'special') {
        prefixBadgeHtml = `<span class="px-1 py-0.2 rounded bg-forest text-white text-[9px] font-extrabold shrink-0">限定</span>`;
        rowTintCls = 'bg-forest-mist/60 border-forest/25';
    } else if (groupType === 'request' && reqInfo) {
        prefixBadgeHtml = `
            <span class="px-1 py-0.2 rounded bg-coral text-white text-[9px] font-extrabold shrink-0">点${reqInfo.order}</span>
            <button onclick="cycleSetlistRequestZone('${escapeJs(song)}')" title="切换 A/B/C/D 方位或留空" class="px-1 py-0.2 rounded border text-[9px] font-bold shrink-0 cursor-pointer ${
                reqInfo.zone ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-white border-sage-border text-sage-muted'
            }">${reqInfo.zone ? reqInfo.zone : '位'}</button>
            <button onclick="toggleSetlistRequestOnline('${escapeJs(song)}')" title="切换网选/现场" class="px-1 py-0.2 rounded border text-[9px] font-bold shrink-0 cursor-pointer ${
                reqInfo.isOnline ? 'bg-purple-50 border-purple-200 text-purple-700' : 'bg-white border-sage-border text-sage-muted'
            }">${reqInfo.isOnline ? '网' : '现'}</button>
        `;
        rowTintCls = 'bg-coral-soft/40 border-coral/25';
    }

    if (isExcluded) {
        rowTintCls = 'bg-sage-tint/45 border-sage-border/60 opacity-75';
    } else if (meta.status === 'clip') {
        rowTintCls = 'bg-sky-50/55 border-sky-200';
    }

    const noteChipHtml = meta.highlight
        ? `<button onclick="editSetlistInlineNote('${escapeJs(song)}')" title="${escapeHtml(meta.highlight)}" class="max-w-[76px] truncate px-1 py-0.2 rounded bg-amberwarm-soft text-amberwarm-dark text-[9px] font-semibold shrink-0 cursor-pointer">${escapeHtml(meta.highlight)}</button>`
        : `<button onclick="editSetlistInlineNote('${escapeJs(song)}')" title="添加亮点或备注" class="text-[10px] text-sage-muted/65 hover:text-forest shrink-0 cursor-pointer">+</button>`;

    return `
        <div class="px-2 py-1.5 rounded-xl border transition flex items-center justify-between gap-1 flex-nowrap min-w-0 ${rowTintCls}">
            <div class="flex items-center gap-1 min-w-0 flex-1 flex-nowrap overflow-hidden">
                <span class="w-4.5 h-4.5 px-1 rounded bg-white text-forest font-mono font-extrabold text-[10px] flex items-center justify-center shrink-0">
                    ${rowNumber}
                </span>
                ${prefixBadgeHtml}
                <span onclick="openRenameModal('setlist', '${escapeJs(song)}')" title="${escapeHtml(song)}" class="text-xs font-extrabold truncate cursor-pointer hover:text-forest ${isExcluded ? 'line-through text-sage-muted' : 'text-sage-ink'}">
                    ${escapeHtml(song)}
                </span>
                ${meta.isPriority ? '<span class="text-[9px] shrink-0">🔥</span>' : ''}
                ${noteChipHtml}
                ${meta.isSnoozed ? '<span class="px-1 rounded bg-amberwarm-soft text-amberwarm-dark text-[9px] font-bold shrink-0">2d</span>' : ''}
            </div>

            <div class="flex items-center gap-0.5 shrink-0 flex-nowrap">
                ${pillsHtml}
                <button onclick="removeSetlistSongByGroup('${escapeJs(song)}', '${groupType}')" title="本场移除" class="p-0.5 rounded hover:bg-white text-sage-muted hover:text-coral transition ml-0.5 cursor-pointer">
                    <i data-lucide="x" class="w-3 h-3"></i>
                </button>
            </div>
        </div>
    `;
}

function renderSetlistView() {
    const select = document.getElementById('setlist-show-select');
    if (!state.shows.length) return;

    if (!state.shows.some(s => s.id === state.selectedSetlistShowId)) {
        state.selectedSetlistShowId = state.shows[0].id;
    }

    select.innerHTML = state.shows.map((sh, idx) =>
        `<option value="${sh.id}">第 ${idx + 1} 场 · ${escapeHtml(sh.title)}</option>`
    ).join('');
    select.value = state.selectedSetlistShowId;

    const showId = state.selectedSetlistShowId;
    const diaryTa = document.getElementById('setlist-diary-textarea');
    if (diaryTa) {
        diaryTa.value = state.showNotes[showId] || '';
    }

    const { specials, requests, regular } = getGroupedSetlistForShow(showId);
    const hasCustom = Boolean(state.showOverrides[showId]?.customList) || specials.length > 0 || requests.length > 0;
    const resetBtn = document.getElementById('setlist-reset-override-btn');
    if (resetBtn) resetBtn.classList.toggle('hidden', !hasCustom);

    const allSongs = [...specials, ...requests.map(r => r.song), ...regular];
    const total = allSongs.length;
    let fullCnt = 0, clipCnt = 0, insuffCnt = 0, pendingCnt = 0;

    allSongs.forEach(s => {
        const st = getComboMeta(showId, s).status;
        if (st === 'full') fullCnt++;
        else if (st === 'clip') clipCnt++;
        else if (st === 'insufficient') insuffCnt++;
        else pendingCnt++;
    });

    document.getElementById('setlist-stats-text').innerHTML = `
        <span>当场共 <strong class="font-mono text-forest">${total}</strong> 首</span>
        <span class="text-emeraldok">整曲 ${fullCnt}</span>
        <span class="text-sky-600">片段 ${clipCnt}</span>
        <span class="text-rose-600">不足 ${insuffCnt}</span>
        <span class="text-coral">剩可抽 ${pendingCnt + clipCnt}</span>
    `;

    const safeTotal = total || 1;
    document.getElementById('prog-bar-full').style.width = `${(fullCnt / safeTotal) * 100}%`;
    document.getElementById('prog-bar-clip').style.width = `${(clipCnt / safeTotal) * 100}%`;
    document.getElementById('prog-bar-insuff').style.width = `${(insuffCnt / safeTotal) * 100}%`;

    const listEl = document.getElementById('setlist-songs-list');
    if (total === 0) {
        listEl.innerHTML = `<div class="py-6 text-center text-xs text-sage-muted bg-sage-tint/60 rounded-xl">本场暂无曲目</div>`;
        return;
    }

    let htmlParts = [];
    let seq = 1;

    // 第一组：单场限定（最优先置顶）
    if (specials.length > 0) {
        htmlParts.push(`
            <div class="flex items-center justify-between pt-0.5 pb-1">
                <span class="text-[11px] font-extrabold text-forest flex items-center gap-1">
                    <span class="w-1.5 h-1.5 rounded-full bg-forest"></span>
                    <span>一、单场限定（最优先 · ${specials.length} 首）</span>
                </span>
                <button onclick="openSmartEntryModal('special')" class="text-[10px] font-bold text-forest hover:underline">+ 追加限定</button>
            </div>
            <div class="setlist-two-col-grid">
                ${specials.map(song => renderSingleSetlistRowHtml(showId, song, seq++, 'special', null)).join('')}
            </div>
        `);
    }

    // 第二组：点歌（第二优先）
    if (requests.length > 0) {
        htmlParts.push(`
            <div class="flex items-center justify-between ${specials.length > 0 ? 'pt-2.5' : 'pt-0.5'} pb-1">
                <span class="text-[11px] font-extrabold text-coral flex items-center gap-1">
                    <span class="w-1.5 h-1.5 rounded-full bg-coral"></span>
                    <span>二、现场与网选点歌（第二优先 · ${requests.length} 首）</span>
                </span>
                <button onclick="openSmartEntryModal('request')" class="text-[10px] font-bold text-coral hover:underline">+ 继续点歌</button>
            </div>
            <div class="setlist-two-col-grid">
                ${requests.map(req => renderSingleSetlistRowHtml(showId, req.song, seq++, 'request', req)).join('')}
            </div>
        `);
    }

    // 第三组：常规歌单
    if (regular.length > 0) {
        htmlParts.push(`
            <div class="flex items-center justify-between ${(specials.length > 0 || requests.length > 0) ? 'pt-2.5' : 'pt-0.5'} pb-1">
                <span class="text-[11px] font-extrabold text-sage-muted flex items-center gap-1">
                    <span class="w-1.5 h-1.5 rounded-full bg-sage-muted"></span>
                    <span>三、常规固定歌单（${regular.length} 首）</span>
                </span>
            </div>
            <div class="setlist-two-col-grid">
                ${regular.map(song => renderSingleSetlistRowHtml(showId, song, seq++, 'regular', null)).join('')}
            </div>
        `);
    }

    listEl.innerHTML = htmlParts.join('');
    lucide.createIcons();
}

function handleSetlistShowChange() {
    state.selectedSetlistShowId = document.getElementById('setlist-show-select').value;
    renderSetlistView();
}

function stepSelectedShow(delta) {
    const idx = state.shows.findIndex(s => s.id === state.selectedSetlistShowId);
    if (idx === -1) return;
    const next = Math.max(0, Math.min(state.shows.length - 1, idx + delta));
    state.selectedSetlistShowId = state.shows[next].id;
    renderSetlistView();
}

async function changeSetlistSongStatus(songName, newStatus) {
    const showId = state.selectedSetlistShowId;
    if (!showId) return;
    updateComboMeta(showId, songName, { status: newStatus, snoozeUntil: null });
    await saveState();
    renderSetlistView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
}

function ensureShowOverrideList(showId) {
    if (!state.showOverrides[showId] || !Array.isArray(state.showOverrides[showId].customList)) {
        state.showOverrides[showId] = { customList: getBaseRegularSetlistForShow(showId) };
    }
    return state.showOverrides[showId].customList;
}

async function removeSetlistSongByGroup(songName, groupType) {
    const showId = state.selectedSetlistShowId;
    if (!showId) return;

    if (groupType === 'special' && Array.isArray(state.showSpecials[showId])) {
        state.showSpecials[showId] = state.showSpecials[showId].filter(s => s !== songName);
    } else if (groupType === 'request' && Array.isArray(state.showRequests[showId])) {
        state.showRequests[showId] = state.showRequests[showId].filter(r => r.song !== songName);
        state.showRequests[showId].forEach((r, i) => { r.order = i + 1; });
    } else {
        const list = ensureShowOverrideList(showId);
        const pos = list.indexOf(songName);
        if (pos !== -1) list.splice(pos, 1);
    }

    await saveState();
    renderSetlistView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
    showToast(`已从本场移除《${songName}》`, 'info');
}

async function resetCurrentShowOverride() {
    const showId = state.selectedSetlistShowId;
    if (!showId) return;
    delete state.showOverrides[showId];
    delete state.showSpecials[showId];
    delete state.showRequests[showId];
    await saveState();
    renderSetlistView();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
    showToast('已恢复规则推演歌单', 'success');
}

function openRenameModal(mode, oldName, baseIndex = -1) {
    state.renameContext = { mode, index: baseIndex, oldName };
    document.getElementById('rename-modal-input').value = oldName;
    const scopeBox = document.getElementById('rename-scope-options');
    scopeBox.innerHTML = mode === 'base'
        ? `<button onclick="confirmRenameSong('global-base')" class="w-full py-2.5 rounded-full bg-forest hover:bg-forest-light text-white text-xs font-bold transition">保存基准歌名修改</button>`
        : `
            <button onclick="confirmRenameSong('show-only')" class="w-full py-2.5 rounded-full bg-forest hover:bg-forest-light text-white text-xs font-bold transition">仅修改本场歌单</button>
            <button onclick="confirmRenameSong('global-base')" class="w-full py-2 rounded-full bg-sage-tint hover:bg-[#E1E8E4] text-sage-ink text-xs font-bold transition">同步修改默认基准歌单</button>
        `;
    document.getElementById('rename-modal').classList.remove('hidden');
}

function closeRenameModal() {
    document.getElementById('rename-modal').classList.add('hidden');
    state.renameContext = null;
}

async function confirmRenameSong(scope) {
    if (!state.renameContext) return;
    const newName = document.getElementById('rename-modal-input').value.trim().replace(/^[《<【「]+|[》>】」]+$/g, '');
    if (!newName) { showToast('歌名不能为空', 'warning'); return; }
    const { mode, index, oldName } = state.renameContext;

    if (scope === 'show-only' && mode === 'setlist') {
        const showId = state.selectedSetlistShowId;
        if (Array.isArray(state.showSpecials[showId])) {
            const sIdx = state.showSpecials[showId].indexOf(oldName);
            if (sIdx !== -1) state.showSpecials[showId][sIdx] = newName;
        }
        const reqInfo = getShowRequestInfo(showId, oldName);
        if (reqInfo) reqInfo.song = newName;
        const list = ensureShowOverrideList(showId);
        const pos = list.indexOf(oldName);
        if (pos !== -1) list[pos] = newName;
    } else if (scope === 'global-base') {
        if (mode === 'base' && index >= 0) {
            state.baseSongs[index] = newName;
        } else {
            const baseIdx = state.baseSongs.indexOf(oldName);
            if (baseIdx !== -1) state.baseSongs[baseIdx] = newName;
            if (state.showOverrides[state.selectedSetlistShowId]?.customList) {
                const pos = state.showOverrides[state.selectedSetlistShowId].customList.indexOf(oldName);
                if (pos !== -1) state.showOverrides[state.selectedSetlistShowId].customList[pos] = newName;
            }
        }
    }

    closeRenameModal();
    await saveState();
    renderSetlistView();
    renderLibraryViews();
    showToast(`已更名为《${newName}》`, 'success');
}

// =====================================================================
// 视图 4：每日发布时间轴 & 月历直显歌名视图 (Tab: calendar)
// =====================================================================
function setCalSubMode(mode) {
    state.calSubMode = mode;
    document.querySelectorAll('.cal-submode-btn').forEach(btn => {
        const active = btn.dataset.calsub === mode;
        btn.className = active
            ? 'cal-submode-btn py-1.5 px-2.5 rounded-lg text-xs font-extrabold bg-forest text-white shadow-2xs flex items-center justify-center gap-1.5 transition'
            : 'cal-submode-btn py-1.5 px-2.5 rounded-lg text-xs font-bold text-sage-muted hover:text-sage-ink flex items-center justify-center gap-1.5 transition';
    });

    if (mode === 'timeline') {
        document.getElementById('cal-timeline-subview').classList.remove('hidden');
        document.getElementById('cal-month-subview').classList.add('hidden');
        renderPublishTimelineView();
    } else {
        document.getElementById('cal-timeline-subview').classList.add('hidden');
        document.getElementById('cal-month-subview').classList.remove('hidden');
        renderCalendarMonthGrid();
    }
    lucide.createIcons();
}

function setTimelineFilter(filter) {
    state.timelineFilter = filter;
    document.querySelectorAll('.tl-filter-btn').forEach(btn => {
        const active = btn.dataset.tlfilter === filter;
        btn.className = active
            ? 'tl-filter-btn px-2.5 py-1 rounded-full text-[11px] font-bold bg-forest text-white transition'
            : 'tl-filter-btn px-2.5 py-1 rounded-full text-[11px] font-semibold bg-sage-tint text-sage-muted hover:text-sage-ink transition';
    });
    renderPublishTimelineView();
}

function renderCalendarView() {
    if (state.calSubMode === 'timeline') renderPublishTimelineView();
    else renderCalendarMonthGrid();
}

function renderPublishTimelineView() {
    const container = document.getElementById('timeline-cards-container');
    const todayStr = getTodayStr();
    const allDates = Object.keys(state.schedules)
        .filter(d => Array.isArray(state.schedules[d]) && state.schedules[d].length > 0)
        .sort((a, b) => b.localeCompare(a));

    if (!allDates.includes(todayStr)) allDates.unshift(todayStr);

    let matchedDays = 0;
    let html = '';

    allDates.forEach(dateStr => {
        const logs = state.schedules[dateStr] || [];
        const filteredLogs = logs.filter(item => {
            const st = getComboMeta(item.showId, item.song).status;
            const isPublished = st === 'full' || st === 'clip' || item.logType === 'full' || item.logType === 'clip';
            if (state.timelineFilter === 'published') return isPublished;
            if (state.timelineFilter === 'pending') return !isPublished;
            return true;
        });

        if (dateStr !== todayStr && filteredLogs.length === 0) return;
        if (filteredLogs.length > 0) matchedDays++;

        const wk = getWeekdayLabel(dateStr);
        const isFuture = dateStr > todayStr;
        const isToday = dateStr === todayStr;

        const headerTag = isToday
            ? '<span class="px-2 py-0.5 rounded-full bg-coral text-white text-[10px] font-extrabold">今天</span>'
            : isFuture
                ? '<span class="px-2 py-0.5 rounded-full bg-forest-mist text-forest text-[10px] font-extrabold">未来排期</span>'
                : '<span class="px-2 py-0.5 rounded-full bg-sage-tint text-sage-muted text-[10px] font-bold">历史记录</span>';

        const itemsHtml = filteredLogs.length === 0
            ? `
                <div class="py-2.5 px-3 rounded-xl bg-sage-tint/70 border border-dashed border-sage-border flex items-center justify-between gap-2 text-xs text-sage-muted">
                    <span>今天还没有安排或发布记录</span>
                    <button onclick="openBackfillModalForDate('${todayStr}')" class="px-2.5 py-1 rounded-full bg-coral text-white text-[11px] font-bold">+ 补录/排期</button>
                </div>
            `
            : filteredLogs.map(item => {
                const meta = getComboMeta(item.showId, item.song);
                const isFull = meta.status === 'full';
                const isClip = meta.status === 'clip';
                const hl = meta.highlight || item.highlightSnapshot;
                const songDisplay = formatSongWithRequestTag(item.showId, item.song);

                const statusPill = isFull
                    ? '<span class="px-2 py-0.2 rounded-full bg-emeraldok text-white text-[10px] font-extrabold shrink-0">✓ 已整曲</span>'
                    : isClip
                        ? '<span class="px-2 py-0.2 rounded-full bg-sky-600 text-white text-[10px] font-extrabold shrink-0">✂ 已片段</span>'
                        : isFuture
                            ? '<span class="px-2 py-0.2 rounded-full bg-coral-soft text-coral text-[10px] font-extrabold shrink-0">计划排期</span>'
                            : '<span class="px-2 py-0.2 rounded-full bg-amberwarm-soft text-amberwarm-dark text-[10px] font-extrabold shrink-0">待发布</span>';

                return `
                    <div class="px-3 py-2 rounded-xl border transition flex flex-col gap-1.5 ${
                        isFull
                            ? 'bg-emeraldok-soft/55 border-emeraldok/25'
                            : isClip
                                ? 'bg-sky-50/70 border-sky-200'
                                : 'bg-sage-tint/75 border-sage-border'
                    }">
                        <div class="flex items-center justify-between gap-2">
                            <div class="min-w-0 flex-1 flex items-center gap-1.5 flex-wrap">
                                ${statusPill}
                                <span class="text-xs sm:text-sm font-extrabold text-sage-ink truncate">${escapeHtml(item.showTitle)} - ${escapeHtml(songDisplay)}</span>
                            </div>

                            <div class="flex items-center gap-1 shrink-0">
                                <button onclick="setScheduleTaskComboStatus('${dateStr}', '${item.id}', 'clip')" class="px-2 py-0.5 rounded-full text-[10px] font-bold transition ${isClip ? 'bg-sky-600 text-white' : 'bg-white text-sage-muted border border-sage-border hover:border-sky-400'}">
                                    片段
                                </button>
                                <button onclick="setScheduleTaskComboStatus('${dateStr}', '${item.id}', 'full')" class="px-2 py-0.5 rounded-full text-[10px] font-bold transition ${isFull ? 'bg-emeraldok text-white' : 'bg-white text-sage-muted border border-sage-border hover:border-emeraldok'}">
                                    整曲
                                </button>
                                <button onclick="removeScheduleTask('${dateStr}', '${item.id}')" class="p-1 rounded-full hover:bg-white text-sage-muted hover:text-coral transition">
                                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                                </button>
                            </div>
                        </div>

                        ${hl ? `
                            <div class="text-[11px] text-amberwarm-dark bg-amberwarm-soft/90 px-2 py-0.5 rounded-lg flex items-center gap-1">
                                <i data-lucide="flame" class="w-3 h-3 shrink-0 text-coral"></i>
                                <span class="truncate">${escapeHtml(hl)}</span>
                            </div>
                        ` : ''}
                    </div>
                `;
            }).join('');

        html += `
            <div class="bg-white rounded-2xl p-3.5 border border-sage-border shadow-soft flex flex-col gap-2">
                <div class="flex items-center justify-between gap-2 pb-1.5 border-b border-sage-border/80">
                    <div class="flex items-center gap-2">
                        <span class="font-mono text-xs sm:text-sm font-extrabold text-sage-ink">${dateStr}</span>
                        <span class="text-[11px] font-bold text-sage-muted">${wk}</span>
                        ${headerTag}
                    </div>
                    <button onclick="openBackfillModalForDate('${dateStr}')" class="px-2.5 py-0.5 rounded-full bg-sage-tint hover:bg-forest hover:text-white text-forest text-[11px] font-bold flex items-center gap-1 transition">
                        <i data-lucide="plus" class="w-3 h-3"></i>
                        <span>补充/排期</span>
                    </button>
                </div>
                <div class="flex flex-col gap-1.5">
                    ${itemsHtml}
                </div>
            </div>
        `;
    });

    document.getElementById('timeline-summary-badge').textContent = `共 ${matchedDays} 天有记录`;
    container.innerHTML = html || `<div class="flex-1 bg-white rounded-2xl p-6 text-center text-xs text-sage-muted border border-sage-border">暂无符合筛选条件的记录</div>`;
    lucide.createIcons();
}

function changeCalendarMonth(delta) {
    state.calMonth += delta;
    if (state.calMonth < 0) { state.calMonth = 11; state.calYear--; }
    else if (state.calMonth > 11) { state.calMonth = 0; state.calYear++; }
    renderCalendarMonthGrid();
}

function jumpCalendarToToday() {
    const now = new Date();
    state.calYear = now.getFullYear();
    state.calMonth = now.getMonth();
    state.selectedCalDate = getTodayStr();
    renderCalendarMonthGrid();
}

function selectCalDate(dateStr) {
    state.selectedCalDate = dateStr;
    renderCalendarMonthGrid();
}

function renderCalendarMonthGrid() {
    const y = state.calYear;
    const m = state.calMonth;
    document.getElementById('calendar-month-title').textContent = `${y}年 ${String(m + 1).padStart(2, '0')}月`;

    const grid = document.getElementById('calendar-days-grid');
    let startWeekday = new Date(y, m, 1).getDay() - 1;
    if (startWeekday < 0) startWeekday = 6;
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const todayStr = getTodayStr();

    let html = '';
    for (let i = 0; i < startWeekday; i++) {
        html += `<div class="min-h-[58px] sm:min-h-[68px] rounded-xl bg-sage-tint/35"></div>`;
    }

    for (let d = 1; d <= daysInMonth; d++) {
        const dateStr = formatDateParts(y, m, d);
        const logs = state.schedules[dateStr] || [];
        const isSelected = state.selectedCalDate === dateStr;
        const isToday = dateStr === todayStr;

        const tagsHtml = logs.slice(0, 2).map(item => {
            const st = getComboMeta(item.showId, item.song).status;
            if (st === 'full' || item.logType === 'full') {
                return `<span class="w-full px-1 py-0.2 rounded bg-emeraldok text-white text-[9px] font-bold truncate leading-tight">整·${escapeHtml(item.song)}</span>`;
            }
            if (st === 'clip' || item.logType === 'clip') {
                return `<span class="w-full px-1 py-0.2 rounded bg-sky-600 text-white text-[9px] font-bold truncate leading-tight">片·${escapeHtml(item.song)}</span>`;
            }
            return `<span class="w-full px-1 py-0.2 rounded bg-amberwarm text-white text-[9px] font-bold truncate leading-tight">排·${escapeHtml(item.song)}</span>`;
        }).join('') + (logs.length > 2 ? `<span class="text-[8px] font-mono font-bold text-forest leading-none">+${logs.length - 2}</span>` : '');

        let cellStyle = logs.length > 0
            ? 'bg-forest-mist/45 border border-forest/15'
            : 'bg-sage-tint/65 hover:bg-sage-tint';
        if (isSelected) cellStyle = 'bg-white ring-2 ring-forest shadow-2xs';

        html += `
            <button onclick="selectCalDate('${dateStr}')" class="min-h-[58px] sm:min-h-[68px] p-1 rounded-xl ${cellStyle} flex flex-col items-center justify-start gap-0.5 transition cursor-pointer overflow-hidden">
                <span class="text-[11px] font-mono font-extrabold ${isToday ? 'px-1.5 rounded-full bg-coral text-white' : 'text-sage-ink'}">${d}</span>
                <div class="w-full flex flex-col gap-0.5 mt-0.5 overflow-hidden">
                    ${tagsHtml}
                </div>
            </button>
        `;
    }
    grid.innerHTML = html;
    renderCalendarSelectedDetail();
}

function renderCalendarSelectedDetail() {
    const dateStr = state.selectedCalDate;
    const todayStr = getTodayStr();
    const logs = state.schedules[dateStr] || [];

    document.getElementById('cal-detail-date-title').textContent = dateStr;
    const relTag = document.getElementById('cal-detail-relative-tag');
    if (dateStr === todayStr) {
        relTag.textContent = '今天';
        relTag.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-coral text-white';
    } else if (dateStr > todayStr) {
        relTag.textContent = '未来排期';
        relTag.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-forest-mist text-forest';
    } else {
        relTag.textContent = '历史日期';
        relTag.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold bg-sage-tint text-sage-muted';
    }

    document.getElementById('cal-detail-date-sub').textContent = logs.length
        ? `共 ${logs.length} 条排期/发布记录`
        : '暂无记录，可点击右侧「抽一首填这天」或「搜索补录/添加」';

    const container = document.getElementById('cal-detail-logs-container');
    if (logs.length === 0) {
        container.innerHTML = `<div class="py-5 text-center text-xs text-sage-muted bg-sage-tint/60 rounded-xl">这一天还没有任何排期或发布记录</div>`;
        return;
    }

    container.innerHTML = logs.map(log => {
        const meta = getComboMeta(log.showId, log.song);
        const isFull = meta.status === 'full';
        const isClip = meta.status === 'clip';
        const songDisplay = formatSongWithRequestTag(log.showId, log.song);

        return `
            <div class="px-3 py-2 rounded-xl border flex items-center justify-between gap-2 ${
                isFull ? 'bg-emeraldok-soft/60 border-emeraldok/25' : isClip ? 'bg-sky-50/70 border-sky-200' : 'bg-sage-tint/70 border-sage-border'
            }">
                <div class="min-w-0 flex-1">
                    <p class="text-xs font-extrabold truncate ${isFull ? 'line-through text-sage-muted' : 'text-sage-ink'}">
                        ${escapeHtml(log.showTitle)} - ${escapeHtml(songDisplay)}
                    </p>
                </div>

                <div class="flex items-center gap-1 shrink-0">
                    <button onclick="setScheduleTaskComboStatus('${dateStr}', '${log.id}', 'clip')" class="px-2 py-0.5 rounded-full text-[10px] font-bold transition ${isClip ? 'bg-sky-600 text-white' : 'bg-white text-sage-muted border border-sage-border'}">
                        片段
                    </button>
                    <button onclick="setScheduleTaskComboStatus('${dateStr}', '${log.id}', 'full')" class="px-2 py-0.5 rounded-full text-[10px] font-bold transition ${isFull ? 'bg-emeraldok text-white' : 'bg-white text-sage-muted border border-sage-border'}">
                        整曲
                    </button>
                    <button onclick="removeScheduleTask('${dateStr}', '${log.id}')" class="p-1 rounded-full hover:bg-white text-sage-muted hover:text-coral transition">
                        <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');

    lucide.createIcons();
}

// =====================================================================
// 视图 5：曲库、换歌规则与同步/排除库（由右上角左侧滑出抽屉呼出）
// =====================================================================
function switchLibSubTab(subTab) {
    state.activeLibSubTab = subTab;
    document.querySelectorAll('.lib-subtab-btn').forEach(btn => {
        const active = btn.dataset.subtab === subTab;
        btn.className = active
            ? 'lib-subtab-btn py-1.5 px-1 rounded-xl text-xs font-bold bg-forest text-white transition truncate'
            : 'lib-subtab-btn py-1.5 px-1 rounded-xl text-xs font-semibold text-sage-muted hover:text-sage-ink transition truncate';
    });

    document.querySelectorAll('.lib-subview').forEach(el => el.classList.add('hidden'));
    document.getElementById(`subview-lib-${subTab}`).classList.remove('hidden');
    renderLibraryViews();
}

function renderLibraryViews() {
    renderBaseSongsList();
    renderShowsList();
    renderRulesList();
    renderExcludedLibraryList();
    lucide.createIcons();
}

function renderBaseSongsList() {
    document.getElementById('lib-base-count').textContent = state.baseSongs.length;
    const datalist = document.getElementById('base-songs-datalist');
    if (datalist) {
        datalist.innerHTML = state.baseSongs.map(s => `<option value="${escapeHtml(s)}">`).join('');
    }
    const listEl = document.getElementById('lib-base-songs-list');
    listEl.innerHTML = state.baseSongs.map((song, idx) => `
        <div class="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-sage-tint/70 border border-sage-border">
            <div class="flex items-center gap-2 min-w-0">
                <span class="text-xs font-mono font-bold text-sage-muted w-5">${idx + 1}.</span>
                <span class="text-xs sm:text-sm font-bold text-sage-ink truncate">《${escapeHtml(song)}》</span>
            </div>
            <div class="flex items-center gap-1 shrink-0">
                <button onclick="openRenameModal('base', '${escapeJs(song)}', ${idx})" class="p-1 rounded-lg hover:bg-white text-sage-muted hover:text-forest">
                    <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                </button>
                <button onclick="moveBaseSong(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} class="p-1 rounded-lg hover:bg-white text-sage-muted disabled:opacity-30">
                    <i data-lucide="arrow-up" class="w-3.5 h-3.5"></i>
                </button>
                <button onclick="moveBaseSong(${idx}, 1)" ${idx === state.baseSongs.length - 1 ? 'disabled' : ''} class="p-1 rounded-lg hover:bg-white text-sage-muted disabled:opacity-30">
                    <i data-lucide="arrow-down" class="w-3.5 h-3.5"></i>
                </button>
                <button onclick="deleteBaseSong(${idx})" class="p-1 rounded-lg hover:bg-white text-sage-muted hover:text-coral">
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        </div>
    `).join('');
}

async function batchImportBaseSongs() {
    const ta = document.getElementById('batch-songs-textarea');
    const lines = ta.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) { showToast('请输入歌曲名', 'warning'); return; }
    let added = 0;
    lines.forEach(line => {
        const clean = line.replace(/^(\d+[\.\、\)\s-]+|[-•*]\s*)/, '').replace(/^[《<【「]+|[》>】」]+$/g, '').trim();
        if (clean && !state.baseSongs.includes(clean)) { state.baseSongs.push(clean); added++; }
    });
    ta.value = '';
    await saveState();
    renderLibraryViews();
    showToast(added > 0 ? `成功添加 ${added} 首歌曲` : '歌曲均已存在', 'success');
}

async function moveBaseSong(idx, delta) {
    const target = idx + delta;
    if (target < 0 || target >= state.baseSongs.length) return;
    [state.baseSongs[idx], state.baseSongs[target]] = [state.baseSongs[target], state.baseSongs[idx]];
    await saveState();
    renderLibraryViews();
}

async function deleteBaseSong(idx) {
    state.baseSongs.splice(idx, 1);
    await saveState();
    renderLibraryViews();
}

function renderShowsList() {
    document.getElementById('lib-shows-count').textContent = state.shows.length;
    const listEl = document.getElementById('lib-shows-list');
    listEl.innerHTML = state.shows.map((sh, idx) => `
        <div class="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-sage-tint/70 border border-sage-border">
            <div class="flex items-center gap-2 min-w-0">
                <span class="px-2 py-0.5 rounded-lg bg-forest text-white font-mono font-bold text-[10px] shrink-0">第 ${idx + 1} 场</span>
                <span class="text-xs sm:text-sm font-bold text-sage-ink truncate">${escapeHtml(sh.title)}</span>
            </div>
            <div class="flex items-center gap-1 shrink-0">
                <button onclick="jumpToShowSetlist('${sh.id}')" class="px-2 py-0.5 rounded-lg bg-white text-forest text-[10px] font-bold border border-sage-border hover:bg-forest hover:text-white transition">
                    看歌单
                </button>
                <button onclick="moveShowItem(${idx}, -1)" ${idx === 0 ? 'disabled' : ''} class="p-1 rounded-lg hover:bg-white text-sage-muted disabled:opacity-30">
                    <i data-lucide="arrow-up" class="w-3.5 h-3.5"></i>
                </button>
                <button onclick="moveShowItem(${idx}, 1)" ${idx === state.shows.length - 1 ? 'disabled' : ''} class="p-1 rounded-lg hover:bg-white text-sage-muted disabled:opacity-30">
                    <i data-lucide="arrow-down" class="w-3.5 h-3.5"></i>
                </button>
                <button onclick="deleteShowItem(${idx})" class="p-1 rounded-lg hover:bg-white text-sage-muted hover:text-coral">
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        </div>
    `).join('');
}

function jumpToShowSetlist(showId) {
    state.selectedSetlistShowId = showId;
    switchMainTab('setlist');
}

async function batchImportShows() {
    const ta = document.getElementById('batch-shows-textarea');
    const lines = ta.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) { showToast('请输入场次', 'warning'); return; }
    let added = 0;
    lines.forEach(line => {
        const clean = line.replace(/^(\d+[\.\、\)\s-]+|[-•*]\s*)/, '').trim();
        if (clean && !state.shows.some(s => s.title === clean)) {
            state.shows.push({ id: genId('sh'), title: clean });
            added++;
        }
    });
    ta.value = '';
    await saveState();
    renderLibraryViews();
    showToast(added > 0 ? `成功添加 ${added} 个新场次` : '场次已存在', 'success');
}

async function moveShowItem(idx, delta) {
    const target = idx + delta;
    if (target < 0 || target >= state.shows.length) return;
    [state.shows[idx], state.shows[target]] = [state.shows[target], state.shows[idx]];
    await saveState();
    renderLibraryViews();
}

async function deleteShowItem(idx) {
    const removed = state.shows.splice(idx, 1)[0];
    if (removed) {
        delete state.showOverrides[removed.id];
        delete state.showSpecials[removed.id];
        delete state.showRequests[removed.id];
    }
    await saveState();
    renderLibraryViews();
}

function handleRuleTypeUiChange() {
    const type = document.getElementById('rule-type-select').value;
    const repBox = document.getElementById('rule-replacement-box');
    const targetLabel = document.getElementById('rule-target-label');
    if (type === 'replace') { repBox.classList.remove('hidden'); targetLabel.textContent = '原歌曲名'; }
    else if (type === 'add') { repBox.classList.add('hidden'); targetLabel.textContent = '批量新增歌名'; }
    else { repBox.classList.add('hidden'); targetLabel.textContent = '批量移除歌名'; }
}

async function addNewRule() {
    const type = document.getElementById('rule-type-select').value;
    const startShowIndex = parseInt(document.getElementById('rule-start-input').value, 10) || 1;
    const endRaw = document.getElementById('rule-end-input').value.trim();
    const endShowIndex = endRaw ? parseInt(endRaw, 10) : null;
    const targetSong = document.getElementById('rule-target-song').value.trim().replace(/^[《<【「]+|[》>】」]+$/g, '');
    const replacementSong = document.getElementById('rule-replacement-song').value.trim().replace(/^[《<【「]+|[》>】」]+$/g, '');

    if (!targetSong) { showToast('请填写歌曲名称', 'warning'); return; }
    if (type === 'replace' && !replacementSong) { showToast('请填写替换后的新歌名', 'warning'); return; }

    state.rules.push({
        id: genId('rule'),
        type,
        startShowIndex,
        endShowIndex,
        targetSong,
        replacementSong: type === 'replace' ? replacementSong : '',
        enabled: true
    });
    document.getElementById('rule-target-song').value = '';
    document.getElementById('rule-replacement-song').value = '';
    await saveState();
    renderLibraryViews();
    showToast('换歌规则已保存并生效！', 'success');
}

function renderRulesList() {
    document.getElementById('lib-rules-count').textContent = state.rules.length;
    const listEl = document.getElementById('lib-rules-list');
    if (!state.rules.length) {
        listEl.innerHTML = `<div class="py-4 text-center text-xs text-sage-muted bg-sage-tint/60 rounded-xl">暂无批量换歌规则</div>`;
        return;
    }
    listEl.innerHTML = state.rules.map((r, idx) => {
        const rangeText = r.endShowIndex ? `第 ${r.startShowIndex} ~ ${r.endShowIndex} 场` : `从第 ${r.startShowIndex} 场起`;
        const desc = r.type === 'replace'
            ? `将 <strong>《${escapeHtml(r.targetSong)}》</strong> 替换为 <strong class="text-coral">《${escapeHtml(r.replacementSong)}》</strong>`
            : r.type === 'add'
                ? `批量新增 <strong class="text-forest">《${escapeHtml(r.targetSong)}》</strong>`
                : `批量移除 <strong class="line-through text-sage-muted">《${escapeHtml(r.targetSong)}》</strong>`;

        return `
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sage-tint/80 border border-sage-border">
                <div class="min-w-0">
                    <span class="inline-block px-2 py-0.2 rounded-full bg-forest text-white font-mono text-[10px] font-bold mr-1">${rangeText}</span>
                    <span class="text-xs text-sage-ink">${desc}</span>
                </div>
                <button onclick="deleteRuleItem(${idx})" class="p-1.5 rounded-full hover:bg-white text-sage-muted hover:text-coral shrink-0">
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
            </div>
        `;
    }).join('');
}

async function deleteRuleItem(idx) {
    state.rules.splice(idx, 1);
    await saveState();
    renderLibraryViews();
    showToast('规则已删除', 'info');
}

function renderExcludedLibraryList() {
    const filter = (document.getElementById('excluded-search-input')?.value || '').trim().toLowerCase();
    const listEl = document.getElementById('lib-excluded-list');
    const now = Date.now();

    const items = [];
    Object.entries(state.comboMeta).forEach(([key, raw]) => {
        const isSnoozed = Boolean(raw.snoozeUntil && raw.snoozeUntil > now);
        if (raw.status === 'full' || raw.status === 'insufficient' || isSnoozed) {
            const { showId, song } = parseComboKey(key);
            const showIdx = state.shows.findIndex(s => s.id === showId);
            const showTitle = showIdx !== -1 ? `第 ${showIdx + 1} 场 · ${state.shows[showIdx].title}` : '历史场次';
            items.push({ key, showId, song, showTitle, status: raw.status, isSnoozed });
        }
    });

    document.getElementById('lib-excluded-count').textContent = items.length;
    const filtered = items.filter(it =>
        !filter || it.song.toLowerCase().includes(filter) || it.showTitle.toLowerCase().includes(filter)
    );

    if (filtered.length === 0) {
        listEl.innerHTML = `<div class="py-5 text-center text-xs text-sage-muted bg-sage-tint/60 rounded-xl">当前没有已排除或 2 天暂缓中的组合</div>`;
        return;
    }

    listEl.innerHTML = filtered.map(it => {
        let tagHtml = '';
        if (it.status === 'full') tagHtml = '<span class="px-1.5 py-0.2 rounded-full bg-emeraldok-soft text-emeraldok text-[10px] font-bold">已发整曲</span>';
        else if (it.status === 'insufficient') tagHtml = '<span class="px-1.5 py-0.2 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold">素材不足</span>';
        else if (it.isSnoozed) tagHtml = '<span class="px-1.5 py-0.2 rounded-full bg-amberwarm-soft text-amberwarm-dark text-[10px] font-bold">2天暂缓中</span>';

        return `
            <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-sage-tint/70 border border-sage-border">
                <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                        <span class="text-xs font-extrabold text-sage-ink truncate">《${escapeHtml(it.song)}》</span>
                        ${tagHtml}
                    </div>
                    <p class="text-[10px] text-sage-muted truncate mt-0.5">${escapeHtml(it.showTitle)}</p>
                </div>
                <button onclick="restoreComboToPool('${escapeJs(it.showId)}', '${escapeJs(it.song)}')" class="px-2.5 py-1 rounded-full bg-white hover:bg-coral hover:text-white text-forest text-[11px] font-bold border border-sage-border shrink-0 transition">
                    放回池子
                </button>
            </div>
        `;
    }).join('');
}

async function restoreComboToPool(showId, song) {
    updateComboMeta(showId, song, { status: 'pending', snoozeUntil: null });
    await saveState();
    renderExcludedLibraryList();
    renderFocusBannerAndInventory();
    updateDrawMetrics();
    showToast(`已将《${song}》重新放回可抽池`, 'success');
}

window.addEventListener('DOMContentLoaded', initApp);
