// =====================================================================
// storage-sync.js · 本地持久化、示范数据与 GitHub 私有仓库双向云同步
// =====================================================================
const LOCAL_DATA_KEY = 'cuebeat_scheduler_v9';
const GH_CONFIG_KEY = 'cuebeat_github_config_v1';

let ghConfig = {
    owner: 'kikuroko-rgb',
    repo: 'gedanfabu',
    path: 'cuebeat-schedule.json',
    token: '',
    autoSync: true,
    lastSyncedAt: null
};

let autoSyncDebounceTimer = null;
let freeformSaveTimer = null;
let isCloudSyncing = false;

const DEMO_SEED_DATA = {
    baseSongs: [
        'Intro+OS开场', '狐狸Dance Intro', '野心', '金斧子银斧子', '亮相讲话',
        '丑八怪', '动物世界', '串场视频VCR2', '怪咖', '渡',
        '我的雅典娜', '凤毛麟角', '背过手', '过渡准备', '串场视频VCR3',
        '造物', '念', '粉钻', '违背的青春', '骆驼',
        '主创介绍+广播', '认真的雪', '其实', '媚人', '互动讲话1',
        '在那天回不去的路上', '乐队独奏', '钢琴组曲·最好', '钢琴组曲·刚刚好', '钢琴组曲·哑巴',
        '钢琴组曲·你还要我怎样', '钢琴组曲·爱好', '钢琴组曲·像风一样', '淘金热', '互动讲话2',
        '绅士', '意外', '安可', '天外来物', '深深爱过你', '演员+跃+结尾'
    ],
    shows: [
        { id: 'sh_1', title: '2026-03-20 广州站 Day1' },
        { id: 'sh_2', title: '2026-03-21 广州站 Day2' },
        { id: 'sh_3', title: '2026-04-18 长沙站 Day1' },
        { id: 'sh_4', title: '2026-04-19 长沙站 Day2' },
        { id: 'sh_5', title: '2026-05-02 武汉站 Day1' },
        { id: 'sh_6', title: '2026-05-03 武汉站 Day2' },
        { id: 'sh_7', title: '2026-06-14 成都站 Day1' },
        { id: 'sh_8', title: '2026-06-15 成都站 Day2' },
        { id: 'sh_9', title: '2026-11-28 南昌站 Day1' },
        { id: 'sh_10', title: '2026-11-29 南昌站 Day2' },
        { id: 'sh_11', title: '2026-12-04 赣州站 Day1' },
        { id: 'sh_12', title: '2026-12-05 赣州站 Day2' },
        { id: 'sh_13', title: '2026-12-06 赣州站 Day3' }
    ],
    rules: [
        {
            id: 'rule_demo_1',
            type: 'replace',
            startShowIndex: 11,
            endShowIndex: null,
            targetSong: '洛城',
            replacementSong: '天外来物',
            enabled: true
        }
    ],
    showOverrides: {},
    comboMeta: {
        'sh_12::违背的青春': {
            status: 'clip',
            snoozeUntil: null,
            highlight: '赣州Day2二段副歌清唱+走下延伸台与前排互动，高音状态极佳',
            isPriority: true
        },
        'sh_13::粉钻': {
            status: 'pending',
            snoozeUntil: null,
            highlight: '赣州收官夜烟花背景同框，灯光舞美层次绝美',
            isPriority: true
        }
    },
    showNotes: {
        'sh_13': '赣州站周日收官夜氛围拉满，Talk 环节提到了客家米果梗；整体蓝紫色冷调灯光居多，调色可适当提暖肤色。'
    },
    schedules: {}
};

function getTodayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDaysToDateStr(baseDateStr, offsetDays) {
    const [y, m, d] = baseDateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d + offsetDays);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function formatDateParts(y, mZero, day) {
    return `${y}-${String(mZero + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getWeekdayLabel(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const names = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return names[new Date(y, m - 1, d).getDay()];
}

function getRelativeDateLabel(dateStr) {
    const today = getTodayStr();
    if (dateStr === today) return '今天';
    if (dateStr === addDaysToDateStr(today, 1)) return '明天';
    if (dateStr === addDaysToDateStr(today, 2)) return '后天';
    if (dateStr === addDaysToDateStr(today, -1)) return '昨天';
    return dateStr.slice(5);
}

function genId(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function escapeJs(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function copyToClipboard(text) {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(el);
}

function showToast(msg, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    const styles = {
        success: 'bg-forest text-white border-forest-light',
        warning: 'bg-coral text-white border-coral-hover',
        info: 'bg-white text-sage-ink border-sage-border'
    };
    const icons = {
        success: 'check-circle-2',
        warning: 'alert-circle',
        info: 'sparkles'
    };
    toast.className = `pointer-events-auto flex items-center gap-2 px-4 py-2 rounded-full border shadow-lg text-xs font-bold transition-all duration-300 opacity-0 -translate-y-2 ${styles[type] || styles.info}`;
    toast.innerHTML = `<i data-lucide="${icons[type] || 'sparkles'}" class="w-3.5 h-3.5 shrink-0"></i><span>${escapeHtml(msg)}</span>`;
    container.appendChild(toast);
    if (window.lucide) lucide.createIcons();

    requestAnimationFrame(() => toast.classList.remove('opacity-0', '-translate-y-2'));
    setTimeout(() => {
        toast.classList.add('opacity-0', '-translate-y-2');
        setTimeout(() => toast.remove(), 280);
    }, 2400);
}

function loadGitHubConfig() {
    try {
        const raw = localStorage.getItem(GH_CONFIG_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            ghConfig = { ...ghConfig, ...parsed };
        }
    } catch (e) {}
    syncGitHubInputsFromState();
    updateGitHubSyncBadges('idle');
}

function syncGitHubInputsFromState() {
    const ownerEl = document.getElementById('gh-owner-input');
    if (!ownerEl) return;
    ownerEl.value = ghConfig.owner || 'kikuroko-rgb';
    document.getElementById('gh-repo-input').value = ghConfig.repo || 'gedanfabu';
    document.getElementById('gh-path-input').value = ghConfig.path || 'cuebeat-schedule.json';
    document.getElementById('gh-token-input').value = ghConfig.token || '';
    document.getElementById('gh-autosync-checkbox').checked = ghConfig.autoSync !== false;
}

function saveGitHubConfigFromInputs() {
    ghConfig.owner = (document.getElementById('gh-owner-input').value || '').trim() || 'kikuroko-rgb';
    ghConfig.repo = (document.getElementById('gh-repo-input').value || '').trim() || 'gedanfabu';
    ghConfig.path = (document.getElementById('gh-path-input').value || '').trim() || 'cuebeat-schedule.json';
    ghConfig.token = (document.getElementById('gh-token-input').value || '').trim();
    ghConfig.autoSync = document.getElementById('gh-autosync-checkbox').checked;

    try {
        localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(ghConfig));
    } catch (e) {}
    updateGitHubSyncBadges('idle');
}

function toggleGhTokenVisibility() {
    const input = document.getElementById('gh-token-input');
    const icon = document.getElementById('gh-token-eye-icon');
    if (input.type === 'password') {
        input.type = 'text';
        icon.setAttribute('data-lucide', 'eye-off');
    } else {
        input.type = 'password';
        icon.setAttribute('data-lucide', 'eye');
    }
    lucide.createIcons();
}

function updateGitHubSyncBadges(status, customLabel = '') {
    const headerIcon = document.getElementById('header-sync-icon');
    const headerText = document.getElementById('header-sync-text');
    const detailBadge = document.getElementById('gh-sync-detail-status');
    if (!headerIcon) return;

    if (!ghConfig.token) {
        headerIcon.setAttribute('data-lucide', 'cloud-off');
        headerIcon.className = 'w-3.5 h-3.5 text-sage-muted';
        headerText.textContent = '配置云同步';
        if (detailBadge) {
            detailBadge.textContent = '待填入 Token';
            detailBadge.className = 'px-2 py-0.5 rounded-full bg-sage-tint text-sage-muted text-[10px] font-bold';
        }
        lucide.createIcons();
        return;
    }

    if (status === 'syncing') {
        headerIcon.setAttribute('data-lucide', 'refresh-cw');
        headerIcon.className = 'w-3.5 h-3.5 text-coral animate-spin';
        headerText.textContent = customLabel || '同步中...';
        if (detailBadge) {
            detailBadge.textContent = customLabel || '正在同步...';
            detailBadge.className = 'px-2 py-0.5 rounded-full bg-coral-soft text-coral text-[10px] font-bold';
        }
    } else if (status === 'error') {
        headerIcon.setAttribute('data-lucide', 'alert-circle');
        headerIcon.className = 'w-3.5 h-3.5 text-rose-500';
        headerText.textContent = '同步失败';
        if (detailBadge) {
            detailBadge.textContent = customLabel || '连接失败，请检查 Token';
            detailBadge.className = 'px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-bold';
        }
    } else {
        headerIcon.setAttribute('data-lucide', 'cloud-check');
        headerIcon.className = 'w-3.5 h-3.5 text-emeraldok';
        const timeStr = ghConfig.lastSyncedAt
            ? new Date(ghConfig.lastSyncedAt).toTimeString().slice(0, 5)
            : '已就绪';
        headerText.textContent = customLabel || `已同步 ${timeStr}`;
        if (detailBadge) {
            detailBadge.textContent = `已连接 (${timeStr})`;
            detailBadge.className = 'px-2 py-0.5 rounded-full bg-emeraldok-soft text-emeraldok text-[10px] font-bold';
        }
    }
    lucide.createIcons();
}

function handleQuickSyncClick() {
    if (!ghConfig.token) {
        openHiddenLibraryFromDrawer('excluded');
        showToast('请先粘贴你的 GitHub Token 即可开启双端同步', 'info');
        return;
    }
    pullDataFromGitHub(false);
}

function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
}

function base64ToUtf8(b64) {
    const clean = b64.replace(/\s/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
}

function buildCurrentPayload() {
    return {
        version: 10,
        updatedAt: Date.now(),
        baseSongs: state.baseSongs,
        shows: state.shows,
        rules: state.rules,
        showOverrides: state.showOverrides,
        showSpecials: state.showSpecials,
        showRequests: state.showRequests,
        comboMeta: state.comboMeta,
        showNotes: state.showNotes,
        schedules: state.schedules,
        focusShowIds: state.focusShowIds,
        useAllShowsPool: state.useAllShowsPool
    };
}

async function pushDataToGitHub(silent = false) {
    if (!ghConfig.token || !ghConfig.owner || !ghConfig.repo || !ghConfig.path) {
        if (!silent) showToast('请先填写完整的 GitHub 仓库与 Token 信息', 'warning');
        return false;
    }
    if (isCloudSyncing) return false;
    isCloudSyncing = true;
    updateGitHubSyncBadges('syncing', '正在上传...');

    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(ghConfig.owner)}/${encodeURIComponent(ghConfig.repo)}/contents/${ghConfig.path.split('/').map(encodeURIComponent).join('/')}`;
    const headers = {
        'Authorization': `Bearer ${ghConfig.token}`,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json'
    };

    try {
        let existingSha = null;
        const getRes = await fetch(`${apiUrl}?t=${Date.now()}`, { headers });
        if (getRes.ok) {
            const metaJson = await getRes.json();
            existingSha = metaJson.sha;
        } else if (getRes.status !== 404) {
            throw new Error(`HTTP ${getRes.status}`);
        }

        const payloadStr = JSON.stringify(buildCurrentPayload(), null, 2);
        const body = {
            message: `Sync CueBeat schedule (${getTodayStr()})`,
            content: utf8ToBase64(payloadStr)
        };
        if (existingSha) body.sha = existingSha;

        const putRes = await fetch(apiUrl, {
            method: 'PUT',
            headers,
            body: JSON.stringify(body)
        });

        if (!putRes.ok) {
            const errData = await putRes.json().catch(() => ({}));
            throw new Error(errData.message || `HTTP ${putRes.status}`);
        }

        ghConfig.lastSyncedAt = Date.now();
        localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(ghConfig));
        updateGitHubSyncBadges('ok');
        if (!silent) showToast('已成功同步上传到 GitHub 私有仓库！', 'success');
        return true;
    } catch (err) {
        console.error('GitHub 上传失败:', err);
        updateGitHubSyncBadges('error', '上传失败');
        if (!silent) showToast(`GitHub 上传失败：${err.message}`, 'warning');
        return false;
    } finally {
        isCloudSyncing = false;
    }
}

async function pullDataFromGitHub(silent = false) {
    if (!ghConfig.token || !ghConfig.owner || !ghConfig.repo || !ghConfig.path) {
        if (!silent) showToast('请先填写完整的 GitHub 仓库与 Token 信息', 'warning');
        return false;
    }
    if (isCloudSyncing) return false;
    isCloudSyncing = true;
    updateGitHubSyncBadges('syncing', '正在拉取...');

    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(ghConfig.owner)}/${encodeURIComponent(ghConfig.repo)}/contents/${ghConfig.path.split('/').map(encodeURIComponent).join('/')}`;

    try {
        const res = await fetch(`${apiUrl}?t=${Date.now()}`, {
            headers: {
                'Authorization': `Bearer ${ghConfig.token}`,
                'Accept': 'application/vnd.github+json'
            }
        });

        if (res.status === 404) {
            updateGitHubSyncBadges('ok', '云端暂无文件');
            if (!silent) showToast('云端尚未创建数据文件，点击「立即上传」即可初始化', 'info');
            return false;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const fileMeta = await res.json();
        const decodedStr = base64ToUtf8(fileMeta.content || '');
        const data = JSON.parse(decodedStr);

        if (Array.isArray(data.baseSongs)) state.baseSongs = data.baseSongs;
        if (Array.isArray(data.shows)) state.shows = data.shows;
        if (Array.isArray(data.rules)) state.rules = data.rules;
        if (data.showOverrides) state.showOverrides = data.showOverrides;
        if (data.showSpecials) state.showSpecials = data.showSpecials;
        if (data.showRequests) state.showRequests = data.showRequests;
        if (data.comboMeta) state.comboMeta = data.comboMeta;
        if (data.showNotes) state.showNotes = data.showNotes;
        if (data.schedules) state.schedules = data.schedules;
        if (Array.isArray(data.focusShowIds)) state.focusShowIds = data.focusShowIds;
        if (typeof data.useAllShowsPool === 'boolean') state.useAllShowsPool = data.useAllShowsPool;

        localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(buildCurrentPayload()));
        ghConfig.lastSyncedAt = Date.now();
        localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(ghConfig));

        refreshAllViews();
        updateGitHubSyncBadges('ok');
        if (!silent) showToast('已从 GitHub 同步最新排期数据！', 'success');
        return true;
    } catch (err) {
        console.error('GitHub 拉取失败:', err);
        updateGitHubSyncBadges('error', '拉取失败');
        if (!silent) showToast(`GitHub 拉取失败：${err.message}`, 'warning');
        return false;
    } finally {
        isCloudSyncing = false;
    }
}

async function saveState() {
    try {
        localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(buildCurrentPayload()));
    } catch (e) {}
    updateTopHeaderStats();

    if (ghConfig.token && ghConfig.autoSync) {
        clearTimeout(autoSyncDebounceTimer);
        autoSyncDebounceTimer = setTimeout(() => {
            pushDataToGitHub(true);
        }, 1500);
    }
}

function exportBackupJson() {
    const blob = new Blob([JSON.stringify(buildCurrentPayload(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cuebeat-scheduler-backup-${getTodayStr()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('JSON 备份文件已开始下载', 'success');
}

function importBackupJson(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const data = JSON.parse(e.target.result);
            if (Array.isArray(data.baseSongs)) state.baseSongs = data.baseSongs;
            if (Array.isArray(data.shows)) state.shows = data.shows;
            if (Array.isArray(data.rules)) state.rules = data.rules;
            if (data.showOverrides) state.showOverrides = data.showOverrides;
            if (data.showSpecials) state.showSpecials = data.showSpecials;
            if (data.showRequests) state.showRequests = data.showRequests;
            if (data.comboMeta) state.comboMeta = data.comboMeta;
            if (data.showNotes) state.showNotes = data.showNotes;
            if (data.schedules) state.schedules = data.schedules;

            await saveState();
            refreshAllViews();
            showToast('数据恢复成功！', 'success');
        } catch (err) {
            showToast('备份文件格式有误', 'warning');
        }
        event.target.value = '';
    };
    reader.readAsText(file);
}
